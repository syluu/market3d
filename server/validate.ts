import { AWNING_COLORS, NAME_MAX_LEN, sanitizeLook, type Look } from "../shared/config.ts";
import { MAX_SLOT, STALL_NAME_MAX } from "../shared/admin.ts";
import { parseSettingsPatch, type MarketSettings } from "../shared/settings.ts";

/** Lỗi dữ liệu đầu vào → HTTP 400 với message này. */
export class ValidationError extends Error {}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ValidationError("Body phải là JSON object");
  return body as Record<string, unknown>;
}

export function normEmail(v: unknown): string {
  if (typeof v !== "string") throw new ValidationError("Email không hợp lệ");
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new ValidationError("Email không hợp lệ");
  return e;
}

export function parseId(raw: string): number {
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  if (id <= 0) throw new ValidationError("id không hợp lệ");
  return id;
}

export function parseUuid(raw: string): string {
  if (!UUID_RE.test(raw)) throw new ValidationError("id không hợp lệ");
  return raw.toLowerCase();
}

export interface StallInput {
  slot?: number;
  name?: string;
  awningColor?: number;
  /** null = bỏ gán người bán */
  sellerEmail?: string | null;
}

export function parseStallInput(body: unknown, mode: "create" | "update"): StallInput {
  const b = asObject(body);
  const out: StallInput = {};
  if (b.slot !== undefined && b.slot !== null) {
    if (!Number.isInteger(b.slot) || (b.slot as number) < 0 || (b.slot as number) > MAX_SLOT) {
      throw new ValidationError(`Ô phải là số nguyên 0–${MAX_SLOT}`);
    }
    out.slot = b.slot as number;
  }
  if (b.name !== undefined) {
    if (typeof b.name !== "string") throw new ValidationError("Tên sạp không hợp lệ");
    const n = b.name.replace(/\s+/g, " ").trim();
    if (!n || n.length > STALL_NAME_MAX) throw new ValidationError(`Tên sạp cần 1–${STALL_NAME_MAX} ký tự`);
    out.name = n;
  } else if (mode === "create") {
    throw new ValidationError("Thiếu tên sạp");
  }
  if (b.awningColor !== undefined) {
    if (!Number.isInteger(b.awningColor) || (b.awningColor as number) < 0 || (b.awningColor as number) >= AWNING_COLORS.length) {
      throw new ValidationError("Màu mái không hợp lệ");
    }
    out.awningColor = b.awningColor as number;
  }
  if ("sellerEmail" in b) {
    out.sellerEmail = b.sellerEmail === null || b.sellerEmail === "" ? null : normEmail(b.sellerEmail);
  }
  if (mode === "update" && Object.keys(out).length === 0) throw new ValidationError("Không có gì để cập nhật");
  return out;
}

export interface UserPatch { role?: "user" | "admin"; disabled?: boolean }

export function parseUserPatch(body: unknown): UserPatch {
  const b = asObject(body);
  const out: UserPatch = {};
  if (b.role !== undefined) {
    if (b.role !== "user" && b.role !== "admin") throw new ValidationError("role phải là user hoặc admin");
    out.role = b.role;
  }
  if (b.disabled !== undefined) {
    if (typeof b.disabled !== "boolean") throw new ValidationError("disabled phải là true/false");
    out.disabled = b.disabled;
  }
  if (Object.keys(out).length === 0) throw new ValidationError("Không có gì để cập nhật");
  return out;
}

export interface MePatch {
  displayName?: string;
  look?: Look;
  /** Giữ tên hiện tại, chỉ đánh dấu đã xác nhận. */
  confirmName?: true;
}

/** Gom khoảng trắng, cắt hai đầu; 1–NAME_MAX_LEN ký tự. */
export function parseDisplayName(v: unknown): string {
  if (typeof v !== "string") throw new ValidationError("Tên hiển thị không hợp lệ");
  const n = v.replace(/\s+/g, " ").trim();
  if (!n || n.length > NAME_MAX_LEN) throw new ValidationError(`Tên hiển thị cần 1–${NAME_MAX_LEN} ký tự`);
  return n;
}

export function parseMePatch(body: unknown): MePatch {
  const b = asObject(body);
  const out: MePatch = {};
  if (b.displayName !== undefined) out.displayName = parseDisplayName(b.displayName);
  if (b.look !== undefined) {
    const look = sanitizeLook(b.look);
    if (!look) throw new ValidationError("Trang phục không hợp lệ");
    out.look = look;
  }
  if (b.confirmName !== undefined) {
    if (b.confirmName !== true) throw new ValidationError("confirmName phải là true");
    out.confirmName = true;
  }
  if (Object.keys(out).length === 0) throw new ValidationError("Không có gì để cập nhật");
  return out;
}

/** PUT /api/admin/settings: một phần cài đặt, chỉ các trường đã biết (shared/settings.ts). */
export function parseSettingsInput(body: unknown): Partial<MarketSettings> {
  const r = parseSettingsPatch(body);
  if (!r.ok) throw new ValidationError(r.error);
  return r.value;
}
