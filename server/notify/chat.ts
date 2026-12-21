import type { Request } from "express";
import { formatVnd } from "../../shared/notify.ts";
import type { OrderView } from "../../shared/orders.ts";
import { ValidationError } from "../validate.ts";
import { configuredPublicUrl } from "../env.ts";

/**
 * Gửi tin vào Google Chat qua Incoming Webhook (link đã kiểm tra bằng parseChatWebhook: chỉ chat.googleapis.com).
 * Tin dạng text: *đậm*, <url|chữ> là link. https://developers.google.com/workspace/chat/format-messages
 */

const TIMEOUT_MS = 5000;

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** Gửi một tin; lỗi mạng / HTTP khác 2xx → throw (dùng cho nút "Gửi thử" để báo lỗi cho người dùng). */
export async function sendChat(url: string, text: string, fetchFn: FetchFn = fetch): Promise<void> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Chat trả HTTP ${res.status}${body ? ": " + body.slice(0, 200) : ""}`);
  }
}

/** Gửi kiểu "bắn rồi quên": không chờ, lỗi chỉ ghi log — không được làm hỏng thao tác của người mua. */
export function notifyChat(url: string | null | undefined, text: string, fetchFn: FetchFn = fetch): void {
  if (!url) return;
  sendChat(url, text, fetchFn).catch((e) => console.warn("[notify] Không gửi được Google Chat:", (e as Error).message));
}

let warnedOrigin = false;

/**
 * Địa chỉ công khai của chợ để gắn link trong tin: PUBLIC_URL → RENDER_EXTERNAL_URL (Render tự đặt).
 * Chưa đặt: lúc chạy thật (NODE_ENV=production) KHÔNG lấy theo header Host / X-Forwarded-* (người gửi request tự đặt
 * được → link giả trong tin gửi admin) mà trả "" (tin không kèm link) và cảnh báo một lần; lúc dev mới lấy host của request.
 */
export function publicOrigin(req: Request, e: NodeJS.ProcessEnv = process.env): string {
  const env = configuredPublicUrl(e);
  if (env) return env;
  if (e.NODE_ENV === "production") {
    if (!warnedOrigin) {
      warnedOrigin = true;
      console.warn("[notify] Chưa đặt PUBLIC_URL → tin Google Chat không kèm link (không tin header Host khi chạy thật)");
    }
    return "";
  }
  const proto = String(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0].trim() || "http";
  return `${proto}://${req.get("host") ?? "localhost"}`;
}

/** Link Google Chat <url|chữ>; không có origin (chưa đặt PUBLIC_URL) → chỉ chữ. */
export function chatLink(origin: string, path: string, text: string): string {
  return origin ? `<${origin}${path}|${text}>` : text;
}

/**
 * Bỏ ký tự định dạng của Google Chat trong chữ người dùng nhập (tên, ghi chú) để không phá tin:
 * *đậm* _nghiêng_ ~gạch~ `code`, link <url|chữ> và tag <users/all> (bỏ < > | nên không còn là cú pháp),
 * xuống dòng / ký tự điều khiển (gộp thành một dòng). "@all" dạng chữ không tag ai trong tin webhook nhưng vẫn chèn
 * ký tự nối vô hình sau @ cho chắc.
 */
export function plain(s: string): string {
  return s
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ")
    .replace(/[*_~`<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=\S)/g, "@\u2060");
}

/** Tag một người trong Google Chat theo ID Google (chuỗi số đã kiểm tra lúc đăng nhập). */
export const tag = (googleId: string | null | undefined) => (googleId && /^[0-9]{1,32}$/.test(googleId) ? `<users/${googleId}>` : "");

/** Tên chợ admin đặt (Cài đặt → Cổng chào → Chữ trên cổng) đứng đầu mọi tin. */
export const head = (market: string) => `*${plain(market) || "Chợ 3D"}*`;

/** mention = ID Google của chủ sạp (null = chưa biết → không tag). */
export function orderClaimedText(o: OrderView, origin: string, market: string, mention?: string | null): string {
  const items = o.items.map((i) => `• ${plain(i.name)} × ${i.qty}`).join("\n");
  return [
    `🧾 ${head(market)} · *Đơn ${o.code} cần kiểm tra chuyển khoản* — sạp ${plain(o.stall.code)} ${plain(o.stall.name)}`,
    `Người mua *${plain(o.buyer.name) || o.buyer.email}* báo đã chuyển *${formatVnd(o.total)}* (nội dung: ${o.code}).`,
    items,
    o.note ? `Ghi chú: ${plain(o.note)}` : "",
    `Mở app ngân hàng kiểm tra rồi bấm "Đã nhận tiền": ${chatLink(origin, "/seller/", "Quản lý sạp")}`,
    tag(mention) ? `👤 Chủ sạp: ${tag(mention)}` : "",
  ].filter(Boolean).join("\n");
}

export interface LotClaim { id: number; title: string; code: string; amount: number; winner: string; email: string }

export function lotClaimedText(l: LotClaim, origin: string, market: string): string {
  return [
    `🔨 ${head(market)} · *Đấu giá ${l.code} cần kiểm tra chuyển khoản*`,
    `Món: ${plain(l.title)}`,
    `Người thắng *${plain(l.winner) || l.email}* báo đã chuyển *${formatVnd(l.amount)}* (nội dung: ${l.code}).`,
    `Kiểm tra tài khoản công ty rồi xác nhận ở tab Đấu giá: ${chatLink(origin, "/admin/", "Quản trị chợ")}`,
  ].join("\n");
}

export interface LotSubmission { id: number; title: string; startPrice: number; name: string; email: string }

export function lotSubmittedText(l: LotSubmission, origin: string, market: string): string {
  return [
    `🎁 ${head(market)} · *Có món đấu giá mới chờ duyệt (DG${l.id})*`,
    `Món: ${plain(l.title)} — giá khởi điểm *${formatVnd(l.startPrice)}*`,
    `Người đăng ký: *${plain(l.name) || l.email}* (${plain(l.email)})`,
    `Xem và duyệt ở tab Đấu giá: ${chatLink(origin, "/admin/", "Quản trị chợ")}`,
  ].join("\n");
}

/** mention = ID Google của người bấm "Gửi thử" → tag chính họ để thấy tag có hoạt động. */
export const TEST_NEXT_DEFAULT = "Khi người mua báo đã chuyển khoản, tin sẽ gửi vào đây.";

/** next = câu nói khi nào Space này có tin (mặc định: tin chuyển khoản). */
export function testText(where: string, market: string, mention?: string | null, next = TEST_NEXT_DEFAULT): string {
  const t = `✅ ${head(market)}: webhook cho ${plain(where)} hoạt động. ${next}`;
  return tag(mention) ? `${t}\n👤 Thử tag: ${tag(mention)}` : t;
}

/** Gửi tin thử (nút "Gửi thử"); lỗi từ Google Chat → 400 kèm lý do để người dùng sửa link. */
export async function sendTest(
  url: string, where: string, market: string, mention: string | null, fetchFn?: FetchFn, next?: string,
): Promise<void> {
  try { await sendChat(url, testText(where, market, mention, next), fetchFn); }
  catch (e) { throw new ValidationError("Gửi thử không được: " + (e as Error).message); }
}
