import {
  DEFAULT_SETTINGS, SETTING_FIELDS, SETTING_NAMES, type MarketSettings,
} from "../shared/settings.ts";
import type { Sql } from "./db/index.ts";
import { ConflictError } from "./admin/errors.ts";
import { invalidateAllUsers } from "./userCache.ts";

/** Phiên bản từng cài đặt (theo tên trong MarketSettings): updated_at tính bằng micro giây; "0" = chưa từng lưu. */
export type SettingVersions = Partial<Record<keyof MarketSettings, string>>;

export const SETTINGS_CONFLICT = "Người khác vừa sửa cài đặt này — hãy tải lại.";

/** Phiên bản hiện tại của mọi cài đặt. */
export async function settingVersions(sql: Sql): Promise<SettingVersions> {
  const rows = await sql<{ key: string; v: string }[]>`
    select key, (extract(epoch from updated_at) * 1000000)::bigint::text as v from market_settings`;
  const byKey = new Map(rows.map((r) => [r.key, r.v]));
  const out: SettingVersions = {};
  for (const name of SETTING_NAMES) out[name] = byKey.get(SETTING_FIELDS[name].key) ?? "0";
  return out;
}

/** Đọc mọi cài đặt; khóa chưa có hoặc giá trị hỏng (sửa tay trong DB) → mặc định. */
export async function loadSettings(sql: Sql): Promise<MarketSettings> {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from market_settings`;
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const out = { ...DEFAULT_SETTINGS } as Record<keyof MarketSettings, unknown>;
  for (const name of SETTING_NAMES) {
    const def = SETTING_FIELDS[name];
    if (!byKey.has(def.key)) continue;
    const r = def.parse(byKey.get(def.key));
    if (r.ok) out[name] = r.value;
    else console.warn(`[settings] Giá trị "${def.key}" trong DB không hợp lệ (${r.error}), dùng mặc định`);
  }
  return out as MarketSettings;
}

/**
 * Ghi các trường đã kiểm tra (parseSettingsPatch). Giá trị null (vd. xóa tài khoản / webhook đấu giá) lưu thành JSON null,
 * không phải SQL NULL (cột value not null): tx.json(null) ra SQL NULL nên viết hằng 'null'::jsonb.
 * Ghi trong một transaction, trả về toàn bộ cài đặt sau khi ghi.
 * `expected`: phiên bản (settingVersions) lúc trang admin tải; khóa nào có trong patch mà đã bị người khác ghi → ConflictError.
 */
export async function saveSettings(
  sql: Sql, patch: Partial<MarketSettings>, actor: string | null, expected?: SettingVersions,
): Promise<MarketSettings> {
  await sql.begin(async (tx) => {
    // Khóa chung cho mọi lần lưu cài đặt: hai admin lưu cùng lúc thì lần sau thấy phiên bản của lần trước.
    await tx`select pg_advisory_xact_lock(hashtext('market_settings'))`;
    // Có phiên bản đã đọc → so trước khi ghi. Không gửi phiên bản (người gọi cũ, test) → ghi đè như trước.
    const check = expected ? SETTING_NAMES.filter((n) => patch[n] !== undefined && typeof expected[n] === "string") : [];
    if (check.length) {
      const keys = check.map((n) => SETTING_FIELDS[n].key);
      const rows = await tx<{ key: string; v: string }[]>`
        select key, (extract(epoch from updated_at) * 1000000)::bigint::text as v from market_settings where key = any(${keys})`;
      const cur = new Map(rows.map((r) => [r.key, r.v]));
      if (check.some((n) => (cur.get(SETTING_FIELDS[n].key) ?? "0") !== expected![n])) throw new ConflictError(SETTINGS_CONFLICT);
    }
    for (const name of SETTING_NAMES) {
      if (patch[name] === undefined) continue;
      const key = SETTING_FIELDS[name].key;
      const v = patch[name];
      await tx`
        insert into market_settings (key, value, updated_by) values (${key}, ${v === null ? tx`'null'::jsonb` : tx.json(v as never)}, ${actor})
        on conflict (key) do update set value = excluded.value, updated_at = clock_timestamp(), updated_by = excluded.updated_by`;
    }
  });
  // Danh sách cộng tác viên đổi → quyền vào trang quản trị (staff) trong bộ đệm đăng nhập đã cũ.
  if (patch.collaborators !== undefined) invalidateAllUsers();
  return loadSettings(sql);
}
