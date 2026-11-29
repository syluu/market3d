/**
 * Đăng ký thuê sạp (ô trống "Cho thuê"): người dùng gửi tên sạp + ghi chú loại hàng → chờ chủ chợ duyệt.
 * Dùng chung cho server (server/rent/requests.ts, server/api/rent.ts) và client (client/src/rent.ts, tab admin).
 */

export const RENT_NOTE_MAX = 300;
export const RENT_REASON_MAX = 200;

export type RentStatus = "pending" | "approved" | "rejected" | "cancelled";

/** Đăng ký của chính người đang xem (GET /api/rent/:slot). */
export interface MyRentRequest {
  id: number;
  slot: number;
  code: string;
  stallName: string;
  note: string;
  status: RentStatus;
  rejectReason: string | null;
  createdAt: string;
}

/** GET /api/rent/:slot: tình trạng một ô. */
export interface RentSlotInfo {
  slot: number;
  code: string;
  /** false = ô đã có sạp (vừa được duyệt / admin vừa gán). */
  vacant: boolean;
  /** Số đăng ký đang chờ duyệt cho ô này (kể cả của mình). */
  pending: number;
  /** Đăng ký mới nhất của mình cho ô này (null nếu chưa đăng nhập / chưa đăng ký). */
  mine: MyRentRequest | null;
  /** Đăng ký đang chờ của mình ở ô KHÁC (mỗi người chỉ một đăng ký chờ một lúc). */
  pendingElsewhere: { slot: number; code: string } | null;
}

/** POST /api/rent */
export interface RentInput { slot: number; stallName: string; note: string }

/** Một dòng trong tab admin "Thuê sạp". */
export interface AdminRentRequest {
  id: number;
  slot: number;
  code: string;
  stallName: string;
  note: string;
  email: string;
  displayName: string;
  status: RentStatus;
  rejectReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** Ô còn trống (duyệt được). */
  vacant: boolean;
  /** Số đăng ký đang chờ của cùng ô. */
  pendingForSlot: number;
  /** Người đăng ký đã có sạp khác (không duyệt được). */
  hasStall: boolean;
}
