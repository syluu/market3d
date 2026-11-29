import type { Sql } from "../db/index.ts";
import type { WonLot } from "../../shared/auction.ts";
import type { PaymentInfo } from "../../shared/orders.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { getLotRow, lotJoin, lotSelect, toPublic, type LotRow } from "./rows.ts";

const toWon = (r: LotRow, payment: PaymentInfo | null): WonLot =>
  ({ lot: toPublic(r), payStatus: r.pay_status!, payCode: r.pay_code!, payment });

/** Món người dùng đã thắng (mới nhất trước) — mục "Đấu giá đã thắng" trong giỏ và "Đơn của tôi". */
export async function listWon(sql: Sql, userId: string, payment: PaymentInfo | null): Promise<WonLot[]> {
  const rows = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)}
    where l.winner_id = ${userId} order by l.ended_at desc nulls last, l.id desc`;
  return rows.map((r) => toWon(r, payment));
}

/** Người thắng báo đã chuyển khoản: unpaid → claimed. Bấm lại (đã báo / admin đã xác nhận) thì giữ nguyên. */
export async function claimLot(sql: Sql, id: number, userId: string, payment: PaymentInfo | null, nowMs = Date.now()): Promise<WonLot> {
  const r = await getLotRow(sql, id);
  if (!r || r.winner_id !== userId) throw new NotFoundError("Bạn không thắng món này");
  if (!payment) throw new ConflictError("Admin chưa cài tài khoản nhận tiền đấu giá");
  await sql`
    update auction_lots set pay_status = 'claimed', claimed_at = ${new Date(nowMs)}, updated_at = ${new Date(nowMs)}
    where id = ${id} and winner_id = ${userId} and pay_status = 'unpaid'`;
  return toWon((await getLotRow(sql, id))!, payment);
}
