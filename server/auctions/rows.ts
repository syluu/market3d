import type { Sql } from "../db/index.ts";
import type { PaymentInfo } from "../../shared/orders.ts";
import {
  RECENT_BIDS, type AdminLot, type BidView, type LotPublic, type LotResult, type LotStatus, type PayStatus,
} from "../../shared/auction.ts";

/** Một dòng auction_lots kèm tên người dẫn / người thắng (LOT_SELECT). */
export interface LotRow {
  id: number;
  title: string;
  description: string;
  images: string[];
  start_price: number;
  step: number;
  reserve_price: number | null;
  duration_sec: number;
  extend_window_sec: number;
  extend_sec: number;
  sort: number;
  status: LotStatus;
  starts_at: Date | null;
  started_at: Date | null;
  ends_at: Date | null;
  ended_at: Date | null;
  current_price: number | null;
  leader_id: string | null;
  bid_count: number;
  result: LotResult | null;
  cancel_reason: string | null;
  winner_id: string | null;
  final_price: number | null;
  pay_status: PayStatus | null;
  pay_code: string | null;
  claimed_at: Date | null;
  paid_at: Date | null;
  delivered_at: Date | null;
  created_at: Date;
  void_reason: string | null;
  voided_at: Date | null;
  void_user_ids: string[];
  leader_name: string | null;
  winner_name: string | null;
  winner_email: string | null;
  submitted_by: string | null;
  owner_payout: PaymentInfo | null;
  reject_reason: string | null;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  owner_paid_at: Date | null;
  submitter_name: string | null;
  submitter_email: string | null;
}

/** Trạng thái không bao giờ công khai: nháp và món người dùng gửi chưa được duyệt / bị từ chối. */
export const HIDDEN_STATUSES: readonly LotStatus[] = ["draft", "pending", "rejected"];

/** `select <LOT_SELECT> from auction_lots l <LOT_JOIN>` */
export const lotSelect = (sql: Sql) =>
  sql`l.*, lu.display_name as leader_name, wu.display_name as winner_name, wu.email as winner_email,
    su.display_name as submitter_name, su.email as submitter_email`;
export const lotJoin = (sql: Sql) =>
  sql`left join users lu on lu.id = l.leader_id left join users wu on wu.id = l.winner_id
    left join users su on su.id = l.submitted_by`;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Dữ liệu công khai của một món. Không bao giờ có giá sàn. Món chưa mở đấu giá (chưa có started_at: đã lên lịch, hoặc bị hủy
 * trước giờ mở) giấu cả giá khởi điểm và bước giá cho tới lúc bắt đầu.
 */
export function toPublic(r: LotRow, recentBids: BidView[] = []): LotPublic {
  const priced = r.started_at !== null;
  return {
    id: r.id, title: r.title, description: r.description, images: r.images,
    startPrice: priced ? r.start_price : null, step: priced ? r.step : null, durationSec: r.duration_sec,
    extendWindowSec: r.extend_window_sec, extendSec: r.extend_sec,
    status: r.status, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), endedAt: iso(r.ended_at),
    currentPrice: r.current_price, bidCount: r.bid_count,
    leader: r.leader_id ? { id: r.leader_id, name: r.leader_name ?? "?" } : null,
    reserveMet: r.reserve_price === null ? null : (r.current_price ?? -1) >= r.reserve_price,
    recentBids,
    result: r.result, cancelReason: r.cancel_reason,
    winner: r.winner_id ? { id: r.winner_id, name: r.winner_name ?? "?" } : null,
    finalPrice: r.final_price,
  };
}

export function toAdmin(r: LotRow, recentBids: BidView[] = []): AdminLot {
  return {
    ...toPublic(r, recentBids),
    startPrice: r.start_price, step: r.step,
    reservePrice: r.reserve_price, sort: r.sort, startedAt: iso(r.started_at),
    winnerEmail: r.winner_email, payStatus: r.pay_status, payCode: r.pay_code,
    claimedAt: iso(r.claimed_at), paidAt: iso(r.paid_at), deliveredAt: iso(r.delivered_at),
    createdAt: r.created_at.toISOString(),
    voidReason: r.void_reason, voidedAt: iso(r.voided_at), voidCount: r.void_user_ids?.length ?? 0,
    submittedBy: r.submitted_by ? { id: r.submitted_by, name: r.submitter_name ?? "?", email: r.submitter_email ?? "" } : null,
    ownerPayout: r.owner_payout, rejectReason: r.reject_reason, submittedAt: iso(r.submitted_at),
    ownerPaidAt: iso(r.owner_paid_at),
  };
}

/** Các lượt trả gần nhất của một món (mới nhất trước). */
export async function recentBids(sql: Sql, lotId: number, limit = RECENT_BIDS): Promise<BidView[]> {
  const rows = await sql<{ name: string; amount: number; created_at: Date }[]>`
    select u.display_name as name, b.amount, b.created_at from auction_bids b join users u on u.id = b.user_id
    where b.lot_id = ${lotId} order by b.id desc limit ${limit}`;
  return rows.map((b) => ({ name: b.name, amount: b.amount, at: b.created_at.toISOString() }));
}

export async function getLotRow(sql: Sql, id: number): Promise<LotRow | null> {
  const [r] = await sql<LotRow[]>`select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)} where l.id = ${id}`;
  return r ?? null;
}
