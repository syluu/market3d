/**
 * Tin "notice" room gửi riêng cho (các phiên của) MỘT tài khoản đang ở trong chợ: người bán / admin đổi trạng thái đơn của
 * người mua, admin đổi trạng thái thanh toán / hủy kết quả / mời mua món đấu giá. Client hiện popup (orderToast.ts).
 * Dùng chung server và client.
 */
import type { OrderStatus } from "./orders.ts";
import type { PayStatus } from "./auction.ts";

export type UserNotice =
  /** Đơn của người mua đổi trạng thái (người bán / admin xác nhận, từ chối, giao xong). */
  | { kind: "order"; orderId: number; code: string; status: OrderStatus; stall: string; reason: string | null }
  /**
   * Món đấu giá của người thắng: pay = admin đổi trạng thái thanh toán; void = admin hủy kết quả (không thanh toán);
   * offer = được mời mua với giá mình đã trả (người giá cao kế tiếp, sau khi người thắng trước bị hủy).
   */
  | { kind: "auction"; lotId: number; title: string; event: "pay" | "void" | "offer"; payStatus: PayStatus | null; amount: number | null };

/** Sự kiện trên window (client): danh sách đơn của người mua cần tải lại (chip "Đơn chờ", popup "Đơn của tôi"). */
export const BUYER_ORDERS_REFRESH = "cho3d:buyer-orders-refresh";
