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
  /** Số đơn chưa xong (chờ chuyển khoản, chờ xác nhận, đã trả tiền chưa giao): còn đơn thì không đổi người bán được. */
  openOrders?: number;
}

/** GET /api/admin/pending-counts: số việc đang chờ, hiện trên nhãn tab. */
export interface PendingCounts {
  /** Banner chờ duyệt */
  banners: number;
  /** Đăng ký thuê sạp chờ duyệt */
  rentals: number;
  /** Lượt ủng hộ đã báo chuyển khoản, chờ xác nhận */
  donations: number;
  /** Đơn người mua đã báo chuyển khoản, chờ xác nhận */
  orders: number;
  /** Người thắng đấu giá đã báo chuyển khoản, chờ xác nhận */
  auctions: number;
}

/** GET /api/admin/audit: một dòng nhật ký thao tác. */
export interface AuditEntry {
  id: string;
  at: string;
  /** Email người làm lúc đó ("" = hệ thống) */
  actor: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
}

/** Tên tiếng Việt của các thao tác trong nhật ký (thiếu thì hiện nguyên action). */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  "stall.create": "Tạo sạp", "stall.update": "Sửa sạp", "stall.seller": "Đổi người bán", "stall.remove": "Gỡ sạp",
  "user.update": "Sửa người dùng", "settings.update": "Sửa cài đặt", "aoi.update": "Sửa AOI",
  "order.confirm": "Xác nhận đơn đã trả tiền", "order.reject": "Hủy đơn", "order.complete": "Đơn đã giao", "order.remove": "Xóa đơn hàng",
  "donation.create": "Thêm ủng hộ thủ công", "donation.confirm": "Xác nhận ủng hộ", "donation.reject": "Từ chối ủng hộ", "donation.remove": "Xóa ủng hộ",
  "banner.approve": "Duyệt banner", "banner.reject": "Từ chối banner",
  "rental.approve": "Duyệt thuê sạp", "rental.reject": "Từ chối thuê sạp",
  "stage.confirm": "Thêm nhạc / ảnh sân khấu",
  "auction.create": "Tạo món đấu giá", "auction.update": "Sửa món đấu giá", "auction.remove": "Xóa món đấu giá",
  "auction.order": "Sắp xếp món đấu giá", "auction.schedule": "Lên lịch đấu giá", "auction.unschedule": "Bỏ lịch đấu giá",
  "auction.start": "Bắt đầu đấu giá", "auction.cancel": "Hủy phiên đấu giá", "auction.relist": "Đấu lại",
  "auction.pay": "Đổi trạng thái thanh toán đấu giá", "auction.void": "Hủy kết quả đấu giá",
  "auction.offer": "Mời người giá cao thứ hai",
};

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
  /** Chế độ chợ đông (shared/crowd.ts): đang tự giảm tầm nhìn / đang cho bot rút. */
  crowd?: { crowded: boolean; botsPaused: boolean; aoiMax: number };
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
