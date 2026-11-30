import type { Role } from "./catalog.ts";

/** Ô lớn nhất cho phép (128 ô = 64 hàng; atlas biển tên cao 64×128 = 4096 px). */
export const MAX_SLOT = 127;
export const STALL_NAME_MAX = 40;

export interface AdminStall {
  id: number;
  slot: number;
  code: string;
  name: string;
  awningColor: number;
  /** Email Google đã gán (có thể chưa đăng nhập lần nào) */
  sellerEmail: string | null;
  /** Tên hiển thị khi người bán đã đăng nhập và được nối với sạp */
  sellerName: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  stallId: number | null;
  stallCode: string | null;
}

export interface AoiStatus {
  settings: { enabled: boolean; max: number; radius: number };
  limits: { max: { min: number; max: number }; radius: { min: number; max: number } };
  online: number;
  visibleAvg: number;
}

/** POST /api/admin/banners/:id/approve (và reject, kèm reason): đúng bản admin đang xem. */
export interface BannerSubmission {
  path: string;
  submittedAt: string;
}

/** GET /api/admin/banners: một banner đang chờ duyệt. */
export interface AdminBanner {
  stallId: number;
  code: string;
  stallName: string;
  /** Tên hiển thị của người bán (null nếu người bán chưa đăng nhập lần nào) */
  sellerName: string | null;
  sellerEmail: string | null;
  /** Đường dẫn bản chờ duyệt. Gửi lại nguyên văn khi duyệt/từ chối (khác bản đang chờ → 409). */
  path: string;
  /**
   * Thời điểm người bán gửi bản này (UTC, đủ micro giây: "2026-11-28T03:04:05.123456Z"). Gửi lại nguyên văn
   * khi duyệt/từ chối: người bán đã gửi lại (kể cả cùng path) → 409.
   */
  submittedAt: string;
  /** Signed URL hạn 10 phút; null nếu file không còn trong Storage. */
  url: string | null;
  thumbUrl: string | null;
  /** Bản _s của banner đang hiện trong chợ (sẽ bị thay nếu duyệt), null nếu chưa có. */
  currentUrl: string | null;
}

/**
 * Tên khu quản trị theo vai trò: admin "Quản trị chợ" (toàn quyền), cộng tác viên "Quản lý chợ" (không có Cài đặt,
 * Cộng tác viên) — để cộng tác viên không hiểu nhầm là mình có quyền admin.
 */
export function staffTitle(staff: "admin" | "collab" | null | undefined): string {
  return staff === "collab" ? "Quản lý chợ" : "Quản trị chợ";
}
