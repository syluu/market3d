import type { Sql } from "../db/index.ts";
import { SUBMIT_PENDING_MAX, submissionDefaults, type MySubmission, type SubmissionInput } from "../../shared/auction.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { lotJoin, lotSelect, type LotRow } from "./rows.ts";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Món như chính người đăng ký thấy: có trạng thái, lý do từ chối, tài khoản nhận tiền; không có giá sàn / người trả giá. */
function toMine(r: LotRow): MySubmission {
  return {
    id: r.id, title: r.title, description: r.description, images: r.images, startPrice: r.start_price,
    payout: r.owner_payout, status: r.status, rejectReason: r.reject_reason, startsAt: iso(r.starts_at),
    result: r.result, finalPrice: r.final_price, payStatus: r.pay_status, ownerPaidAt: iso(r.owner_paid_at),
    submittedAt: (r.submitted_at ?? r.created_at).toISOString(),
  };
}

async function getMine(sql: Sql, userId: string, id: number): Promise<MySubmission> {
  const [r] = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)} where l.id = ${id} and l.submitted_by = ${userId}`;
  if (!r) throw new NotFoundError("Không có món này");
  return toMine(r);
}

/** Mọi món người này đã gửi (mọi trạng thái), mới nhất trước. */
export async function listMine(sql: Sql, userId: string): Promise<MySubmission[]> {
  const rows = await sql<LotRow[]>`
    select ${lotSelect(sql)} from auction_lots l ${lotJoin(sql)} where l.submitted_by = ${userId}
    order by l.submitted_at desc, l.id desc`;
  return rows.map(toMine);
}

export async function createSubmission(sql: Sql, userId: string, input: SubmissionInput, nowMs = Date.now()): Promise<MySubmission> {
  const d = submissionDefaults(input.startPrice);
  const id = await sql.begin(async (tx) => {
    // Khóa theo người gửi để hai lần gửi đồng thời không cùng vượt giới hạn.
    await tx`select pg_advisory_xact_lock(hashtext(${"auction-submit:" + userId}))`;
    const [c] = await tx<{ n: number }[]>`
      select count(*)::int as n from auction_lots where submitted_by = ${userId} and status = 'pending'`;
    if (c.n >= SUBMIT_PENDING_MAX) throw new ConflictError(`Bạn đang có ${SUBMIT_PENDING_MAX} món chờ duyệt — đợi admin duyệt bớt`);
    const [r] = await tx<{ id: number }[]>`
      insert into auction_lots (title, description, images, start_price, step, reserve_price, duration_sec,
        extend_window_sec, extend_sec, sort, created_by, status, submitted_by, submitted_at, owner_payout)
      values (${input.title}, ${input.description}, ${input.images}, ${input.startPrice}, ${d.step}, ${d.reservePrice},
        ${d.durationSec}, ${d.extendWindowSec}, ${d.extendSec},
        (select coalesce(max(sort), 0) + 1 from auction_lots), ${userId}, 'pending', ${userId}, ${new Date(nowMs)},
        ${input.payout === null ? null : tx.json(input.payout as never)})
      returning id`;
    return r.id;
  });
  return getMine(sql, userId, id);
}

/** Sửa món khi còn chờ duyệt; đổi giá khởi điểm thì tính lại bước giá. */
export async function updateSubmission(
  sql: Sql, userId: string, id: number, patch: Partial<SubmissionInput>, nowMs = Date.now(),
): Promise<MySubmission> {
  await sql.begin(async (tx) => {
    const [cur] = await tx<{ status: string }[]>`
      select status from auction_lots where id = ${id} and submitted_by = ${userId} for update`;
    if (!cur) throw new NotFoundError("Không có món này");
    if (cur.status !== "pending") throw new ConflictError("Món đã được duyệt / từ chối, không sửa được nữa");
    const cols: Record<string, unknown> = { updated_at: new Date(nowMs) };
    if (patch.title !== undefined) cols.title = patch.title;
    if (patch.description !== undefined) cols.description = patch.description;
    if (patch.images !== undefined) cols.images = patch.images;
    if (patch.startPrice !== undefined) {
      cols.start_price = patch.startPrice;
      cols.step = submissionDefaults(patch.startPrice).step;
    }
    if (patch.payout !== undefined) cols.owner_payout = patch.payout === null ? null : tx.json(patch.payout as never);
    await tx`update auction_lots set ${tx(cols)} where id = ${id}`;
  });
  return getMine(sql, userId, id);
}

/** Rút món (đang chờ duyệt) hoặc xóa món bị từ chối. Món đã duyệt thì không xóa được. */
export async function deleteSubmission(sql: Sql, userId: string, id: number): Promise<void> {
  await sql.begin(async (tx) => {
    const [cur] = await tx<{ status: string }[]>`
      select status from auction_lots where id = ${id} and submitted_by = ${userId} for update`;
    if (!cur) throw new NotFoundError("Không có món này");
    if (cur.status !== "pending" && cur.status !== "rejected") throw new ConflictError("Món đã được duyệt, không rút được nữa");
    await tx`delete from auction_lots where id = ${id}`;
  });
}
