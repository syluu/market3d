/**
 * Thông báo đơn hàng: webhook Google Chat (sạp tự khai, admin khai cho đấu giá) và tin "order" room gửi cho chủ sạp
 * đang ở trong chợ (popup trên đầu màn hình). Dùng chung server và client.
 */

export const WEBHOOK_URL_MAX = 600;

/**
 * Chỉ nhận Incoming Webhook của Google Chat: https://chat.googleapis.com/v1/spaces/<space>/messages?key=…&token=…
 * Giới hạn đúng host này để server không bị dùng gọi tới địa chỉ tùy ý (SSRF).
 */
const CHAT_WEBHOOK_RE = /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]+\/messages\?\S+$/;

export type WebhookResult = { ok: true; value: string | null } | { ok: false; error: string };

/** null / "" = không dùng webhook; còn lại phải là link Incoming Webhook của Google Chat. */
export function parseChatWebhook(v: unknown): WebhookResult {
  if (v === null || v === undefined || v === "") return { ok: true, value: null };
  if (typeof v !== "string") return { ok: false, error: "Link webhook phải là chuỗi" };
  const t = v.trim();
  if (!t) return { ok: true, value: null };
  if (t.length > WEBHOOK_URL_MAX) return { ok: false, error: `Link webhook tối đa ${WEBHOOK_URL_MAX} ký tự` };
  if (!CHAT_WEBHOOK_RE.test(t)) {
    return { ok: false, error: "Link webhook phải là Incoming Webhook của Google Chat (https://chat.googleapis.com/v1/spaces/…)" };
  }
  return { ok: true, value: t };
}

/** Room → máy chủ sạp: có đơn mới ("new") hoặc người mua vừa báo đã chuyển khoản ("claimed"). */
export interface OrderNoticeMsg {
  kind: "new" | "claimed";
  orderId: number;
  code: string;
  stallId: number;
  total: number;
  buyer: string;
  /** Số món (cộng số lượng). */
  qty: number;
}

/** Sự kiện trên window (client): tab Đơn hàng của người bán tải lại ngay (có tin "order" / bấm popup báo đơn). */
export const ORDERS_REFRESH = "cho3d:orders-refresh";

export function formatVnd(n: number): string {
  return n.toLocaleString("vi-VN") + "đ";
}
