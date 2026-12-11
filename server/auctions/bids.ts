import type { Sql } from "../db/index.ts";
import { checkBid, extendEnd, type LotStatus } from "../../shared/auction.ts";
import { HIDDEN_STATUSES } from "./rows.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

export interface BidOutcome {
  lotId: number;
  amount: number;
  /** Giờ kết thúc mới (ISO) */
  endsAt: string;
  /** true = lần trả này làm cộng giờ */
  extended: boolean;
}

/**
 * Trả giá: một transaction khóa dòng của món (`for update`), nên hai người bấm cùng lúc thì người sau thấy giá mới và nhận
 * 409 "Giá thấp nhất bây giờ là …". Giờ là giờ của server Node, cùng đồng hồ với bộ lập lịch. nowMs = lúc server NHẬN request
 * (trước đăng nhập / chờ DB): nhận trước giờ kết thúc là hợp lệ dù xử lý xong muộn hơn — bộ lập lịch chờ thêm BID_GRACE_MS mới
 * chốt món, nên món vẫn live khi lượt trả bấm giây cuối được ghi.
 * Người đang dẫn được trả đè lên giá của chính mình.
 */
export async function placeBid(sql: Sql, lotId: number, userId: string, amount: unknown, nowMs = Date.now()): Promise<BidOutcome> {
  return sql.begin(async (tx) => {
    const [l] = await tx<{
      status: LotStatus; ends_at: Date | null; start_price: number; step: number; current_price: number | null;
      bid_count: number; extend_window_sec: number; extend_sec: number;
    }[]>`
      select status, ends_at, start_price, step, current_price, bid_count, extend_window_sec, extend_sec
      from auction_lots where id = ${lotId} for update`;
    if (!l || HIDDEN_STATUSES.includes(l.status)) throw new NotFoundError("Không có món đấu giá này");
    if (l.status === "scheduled") throw new ConflictError("Món này chưa bắt đầu đấu giá");
    if (l.status !== "live" || !l.ends_at || nowMs >= l.ends_at.getTime()) throw new ConflictError("Phiên đấu giá đã kết thúc");
    const c = checkBid({ startPrice: l.start_price, step: l.step, currentPrice: l.current_price, bidCount: l.bid_count }, amount);
    if (!c.ok) throw c.low ? new ConflictError(c.error) : new ValidationError(c.error);
    const value = amount as number;
    const endMs = l.ends_at.getTime();
    const newEnd = extendEnd(endMs, nowMs, l.extend_window_sec, l.extend_sec);
    const at = new Date(nowMs);
    await tx`insert into auction_bids (lot_id, user_id, amount, created_at) values (${lotId}, ${userId}, ${value}, ${at})`;
    await tx`
      update auction_lots set current_price = ${value}, leader_id = ${userId}, bid_count = bid_count + 1,
        ends_at = ${new Date(newEnd)}, updated_at = ${at}
      where id = ${lotId}`;
    return { lotId, amount: value, endsAt: new Date(newEnd).toISOString(), extended: newEnd !== endMs };
  });
}
