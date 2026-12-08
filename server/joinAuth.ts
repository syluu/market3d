import type { Look } from "../shared/config.ts";
import type { Role } from "../shared/catalog.ts";
import { AccountConflictError, AuthError, EmailDomainError, type Auth } from "./auth.ts";

/** Người đã đăng nhập vào chợ: tên + trang phục lấy từ DB (theo tài khoản), không tin options của client. */
export interface JoinIdentity {
  userId: string;
  name: string;
  look: Look | null;
  role: Role;
  stallId: number | null;
}

export interface JoinAuthDeps {
  /** null = chưa cấu hình đăng nhập (Supabase / Keycloak) → ai cũng vào được như khách. */
  auth: Auth | null;
  /** ALLOW_GUESTS=1: cho khách không token vào (chỉ dùng khi chạy bot load test). */
  allowGuests: boolean;
}

/** Từ chối vào chợ; message hiện thẳng cho người dùng. retry = lỗi tạm thời (thử lại được). */
export class JoinRejectedError extends Error {
  constructor(message: string, public retry = false) { super(message); }
}

export const MSG_LOGIN_REQUIRED = "Cần đăng nhập để vào chợ";
export const MSG_DISABLED = "Tài khoản đã bị khóa";
export const MSG_INVALID = "Phiên đăng nhập không hợp lệ, hãy đăng nhập lại";
export const MSG_CONFLICT = "Email này đã gắn với một tài khoản khác. Liên hệ admin.";
export const MSG_UNAVAILABLE = "Không kiểm tra được đăng nhập, thử lại sau";

/**
 * Kiểm tra token khi vào phòng. Trả về null = khách (được phép), JoinIdentity = người đã đăng nhập.
 * Ném JoinRejectedError khi không cho vào.
 */
export async function authorizeJoin(token: unknown, deps: JoinAuthDeps): Promise<JoinIdentity | null> {
  const hasToken = typeof token === "string" && token !== "";
  if (!deps.auth || (deps.allowGuests && !hasToken)) return null;
  if (!hasToken) throw new JoinRejectedError(MSG_LOGIN_REQUIRED);
  let u;
  try {
    u = await deps.auth.userFromToken(token);
  } catch (e) {
    // Email ngoài tên miền được phép: báo đúng lý do ("Chợ chỉ dành cho email @…"), không phải "phiên hỏng".
    if (e instanceof EmailDomainError) throw new JoinRejectedError(e.message);
    if (e instanceof AuthError) throw new JoinRejectedError(MSG_INVALID);
    if (e instanceof AccountConflictError) throw new JoinRejectedError(MSG_CONFLICT);
    console.error("[room] Không kiểm tra được đăng nhập:", e);
    throw new JoinRejectedError(MSG_UNAVAILABLE, true);
  }
  if (u.disabled) throw new JoinRejectedError(MSG_DISABLED);
  return { userId: u.id, name: u.displayName, look: u.look, role: u.role, stallId: u.stallId };
}
