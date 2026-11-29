/**
 * Cài đặt chung của chợ (admin đổi ở /admin → Cài đặt), lưu ở bảng market_settings (mỗi cài đặt một dòng jsonb).
 * Phần `public` được gửi cho mọi người trong catalog (`Catalog.settings`), nên đổi cài đặt = catalog đổi version
 * → mọi client tải lại catalog sau ~1 giây, không cần tải lại trang.
 *
 * Thêm một cài đặt mới (ví dụ sân khấu: slide, nhạc):
 *  1. thêm trường vào MarketSettings + DEFAULT_SETTINGS;
 *  2. thêm một dòng vào SETTING_FIELDS: tên khóa trong DB (snake_case), có công khai không, hàm kiểm tra;
 *  3. client đọc catalog.settings.<trường> (main.ts: settingsChanged → chỉ dựng lại phần liên quan).
 * Không cần migration: khóa chưa có dòng trong DB thì dùng giá trị mặc định; giá trị hỏng trong DB cũng về mặc định.
 */

export const GATE_THEMES = [
  { id: "default", label: "Mặc định" },
  { id: "christmas", label: "Giáng sinh" },
  { id: "tet", label: "Năm mới / Tết" },
  { id: "midautumn", label: "Trung thu" },
] as const;
export type GateTheme = (typeof GATE_THEMES)[number]["id"];

export function isGateTheme(v: unknown): v is GateTheme {
  return typeof v === "string" && GATE_THEMES.some((t) => t.id === v);
}

export const GATE_TITLE_MAX = 40;

export interface MarketSettings {
  /** Trang trí cổng chào ở lối vào. */
  gateTheme: GateTheme;
  /** Chữ lớn trên bảng cổng chào. */
  gateTitle: string;
}

export const DEFAULT_SETTINGS: MarketSettings = { gateTheme: "default", gateTitle: "CHỢ 3D" };

/** Phần gửi cho mọi người (trong catalog). Cài đặt không công khai (nếu sau này có) bị bỏ ra. */
export type PublicSettings = MarketSettings;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseGateTheme(v: unknown): ParseResult<GateTheme> {
  return isGateTheme(v) ? { ok: true, value: v } : { ok: false, error: "Chủ đề cổng không hợp lệ" };
}

// Ký tự điều khiển (kể cả NUL), ký tự định hướng/vô hình hay dùng để giả chữ.
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

function parseGateTitle(v: unknown): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: "Tên cổng phải là chuỗi" };
  if (BAD_CHARS.test(v.replace(/[\t\n\r]/g, " "))) return { ok: false, error: "Tên cổng có ký tự không hợp lệ" };
  const t = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, error: "Tên cổng không được để trống" };
  if ([...t].length > GATE_TITLE_MAX) return { ok: false, error: `Tên cổng tối đa ${GATE_TITLE_MAX} ký tự` };
  return { ok: true, value: t };
}

interface FieldDef<K extends keyof MarketSettings> {
  /** Khóa trong bảng market_settings. */
  key: string;
  /** true → có trong catalog cho mọi người. */
  public: boolean;
  parse: (v: unknown) => ParseResult<MarketSettings[K]>;
}

export const SETTING_FIELDS: { [K in keyof MarketSettings]: FieldDef<K> } = {
  gateTheme: { key: "gate_theme", public: true, parse: parseGateTheme },
  gateTitle: { key: "gate_title", public: true, parse: parseGateTitle },
};

export const SETTING_NAMES = Object.keys(SETTING_FIELDS) as (keyof MarketSettings)[];

/**
 * Kiểm tra body PUT /api/admin/settings: object chỉ gồm các trường đã biết (đổi một phần cũng được).
 * Trả về các trường đã chuẩn hóa, hoặc lỗi (tiếng Việt, hiện cho admin).
 */
export function parseSettingsPatch(body: unknown): ParseResult<Partial<MarketSettings>> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body phải là JSON object" };
  const src = body as Record<string, unknown>;
  const out: Partial<Record<keyof MarketSettings, unknown>> = {};
  const keys = Object.keys(src);
  if (!keys.length) return { ok: false, error: "Không có cài đặt nào để lưu" };
  for (const k of keys) {
    if (!(SETTING_NAMES as string[]).includes(k)) return { ok: false, error: `Không có cài đặt "${k.slice(0, 40)}"` };
    const r = SETTING_FIELDS[k as keyof MarketSettings].parse(src[k]);
    if (!r.ok) return r;
    out[k as keyof MarketSettings] = r.value;
  }
  return { ok: true, value: out as Partial<MarketSettings> };
}

/** Giữ lại phần công khai. */
export function publicSettings(s: MarketSettings): PublicSettings {
  const out: Partial<Record<keyof MarketSettings, unknown>> = {};
  for (const k of SETTING_NAMES) if (SETTING_FIELDS[k].public) out[k] = s[k];
  return out as PublicSettings;
}

/** Đọc settings từ dữ liệu không tin cậy (catalog cũ trong localStorage, server cũ): trường thiếu/hỏng → mặc định. */
export function normalizeSettings(v: unknown): MarketSettings {
  const src = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SETTINGS } as Record<keyof MarketSettings, unknown>;
  for (const k of SETTING_NAMES) {
    const r = SETTING_FIELDS[k].parse(src[k]);
    if (r.ok) out[k] = r.value;
  }
  return out as MarketSettings;
}
