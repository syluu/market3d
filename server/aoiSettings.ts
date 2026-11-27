import { AOI_ENTER, AOI_EXIT, AOI_MAX, MAX_CLIENTS } from "../shared/config.ts";

/**
 * Cấu hình AOI mà admin đổi được lúc server đang chạy (tab Cài đặt của trang /admin, API /api/admin/aoi).
 * MarketRoom đọc object này mỗi lần tính tầm nhìn, nên thay đổi có hiệu lực sau ≤ 1/AOI_HZ giây.
 *
 * Giá trị khởi động lấy từ biến môi trường (để đặt mặc định trên Render), không có thì dùng shared/config.ts:
 *   AOI_ENABLED=false   → tắt AOI: ai cũng thấy cả chợ
 *   AOI_MAX=60          → số người tối đa mỗi người thấy
 *   AOI_RADIUS=40       → bán kính vào tầm nhìn (m)
 * Thay đổi qua tab Cài đặt của trang /admin (API /api/admin/aoi) chỉ nằm trong RAM: server khởi động lại sẽ về giá trị biến môi trường.
 */
export interface AoiSettings {
  /** false = mọi người thấy tất cả mọi người (tốn băng thông ~ số người²). */
  enabled: boolean;
  /** Số người tối đa mỗi người nhìn thấy khi bật AOI. */
  max: number;
  /** Bán kính (m) để một người mới vào tầm nhìn. Người đang thấy được giữ thêm AOI_HYSTERESIS mét. */
  radius: number;
}

/** Khoảng chênh giữa bán kính vào và ra, tránh nhấp nháy ở mép. */
export const AOI_HYSTERESIS = AOI_EXIT - AOI_ENTER;

export const AOI_LIMITS = {
  max: { min: 1, max: MAX_CLIENTS },
  radius: { min: 5, max: 300 },
} as const;

function envNumber(name: string, fallback: number, lim: { min: number; max: number }): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < lim.min || n > lim.max) {
    console.warn(`[aoi] Bỏ qua ${name}=${raw} (cần số trong ${lim.min}–${lim.max}), dùng ${fallback}`);
    return fallback;
  }
  return n;
}

export const aoiSettings: AoiSettings = {
  enabled: !/^(0|false|off|no)$/i.test(process.env.AOI_ENABLED ?? ""),
  max: Math.round(envNumber("AOI_MAX", AOI_MAX, AOI_LIMITS.max)),
  radius: envNumber("AOI_RADIUS", AOI_ENTER, AOI_LIMITS.radius),
};

/**
 * Áp dụng thay đổi từ admin. Chỉ nhận các trường hợp lệ; có lỗi thì không đổi gì cả.
 */
export function updateAoiSettings(input: unknown): { ok: true; settings: AoiSettings } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "Body phải là JSON object" };
  const body = input as Record<string, unknown>;
  const next = { ...aoiSettings };

  if ("enabled" in body) {
    if (typeof body.enabled !== "boolean") return { ok: false, error: "enabled phải là true/false" };
    next.enabled = body.enabled;
  }
  for (const key of ["max", "radius"] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    const lim = AOI_LIMITS[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < lim.min || v > lim.max) {
      return { ok: false, error: `${key} phải là số trong khoảng ${lim.min}–${lim.max}` };
    }
    next[key] = key === "max" ? Math.round(v) : v;
  }

  Object.assign(aoiSettings, next);
  return { ok: true, settings: { ...aoiSettings } };
}
