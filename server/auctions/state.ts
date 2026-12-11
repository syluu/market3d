import type { Sql } from "../db/index.ts";
import {
  CATALOG_PAST_MAX, CATALOG_UPCOMING_MAX, UPCOMING_MAX, type AuctionCatalog, type AuctionPublic, type LotPublic,
} from "../../shared/auction.ts";
import { getLotRow, HIDDEN_STATUSES, lotJoin, lotSelect, recentBids, toPublic, type LotRow } from "./rows.ts";

/**
 * Trạng thái đấu giá cho mọi người (GET /api/auctions và tin "auction" gửi vào room):
 * món đang đấu, các món sắp đấu, món vừa chốt / hủy gần nhất và lúc hết hiện kết quả.
 */
export async function loadAuctionPublic(sql: Sql, resultSec: number, nowMs: number): Promise<AuctionPublic> {
  const [live] = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)} where l.status = 'live'`;
  const upcoming = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)}
    where l.status = 'scheduled' order by l.starts_at, l.sort, l.id limit ${UPCOMING_MAX}`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from auction_lots where status = 'scheduled'`;
  const [last] = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)}
    where l.ended_at is not null order by l.ended_at desc, l.id desc limit 1`;
  const withBids = async (r: LotRow | undefined): Promise<LotPublic | null> =>
    r ? toPublic(r, await recentBids(sql, r.id)) : null;
  const until = last?.ended_at ? last.ended_at.getTime() + resultSec * 1000 : null;
  return {
    live: await withBids(live),
    upcoming: upcoming.map((r) => toPublic(r)),
    upcomingTotal: n,
    lastResult: await withBids(last),
    resultUntil: until !== null && until > nowMs ? new Date(until).toISOString() : null,
  };
}

/** Một món kèm 50 lượt trả gần nhất (popup của người chơi). Nháp không công khai → null. */
export async function loadLotPublic(sql: Sql, id: number): Promise<LotPublic | null> {
  const r = await getLotRow(sql, id);
  if (!r || HIDDEN_STATUSES.includes(r.status)) return null;
  return toPublic(r, await recentBids(sql, id, 50));
}

/**
 * Danh sách đầy đủ (GET /api/auctions/catalog): mọi món sắp đấu + các món đã đấu xong gần nhất. Món hủy trước khi mở
 * (không có ended_at) và nháp không hiện.
 */
export async function loadAuctionCatalog(sql: Sql): Promise<AuctionCatalog> {
  const upcoming = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)}
    where l.status = 'scheduled' order by l.starts_at, l.sort, l.id limit ${CATALOG_UPCOMING_MAX}`;
  const past = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)}
    where l.ended_at is not null order by l.ended_at desc, l.id desc limit ${CATALOG_PAST_MAX}`;
  return { upcoming: upcoming.map((r) => toPublic(r)), past: past.map((r) => toPublic(r)) };
}
