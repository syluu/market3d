import {
  DEFAULT_SETTINGS, SETTING_FIELDS, SETTING_NAMES, type MarketSettings,
} from "../shared/settings.ts";
import type { Sql } from "./db/index.ts";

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
 */
export async function saveSettings(sql: Sql, patch: Partial<MarketSettings>, actor: string | null): Promise<MarketSettings> {
  await sql.begin(async (tx) => {
    for (const name of SETTING_NAMES) {
      if (patch[name] === undefined) continue;
      const key = SETTING_FIELDS[name].key;
      const v = patch[name];
      await tx`
        insert into market_settings (key, value, updated_by) values (${key}, ${v === null ? tx`'null'::jsonb` : tx.json(v as never)}, ${actor})
        on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`;
    }
  });
  return loadSettings(sql);
}
