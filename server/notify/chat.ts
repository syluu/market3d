import type { Request } from "express";
import { formatVnd } from "../../shared/notify.ts";
import type { OrderView } from "../../shared/orders.ts";
import { ValidationError } from "../validate.ts";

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

/**
 * Địa chỉ công khai của chợ để gắn link trong tin: PUBLIC_URL → RENDER_EXTERNAL_URL (Render tự đặt) → host của request.
 */
export function publicOrigin(req: Request): string {
  const env = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/+$/, "");
  if (env) return env;
  const proto = String(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0].trim() || "http";
  return `${proto}://${req.get("host") ?? "localhost"}`;
}

/** Bỏ ký tự định dạng của Google Chat trong chữ người dùng nhập (tên, ghi chú) để không phá tin. */
function plain(s: string): string {
  return s.replace(/[*_~`<>|]/g, " ").replace(/\s+/g, " ").trim();
}

/** Tag một người trong Google Chat theo ID Google (chuỗi số đã kiểm tra lúc đăng nhập). */
const tag = (googleId: string | null | undefined) => (googleId && /^[0-9]{1,32}$/.test(googleId) ? `<users/${googleId}>` : "");

/** Tên chợ admin đặt (Cài đặt → Cổng chào → Chữ trên cổng) đứng đầu mọi tin. */
const head = (market: string) => `*${plain(market) || "Chợ 3D"}*`;

/** mention = ID Google của chủ sạp (null = chưa biết → không tag). */
export function orderClaimedText(o: OrderView, origin: string, market: string, mention?: string | null): string {
  const items = o.items.map((i) => `• ${plain(i.name)} × ${i.qty}`).join("\n");
  return [
    `🧾 ${head(market)} · *Đơn ${o.code} cần kiểm tra chuyển khoản* — sạp ${plain(o.stall.code)} ${plain(o.stall.name)}`,
    `Người mua *${plain(o.buyer.name) || o.buyer.email}* báo đã chuyển *${formatVnd(o.total)}* (nội dung: ${o.code}).`,
    items,
    o.note ? `Ghi chú: ${plain(o.note)}` : "",
    `Mở app ngân hàng kiểm tra rồi bấm "Đã nhận tiền": <${origin}/seller/|Quản lý sạp>`,
    tag(mention) ? `👤 Chủ sạp: ${tag(mention)}` : "",
  ].filter(Boolean).join("\n");
}

export interface LotClaim { id: number; title: string; code: string; amount: number; winner: string; email: string }

export function lotClaimedText(l: LotClaim, origin: string, market: string): string {
  return [
    `🔨 ${head(market)} · *Đấu giá ${l.code} cần kiểm tra chuyển khoản*`,
    `Món: ${plain(l.title)}`,
    `Người thắng *${plain(l.winner) || l.email}* báo đã chuyển *${formatVnd(l.amount)}* (nội dung: ${l.code}).`,
    `Kiểm tra tài khoản công ty rồi xác nhận ở tab Đấu giá: <${origin}/admin/|Quản trị chợ>`,
  ].join("\n");
}

/** mention = ID Google của người bấm "Gửi thử" → tag chính họ để thấy tag có hoạt động. */
export function testText(where: string, market: string, mention?: string | null): string {
  const t = `✅ ${head(market)}: webhook cho ${plain(where)} hoạt động. Khi người mua báo đã chuyển khoản, tin sẽ gửi vào đây.`;
  return tag(mention) ? `${t}\n👤 Thử tag: ${tag(mention)}` : t;
}

/** Gửi tin thử (nút "Gửi thử"); lỗi từ Google Chat → 400 kèm lý do để người dùng sửa link. */
export async function sendTest(
  url: string, where: string, market: string, mention: string | null, fetchFn?: FetchFn,
): Promise<void> {
  try { await sendChat(url, testText(where, market, mention), fetchFn); }
  catch (e) { throw new ValidationError("Gửi thử không được: " + (e as Error).message); }
}
