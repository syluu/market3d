import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import { MAX_SLOT, STALL_NAME_MAX } from "../../shared/admin.ts";
import {
  RENT_NOTE_MAX, RENT_REASON_MAX, type AdminRentRequest, type MyRentRequest, type RentInput, type RentSlotInfo, type RentStatus,
} from "../../shared/rent.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { insertStallTx, mapStallConflict } from "../admin/stalls.ts";
import { invalidateAllUsers } from "../userCache.ts";
import { ValidationError } from "../validate.ts";

/**
 * Đăng ký thuê sạp ở ô trống (bảng stall_requests, migration 010).
 *  - Người dùng gửi đăng ký → "pending". Nhiều người được đăng ký cùng ô khi ô chưa được duyệt; mỗi người một đăng ký chờ.
 *  - Duyệt: tạo sạp ở ô đó cho email người đăng ký (như admin tạo sạp), đăng ký chuyển "approved"; các đăng ký đang chờ
 *    khác của ô đó → "rejected" (lý do: ô đã cho người khác thuê).
 *  - Từ chối (kèm lý do tùy chọn) / người dùng tự hủy đăng ký đang chờ.
 */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const clean = (v: string) => v.normalize("NFC").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

/** Ô hợp lệ để đăng ký: số nguyên trong chợ đang dựng (rows hàng × 2 ô). */
export function parseRentSlot(v: unknown, rows: number): number {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > MAX_SLOT || (n as number) >= rows * 2) {
    throw new ValidationError("Ô không hợp lệ");
  }
  return n as number;
}

export function parseRentInput(body: unknown, rows: number): RentInput {
  if (!isObj(body)) throw new ValidationError("Dữ liệu không hợp lệ");
  const slot = parseRentSlot(body.slot, rows);
  if (typeof body.stallName !== "string") throw new ValidationError("Thiếu tên sạp");
  const stallName = clean(body.stallName).replace(/\s+/g, " ").trim();
  if (!stallName || [...stallName].length > STALL_NAME_MAX) throw new ValidationError(`Tên sạp cần 1–${STALL_NAME_MAX} ký tự`);
  const rawNote = body.note ?? "";
  if (typeof rawNote !== "string") throw new ValidationError("Ghi chú không hợp lệ");
  const note = clean(rawNote).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if ([...note].length > RENT_NOTE_MAX) throw new ValidationError(`Ghi chú tối đa ${RENT_NOTE_MAX} ký tự`);
  return { slot, stallName, note };
}

interface Row {
  id: number; slot: number; stall_name: string; note: string; status: RentStatus; reject_reason: string | null;
  created_at: Date; decided_at: Date | null;
}
const toMine = (r: Row): MyRentRequest => ({
  id: r.id, slot: r.slot, code: slotPosition(r.slot).code, stallName: r.stall_name, note: r.note,
  status: r.status, rejectReason: r.reject_reason, createdAt: r.created_at.toISOString(),
});

async function vacant(q: Sql, slot: number): Promise<boolean> {
  const [r] = await q<{ n: number }[]>`select count(*)::int as n from stalls where slot = ${slot} and deleted_at is null`;
  return r.n === 0;
}

/** Tình trạng một ô cho người đang xem (userId null = chưa đăng nhập). */
export async function rentSlotInfo(sql: Sql, slot: number, userId: string | null): Promise<RentSlotInfo> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from stall_requests where slot = ${slot} and status = 'pending'`;
  let mine: MyRentRequest | null = null;
  let pendingElsewhere: RentSlotInfo["pendingElsewhere"] = null;
  if (userId) {
    const [m] = await sql<Row[]>`
      select * from stall_requests where slot = ${slot} and user_id = ${userId} order by created_at desc limit 1`;
    mine = m ? toMine(m) : null;
    const [o] = await sql<{ slot: number }[]>`
      select slot from stall_requests where user_id = ${userId} and status = 'pending' and slot <> ${slot} limit 1`;
    pendingElsewhere = o ? { slot: o.slot, code: slotPosition(o.slot).code } : null;
  }
  return { slot, code: slotPosition(slot).code, vacant: await vacant(sql, slot), pending: n, mine, pendingElsewhere };
}

/** Gửi đăng ký. Người đã có sạp / ô đã có sạp / đang có đăng ký chờ khác → 409. */
export async function createRentRequest(
  sql: Sql, user: { id: string; email: string; stallId: number | null }, input: RentInput,
): Promise<MyRentRequest> {
  if (user.stallId !== null) throw new ConflictError("Bạn đã có sạp trong chợ");
  try {
    return await sql.begin(async (tx) => {
      // Khóa theo ô để hai người duyệt / đăng ký cùng lúc không lệch nhau.
      await tx`select pg_advisory_xact_lock(7301, ${input.slot})`;
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from stalls where slot = ${input.slot} and deleted_at is null`;
      if (n > 0) throw new ConflictError("Ô này vừa có người thuê");
      const [r] = await tx<Row[]>`
        insert into stall_requests (slot, user_id, email, stall_name, note)
        values (${input.slot}, ${user.id}, ${user.email}, ${input.stallName}, ${input.note})
        returning *`;
      return toMine(r);
    });
  } catch (e) {
    const err = e as { code?: string; constraint_name?: string };
    if (err.code === "23505" && err.constraint_name === "stall_requests_one_pending") {
      throw new ConflictError("Bạn đang có một đăng ký chờ duyệt. Hủy đăng ký đó trước khi đăng ký ô khác.");
    }
    throw e;
  }
}

/** Người dùng hủy đăng ký đang chờ của mình. */
export async function cancelRentRequest(sql: Sql, userId: string, id: number): Promise<void> {
  const r = await sql`update stall_requests set status = 'cancelled', decided_at = now()
    where id = ${id} and user_id = ${userId} and status = 'pending'`;
  if (r.count === 0) throw new NotFoundError("Không có đăng ký đang chờ");
}

/** Danh sách cho admin: đang chờ (cũ trước) rồi 50 đăng ký đã xử lý gần nhất. */
export async function listRentRequests(sql: Sql): Promise<AdminRentRequest[]> {
  const rows = await sql<(Row & { email: string; display_name: string; pending_for_slot: number; vacant: boolean; has_stall: boolean })[]>`
    with pend as (select slot, count(*)::int as n from stall_requests where status = 'pending' group by slot)
    select r.*, u.display_name,
      coalesce(p.n, 0) as pending_for_slot,
      not exists (select 1 from stalls s where s.slot = r.slot and s.deleted_at is null) as vacant,
      exists (select 1 from stalls s where (s.seller_id = r.user_id or lower(s.seller_email) = lower(r.email)) and s.deleted_at is null) as has_stall
    from (
      (select * from stall_requests where status = 'pending' order by created_at)
      union all
      (select * from stall_requests where status <> 'pending' order by coalesce(decided_at, created_at) desc limit 50)
    ) r
    join users u on u.id = r.user_id
    left join pend p on p.slot = r.slot
    order by (r.status = 'pending') desc,
      case when r.status = 'pending' then r.created_at end asc,
      coalesce(r.decided_at, r.created_at) desc`;
  return rows.map((r) => ({
    ...toMine(r), email: r.email, displayName: r.display_name, decidedAt: r.decided_at?.toISOString() ?? null,
    vacant: r.vacant, pendingForSlot: r.pending_for_slot, hasStall: r.has_stall,
  }));
}

export const TAKEN_REASON = "Ô đã được cho người khác thuê";

/** Duyệt: tạo sạp cho người đăng ký ở đúng ô; các đăng ký đang chờ khác của ô đó bị từ chối. Trả id sạp mới. */
export async function approveRentRequest(sql: Sql, id: number, actorId: string): Promise<number> {
  try {
    const stallId = await sql.begin(async (tx) => {
      const [pre] = await tx<{ slot: number }[]>`select slot from stall_requests where id = ${id}`;
      if (!pre) throw new NotFoundError("Không có đăng ký");
      await tx`select pg_advisory_xact_lock(7301, ${pre.slot})`;
      const [r] = await tx<(Row & { email: string })[]>`select * from stall_requests where id = ${id} for update`;
      if (r.status !== "pending") throw new ConflictError("Đăng ký này đã được xử lý");
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from stalls where slot = ${r.slot} and deleted_at is null`;
      if (n > 0) throw new ConflictError("Ô này đã có sạp");
      const stallId = await insertStallTx(tx, { slot: r.slot, name: r.stall_name, sellerEmail: r.email.toLowerCase() });
      await tx`update stall_requests set status = 'approved', decided_at = now(), decided_by = ${actorId}, stall_id = ${stallId}
        where id = ${id}`;
      await tx`update stall_requests set status = 'rejected', reject_reason = ${TAKEN_REASON}, decided_at = now(), decided_by = ${actorId}
        where slot = ${r.slot} and status = 'pending'`;
      return stallId;
    });
    invalidateAllUsers(); // người đăng ký thành người bán, có sạp
    return stallId;
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ConflictError) throw e;
    return mapStallConflict(e);
  }
}

export async function rejectRentRequest(sql: Sql, id: number, actorId: string, reason: unknown): Promise<void> {
  const text = typeof reason === "string" ? clean(reason).replace(/\s+/g, " ").trim() : "";
  if ([...text].length > RENT_REASON_MAX) throw new ValidationError(`Lý do tối đa ${RENT_REASON_MAX} ký tự`);
  const r = await sql`update stall_requests set status = 'rejected', reject_reason = ${text || null}, decided_at = now(), decided_by = ${actorId}
    where id = ${id} and status = 'pending'`;
  if (r.count === 0) throw new ConflictError("Đăng ký này đã được xử lý hoặc không còn");
}
