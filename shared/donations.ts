/**
 * Ủng hộ quỹ (hòm công đức): người ủng hộ tạo mã (số tiền, ẩn danh hay không) → chuyển khoản VietQR nội dung `UH<id>` →
 * bấm "Tôi đã chuyển khoản" → admin / cộng tác viên xác nhận → tên lên bảng vinh danh (tên đang dùng trong chợ hoặc
 * "Người ẩn danh"). Admin chọn hiện / ẩn tổng quỹ và số tiền từng lượt (mặc định hiện cả hai).
 */
import type { PaymentInfo } from "./orders.ts";

export const DONATION_MIN = 1_000;
export const DONATION_MAX = 100_000_000;
/**
 * Mỗi người giữ tối đa chừng này lượt chưa được xác nhận (chờ chuyển / đã báo chuyển). Lượt đã báo chuyển không tự hết hạn,
 * chờ ban tổ chức duyệt — 3 thì người ủng hộ nhiều lần bị chặn khi ban tổ chức chưa kịp duyệt, nên để 10.
 */
export const DONATION_OPEN_MAX = 10;
/** Mã chờ chuyển khoản (chưa bấm "Tôi đã chuyển khoản") quá chừng này giờ thì tự hủy (nhả chỗ trong DONATION_OPEN_MAX). */
export const DONATION_PENDING_TTL_HOURS = 48;
/** Lý do ghi vào lượt bị hủy (người ủng hộ tự hủy / quá hạn). */
export const DONATION_CANCEL_SELF = "Người ủng hộ đã hủy mã";
export const DONATION_CANCEL_EXPIRED = `Quá ${DONATION_PENDING_TTL_HOURS} giờ chưa chuyển khoản, mã tự hủy`;
export const DONATION_PRESETS = [20_000, 50_000, 100_000, 200_000, 500_000] as const;
/** Bảng vinh danh: chừng này lượt gần nhất. */
export const BOARD_RECENT = 20;
export const ANON_NAME = "Người ẩn danh";
/** Tên trên lượt ủng hộ (cột display_name, giới hạn trong DB). */
export const DONOR_NAME_MAX = 40;
export const REJECT_REASON_MAX = 200;

/** cancelled = người ủng hộ tự hủy mã chưa chuyển, hoặc mã chờ quá DONATION_PENDING_TTL_HOURS (lý do ở rejectReason). */
export const DONATION_STATUSES = ["pending", "claimed", "confirmed", "rejected", "cancelled"] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];
export const DONATION_STATUS_LABEL: Record<DonationStatus, string> = {
  pending: "Chờ chuyển khoản",
  claimed: "Đã báo chuyển, chờ xác nhận",
  confirmed: "Đã xác nhận",
  rejected: "Không xác nhận",
  cancelled: "Đã hủy",
};

/** Bộ lọc danh sách ở trang admin. */
export const DONATION_FILTERS = {
  open: ["pending", "claimed"],
  confirmed: ["confirmed"],
  rejected: ["rejected", "cancelled"],
  all: null,
} as const satisfies Record<string, readonly DonationStatus[] | null>;
export type DonationFilter = keyof typeof DONATION_FILTERS;

export const donationCode = (id: number) => `UH${id}`;

export interface DonationView {
  id: number;
  code: string;
  amount: number;
  anonymous: boolean;
  /** Tên lúc ủng hộ (tên đang dùng trong chợ). */
  name: string;
  status: DonationStatus;
  createdAt: string;
  claimedAt: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  /** Tài khoản nhận (từ cài đặt hòm công đức); null = admin chưa khai. */
  payment: PaymentInfo | null;
}

export interface AdminDonation extends DonationView { email: string | null }

export interface DonationBoard {
  /** Tổng tiền đã xác nhận; null = admin ẩn tổng. */
  total: number | null;
  /** Số lượt đã xác nhận. */
  count: number;
  /** Mục tiêu (0 = không đặt hoặc đang ẩn tổng). */
  goal: number;
  /** Lượt đã xác nhận gần nhất (mới trước); name = null là ẩn danh; amount = null khi admin ẩn số tiền từng lượt. */
  recent: { name: string | null; amount: number | null; at: string }[];
}

export const EMPTY_BOARD: DonationBoard = { total: 0, count: 0, goal: 0, recent: [] };

/** Room → mọi người: bảng vinh danh đổi; thank = có lượt vừa được xác nhận (lời cảm ơn + chữ chạy). */
export interface DonationMsg { board: DonationBoard; thank?: { name: string | null; amount: number | null } }

/** Cài đặt ẩn / hiện số tiền trên bảng vinh danh. */
export interface BoardVisibility { goal: number; showTotal: boolean; showAmounts: boolean }

export const boardName = (name: string | null) => name ?? ANON_NAME;
