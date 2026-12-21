import type { Sql } from "../db/index.ts";
import { loadSettings } from "../settings.ts";
import { configuredPublicUrl } from "../env.ts";
import { chatLink, head, notifyChat, plain, sendChat, tag, type FetchFn } from "../notify/chat.ts";
import { userGoogleId } from "../notify/store.ts";
import { formatVnd } from "../../shared/notify.ts";
import { payCode, type LotResult, type PayStatus } from "../../shared/auction.ts";
import type { UserNotice } from "../../shared/userNotice.ts";
import { userNotice } from "../world.ts";
import { getLotRow } from "./rows.ts";

/**
 * Thông báo của đấu giá ngoài tin "auction" công khai: Google Chat cho admin khi món chốt có người thắng (webhook đấu giá ở
 * Cài đặt → Đấu giá), tin "notice" riêng cho người thắng khi admin đổi thanh toán / hủy kết quả / mời mua.
 */

export interface LotWon { id: number; title: string; code: string; amount: number; winner: string; email: string }

/** Tin Google Chat: món vừa chốt có người thắng → admin theo dõi thanh toán. origin "" → không kèm link. */
export function lotWonText(l: LotWon, origin: string, market: string): string {
  return [
    `🔨 *${plain(market) || "Chợ 3D"}* · *Đấu giá ${l.code} đã chốt*`,
    `Món: ${plain(l.title)}`,
    `Người thắng *${plain(l.winner) || l.email}* (${l.email}) với giá *${formatVnd(l.amount)}* — chờ chuyển khoản (nội dung: ${l.code}).`,
    `Theo dõi thanh toán ở tab Đấu giá: ${chatLink(origin, "/admin/", "Quản trị chợ")}`,
  ].join("\n");
}

/** Món vừa chốt có người thắng: gửi Google Chat cho admin (nếu đã khai webhook). Không throw: lỗi chỉ ghi log. */
export async function notifyLotWon(sql: Sql, lotId: number, fetchFn?: FetchFn): Promise<void> {
  try {
    const s = await loadSettings(sql);
    if (!s.auctionWebhook) return;
    const r = await getLotRow(sql, lotId);
    if (!r || !r.winner_id || r.result !== "sold") return;
    notifyChat(s.auctionWebhook, lotWonText({
      id: r.id, title: r.title, code: r.pay_code ?? payCode(r.id), amount: r.final_price ?? 0,
      winner: r.winner_name ?? "", email: r.winner_email ?? "",
    }, configuredPublicUrl(), s.gateTitle), fetchFn);
  } catch (e) {
    console.warn("[auction] Không gửi được thông báo chốt món:", (e as Error).message);
  }
}

/* ── Tin công khai vào Space chung cho mọi người trong chợ (Cài đặt → Đấu giá → Webhook thông tin đấu giá) ──
 * Không chứa email / mã chuyển khoản của người thắng. Chỉ gửi khi bật auctionPublicNotify VÀ có auctionPublicWebhook. */

export interface LotStartInfo { id: number; title: string; startPrice: number; step: number; endsAt: Date }

const vnTime = (d: Date) =>
  d.toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false });

/** Món vừa mở. origin "" (chưa đặt PUBLIC_URL) → không kèm link. */
export function lotStartedText(l: LotStartInfo, origin: string, market: string): string {
  return [
    `📣 ${head(market)} · *Đấu giá DG${l.id} bắt đầu!*`,
    `Món: *${plain(l.title)}* — giá khởi điểm *${formatVnd(l.startPrice)}*, bước giá ${formatVnd(l.step)}`,
    `Kết thúc lúc *${vnTime(l.endsAt)}* (có thể kéo dài nếu có người trả sát giờ)`,
    origin ? `👉 Vào trả giá: ${chatLink(origin, "/auction/", "Trang đấu giá")}` : "",
  ].filter(Boolean).join("\n");
}

export interface LotEndInfo {
  id: number; title: string; result: LotResult; finalPrice: number | null; bidCount: number;
  winnerName: string | null; winnerGoogleId: string | null;
}

/** Món vừa chốt: có người thắng → tag (chưa có ID Google → tên in đậm); không → "không có người thắng". */
export function lotEndedText(l: LotEndInfo, market: string): string {
  const top = `🔨 ${head(market)} · *Đấu giá DG${l.id} đã chốt*`;
  const item = `Món: *${plain(l.title)}*`;
  if (l.result !== "sold") {
    const why = l.result === "reserve_not_met" ? "chưa đạt giá sàn" : "không ai trả giá";
    return [top, item, `Phiên đấu giá đã kết thúc, không có người thắng (${why}).`].join("\n");
  }
  const who = tag(l.winnerGoogleId) || `*${plain(l.winnerName ?? "") || "người thắng"}*`;
  return [
    top, item,
    `Giá cuối *${formatVnd(l.finalPrice ?? 0)}* sau ${l.bidCount} lượt trả giá.`,
    `🎉 Chúc mừng ${who}!`,
  ].join("\n");
}

async function publicHook(sql: Sql): Promise<{ url: string; market: string } | null> {
  const s = await loadSettings(sql);
  return s.auctionPublicNotify && s.auctionPublicWebhook ? { url: s.auctionPublicWebhook, market: s.gateTitle } : null;
}

/** Món vừa mở → tin vào Space chung; chờ tới khi Google Chat nhận xong (hub xếp hàng các tin). Không throw: lỗi chỉ ghi log. */
export async function notifyLotStarted(sql: Sql, lotId: number, fetchFn?: FetchFn): Promise<void> {
  try {
    const h = await publicHook(sql);
    if (!h) return;
    const r = await getLotRow(sql, lotId);
    if (!r || !r.ends_at) return;
    await sendChat(h.url, lotStartedText({ id: r.id, title: r.title, startPrice: r.start_price, step: r.step, endsAt: r.ends_at },
      configuredPublicUrl(), h.market), fetchFn);
  } catch (e) {
    console.warn("[auction] Không gửi được tin mở món:", (e as Error).message);
  }
}

/** Món vừa chốt → tin vào Space chung; chờ tới khi Google Chat nhận xong. Không throw: lỗi chỉ ghi log. */
export async function notifyLotClosed(sql: Sql, lotId: number, fetchFn?: FetchFn): Promise<void> {
  try {
    const h = await publicHook(sql);
    if (!h) return;
    const r = await getLotRow(sql, lotId);
    if (!r || r.status !== "ended" || !r.result) return;
    const winnerGoogleId = r.winner_id ? await userGoogleId(sql, r.winner_id) : null;
    await sendChat(h.url, lotEndedText({
      id: r.id, title: r.title, result: r.result, finalPrice: r.final_price, bidCount: r.bid_count,
      winnerName: r.winner_name, winnerGoogleId,
    }, h.market), fetchFn);
  } catch (e) {
    console.warn("[auction] Không gửi được tin chốt món:", (e as Error).message);
  }
}

/** Gửi tin riêng cho người thắng (mọi phiên của họ đang ở trong chợ). Test thay `send`. */
export type NoticeFn = (userId: string, m: UserNotice) => void;
export const sendNotice: NoticeFn = userNotice;

export function lotNotice(
  lot: { id: number; title: string; finalPrice: number | null; payStatus: PayStatus | null }, event: "pay" | "void" | "offer",
): UserNotice {
  return { kind: "auction", lotId: lot.id, title: lot.title, event, payStatus: lot.payStatus, amount: lot.finalPrice };
}
