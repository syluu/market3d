import type { Sql } from "../db/index.ts";
import { loadSettings } from "../settings.ts";
import { configuredPublicUrl } from "../env.ts";
import { chatLink, notifyChat, plain, type FetchFn } from "../notify/chat.ts";
import { formatVnd } from "../../shared/notify.ts";
import { payCode, type PayStatus } from "../../shared/auction.ts";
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

/** Gửi tin riêng cho người thắng (mọi phiên của họ đang ở trong chợ). Test thay `send`. */
export type NoticeFn = (userId: string, m: UserNotice) => void;
export const sendNotice: NoticeFn = userNotice;

export function lotNotice(
  lot: { id: number; title: string; finalPrice: number | null; payStatus: PayStatus | null }, event: "pay" | "void" | "offer",
): UserNotice {
  return { kind: "auction", lotId: lot.id, title: lot.title, event, payStatus: lot.payStatus, amount: lot.finalPrice };
}
