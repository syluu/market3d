import type { Sql } from "../db/index.ts";
import {
  CANCEL_REASON_MAX, PAY_STATUSES, reserveProblem, type AdminBidView, type AdminLot, type LotInput, type PayStatus,
} from "../../shared/auction.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { getLotRow, lotJoin, lotSelect, toAdmin, type LotRow } from "./rows.ts";

const EDITABLE = ["draft", "scheduled"];

async function mustGet(sql: Sql, id: number): Promise<LotRow> {
  const r = await getLotRow(sql, id);
  if (!r) throw new NotFoundError("Không có món đấu giá này");
  return r;
}

async function adminView(sql: Sql, id: number): Promise<AdminLot> {
  return toAdmin(await mustGet(sql, id));
}

/** Mọi món (kể cả nháp, đã kết thúc), theo thứ tự admin xếp. */
export async function listAdminLots(sql: Sql): Promise<AdminLot[]> {
  const rows = await sql<LotRow[]>`select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)} order by l.sort, l.id`;
  return rows.map((r) => toAdmin(r));
}

export async function createLot(sql: Sql, input: LotInput, actor: string): Promise<AdminLot> {
  const p = reserveProblem(input.startPrice, input.reservePrice);
  if (p) throw new ValidationError(p);
  const [r] = await sql<{ id: number }[]>`
    insert into auction_lots (title, description, images, start_price, step, reserve_price, duration_sec,
      extend_window_sec, extend_sec, sort, created_by)
    values (${input.title}, ${input.description}, ${input.images}, ${input.startPrice}, ${input.step}, ${input.reservePrice},
      ${input.durationSec}, ${input.extendWindowSec}, ${input.extendSec},
      (select coalesce(max(sort), 0) + 1 from auction_lots), ${actor})
    returning id`;
  return adminView(sql, r.id);
}

/** Sửa món chưa bắt đầu (nháp / đã lên lịch). */
export async function updateLot(sql: Sql, id: number, patch: Partial<LotInput>, nowMs = Date.now()): Promise<AdminLot> {
  await sql.begin(async (tx) => {
    const [cur] = await tx<{ status: string; start_price: number; reserve_price: number | null }[]>`
      select status, start_price, reserve_price from auction_lots where id = ${id} for update`;
    if (!cur) throw new NotFoundError("Không có món đấu giá này");
    if (!EDITABLE.includes(cur.status)) throw new ConflictError("Chỉ sửa được món chưa bắt đầu đấu giá");
    const start = patch.startPrice ?? cur.start_price;
    const reserve = patch.reservePrice !== undefined ? patch.reservePrice : cur.reserve_price;
    const p = reserveProblem(start, reserve);
    if (p) throw new ValidationError(p);
    const cols: Record<string, unknown> = { updated_at: new Date(nowMs) };
    if (patch.title !== undefined) cols.title = patch.title;
    if (patch.description !== undefined) cols.description = patch.description;
    if (patch.images !== undefined) cols.images = patch.images;
    if (patch.startPrice !== undefined) cols.start_price = patch.startPrice;
    if (patch.step !== undefined) cols.step = patch.step;
    if (patch.reservePrice !== undefined) cols.reserve_price = patch.reservePrice;
    if (patch.durationSec !== undefined) cols.duration_sec = patch.durationSec;
    if (patch.extendWindowSec !== undefined) cols.extend_window_sec = patch.extendWindowSec;
    if (patch.extendSec !== undefined) cols.extend_sec = patch.extendSec;
    await tx`update auction_lots set ${tx(cols)} where id = ${id}`;
  });
  return adminView(sql, id);
}

/** Xóa: món nháp, hoặc món đã kết thúc / hủy mà không có người thắng. Món có người thắng giữ lại (theo dõi thanh toán). */
export async function deleteLot(sql: Sql, id: number): Promise<void> {
  const r = await mustGet(sql, id);
  const ok = r.status === "draft" || ((r.status === "ended" || r.status === "cancelled") && !r.winner_id);
  if (!ok) throw new ConflictError(r.winner_id ? "Món đã có người thắng, không xóa được" : "Chỉ xóa được món nháp hoặc món đã kết thúc");
  await sql`delete from auction_lots where id = ${id}`;
}

/** Lên lịch / đổi giờ / Bắt đầu ngay (startsAt ≤ bây giờ). Món nháp hoặc đã lên lịch. */
export async function scheduleLot(sql: Sql, id: number, startsAt: Date, nowMs = Date.now()): Promise<AdminLot> {
  const t = startsAt.getTime();
  if (!Number.isFinite(t)) throw new ValidationError("Giờ bắt đầu không hợp lệ");
  if (t > nowMs + 366 * 86_400_000) throw new ValidationError("Giờ bắt đầu quá xa");
  const at = new Date(Math.max(t, nowMs));
  const rows = await sql`
    update auction_lots set status = 'scheduled', starts_at = ${at}, updated_at = ${new Date(nowMs)}
    where id = ${id} and status in ('draft','scheduled') returning id`;
  if (!rows.length) { await mustGet(sql, id); throw new ConflictError("Chỉ lên lịch được món nháp hoặc món chưa bắt đầu"); }
  return adminView(sql, id);
}

export async function unscheduleLot(sql: Sql, id: number, nowMs = Date.now()): Promise<AdminLot> {
  const rows = await sql`
    update auction_lots set status = 'draft', updated_at = ${new Date(nowMs)}
    where id = ${id} and status = 'scheduled' returning id`;
  if (!rows.length) { await mustGet(sql, id); throw new ConflictError("Chỉ đưa về nháp được món chưa bắt đầu"); }
  return adminView(sql, id);
}

export function parseCancelReason(body: unknown): string {
  const raw = body && typeof body === "object" ? (body as { reason?: unknown }).reason : undefined;
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new ValidationError("Lý do phải là chuỗi");
  const r = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...r].length > CANCEL_REASON_MAX) throw new ValidationError(`Lý do tối đa ${CANCEL_REASON_MAX} ký tự`);
  return r;
}

/** Hủy món đang đấu (giữ lượt trả để tra cứu, không có người thắng) hoặc món đã lên lịch. */
export async function cancelLot(sql: Sql, id: number, reason: string, nowMs = Date.now()): Promise<{ lot: AdminLot; wasLive: boolean }> {
  const now = new Date(nowMs);
  const wasLive = await sql.begin(async (tx) => {
    const [cur] = await tx<{ status: string }[]>`select status from auction_lots where id = ${id} for update`;
    if (!cur) throw new NotFoundError("Không có món đấu giá này");
    if (cur.status !== "live" && cur.status !== "scheduled") throw new ConflictError("Chỉ hủy được món đang đấu hoặc đã lên lịch");
    const live = cur.status === "live";
    await tx`
      update auction_lots set status = 'cancelled', cancel_reason = ${reason || null}, updated_at = ${now},
        ended_at = ${live ? now : null}
      where id = ${id}`;
    return live;
  });
  return { lot: await adminView(sql, id), wasLive };
}

/** Đấu lại: bản sao ở nháp của món đã kết thúc không bán được / đã hủy (giữ món cũ để tra cứu). */
export async function relistLot(sql: Sql, id: number, actor: string): Promise<AdminLot> {
  const r = await mustGet(sql, id);
  if (!(r.status === "cancelled" || (r.status === "ended" && r.result !== "sold"))) {
    throw new ConflictError("Chỉ đấu lại được món đã hủy hoặc không bán được");
  }
  const [n] = await sql<{ id: number }[]>`
    insert into auction_lots (title, description, images, start_price, step, reserve_price, duration_sec,
      extend_window_sec, extend_sec, sort, created_by)
    select title, description, images, start_price, step, reserve_price, duration_sec, extend_window_sec, extend_sec,
      (select coalesce(max(sort), 0) + 1 from auction_lots), ${actor}
    from auction_lots where id = ${id} returning id`;
  return adminView(sql, n.id);
}

/** Xếp thứ tự: ids theo thứ tự mới (sort = vị trí). Món không có trong danh sách giữ nguyên sort. */
export async function reorderLots(sql: Sql, ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((x) => Number.isInteger(x) && x > 0)) {
    throw new ValidationError("Danh sách món không hợp lệ");
  }
  if (new Set(ids).size !== ids.length) throw new ValidationError("Danh sách món bị trùng");
  await sql.begin(async (tx) => {
    const found = await tx<{ id: number }[]>`select id from auction_lots where id = any(${ids as number[]}) for update`;
    if (found.length !== ids.length) throw new NotFoundError("Có món không tồn tại");
    for (let i = 0; i < ids.length; i++) await tx`update auction_lots set sort = ${i + 1} where id = ${ids[i] as number}`;
  });
}

export function parsePayStatus(body: unknown): PayStatus {
  const s = body && typeof body === "object" ? (body as { status?: unknown }).status : undefined;
  if (typeof s !== "string" || !(PAY_STATUSES as readonly string[]).includes(s)) throw new ValidationError("Trạng thái thanh toán không hợp lệ");
  return s as PayStatus;
}

/**
 * Admin đổi trạng thái thanh toán (đi tới hoặc lùi lại để sửa nhầm). Mốc thời gian của các bước đã qua được giữ / điền,
 * của các bước phía sau bị xóa.
 */
export async function setPayStatus(sql: Sql, id: number, status: PayStatus, actor: string, nowMs = Date.now()): Promise<AdminLot> {
  const now = new Date(nowMs);
  const lvl = PAY_STATUSES.indexOf(status);
  const rows = await sql`
    update auction_lots set pay_status = ${status}, pay_updated_by = ${actor}, updated_at = ${now},
      claimed_at   = case when ${lvl} >= 1 then coalesce(claimed_at, ${now}::timestamptz) else null end,
      paid_at      = case when ${lvl} >= 2 then coalesce(paid_at, ${now}::timestamptz) else null end,
      delivered_at = case when ${lvl} >= 3 then coalesce(delivered_at, ${now}::timestamptz) else null end
    where id = ${id} and winner_id is not null returning id`;
  if (!rows.length) { await mustGet(sql, id); throw new ConflictError("Món này không có người thắng"); }
  return adminView(sql, id);
}

/** Toàn bộ lượt trả của một món (mới nhất trước), kèm email. */
export async function listLotBids(sql: Sql, id: number): Promise<AdminBidView[]> {
  await mustGet(sql, id);
  const rows = await sql<{ id: string; user_id: string; name: string; email: string; amount: number; created_at: Date }[]>`
    select b.id, b.user_id, u.display_name as name, u.email, b.amount, b.created_at
    from auction_bids b join users u on u.id = b.user_id where b.lot_id = ${id} order by b.id desc`;
  return rows.map((b) => ({ id: Number(b.id), userId: b.user_id, name: b.name, email: b.email, amount: b.amount, at: b.created_at.toISOString() }));
}
