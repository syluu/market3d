import type { Sql } from "../db/index.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError, asObject, normEmail } from "../validate.ts";
import type { PaymentInfo } from "../../shared/orders.ts";
import { formatVnd } from "../../shared/money.ts";
import {
  BOARD_RECENT, DONOR_NAME_MAX, DONATION_CANCEL_EXPIRED, DONATION_CANCEL_SELF, DONATION_FILTERS, DONATION_MAX, DONATION_MIN, DONATION_OPEN_MAX,
  DONATION_PENDING_TTL_HOURS, REJECT_REASON_MAX, donationCode,
  type AdminDonation, type BoardVisibility, type DonationBoard, type DonationFilter, type DonationStatus, type DonationView,
} from "../../shared/donations.ts";

/** Ủng hộ quỹ: tạo mã → báo đã chuyển → admin / cộng tác viên xác nhận hoặc từ chối; bảng vinh danh công khai. */

interface Row {
  id: number; user_id: string | null; display_name: string; anonymous: boolean; amount: number; status: DonationStatus;
  created_at: Date; claimed_at: Date | null; decided_at: Date | null; reject_reason: string | null; email?: string | null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toView(r: Row, payment: PaymentInfo | null): DonationView {
  return {
    id: r.id, code: donationCode(r.id), amount: r.amount, anonymous: r.anonymous, name: r.display_name, status: r.status,
    createdAt: r.created_at.toISOString(), claimedAt: iso(r.claimed_at), decidedAt: iso(r.decided_at), rejectReason: r.reject_reason,
    payment,
  };
}

export interface DonationInput { amount: number; anonymous: boolean }

export function parseDonationInput(body: unknown): DonationInput {
  const b = asObject(body);
  const amount = b.amount;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < DONATION_MIN || amount > DONATION_MAX) {
    throw new ValidationError(`Số tiền ủng hộ từ ${formatVnd(DONATION_MIN)} đến ${formatVnd(DONATION_MAX)}`);
  }
  const anonymous = b.anonymous ?? false;
  if (typeof anonymous !== "boolean") throw new ValidationError("Ẩn danh phải là true/false");
  return { amount, anonymous };
}

export interface ManualDonationInput { name: string; email: string | null; amount: number; anonymous: boolean }

/** Ủng hộ nhập tay: tên (bắt buộc), email (có thể bỏ trống), số tiền, ẩn danh. */
export function parseManualDonation(body: unknown): ManualDonationInput {
  const b = asObject(body);
  const { amount, anonymous } = parseDonationInput(b);
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > DONOR_NAME_MAX) throw new ValidationError(`Tên người ủng hộ cần 1–${DONOR_NAME_MAX} ký tự`);
  const email = b.email == null || (typeof b.email === "string" && !b.email.trim()) ? null : normEmail(b.email);
  return { name, email, amount, anonymous };
}

export function parseRejectReason(body: unknown): string {
  const r = (body && typeof body === "object" ? (body as { reason?: unknown }).reason : undefined) ?? "";
  if (typeof r !== "string") throw new ValidationError("Lý do không hợp lệ");
  const t = r.replace(/\s+/g, " ").trim();
  if (t.length > REJECT_REASON_MAX) throw new ValidationError(`Lý do tối đa ${REJECT_REASON_MAX} ký tự`);
  return t;
}

/**
 * Mã chờ chuyển khoản quá DONATION_PENDING_TTL_HOURS → cancelled (nhả chỗ trong giới hạn DONATION_OPEN_MAX). Chạy lười mỗi
 * lần đọc / tạo (không cần bộ hẹn giờ); userId = chỉ của người đó. Trả về số lượt vừa hủy.
 */
export async function expirePendingDonations(sql: Sql, userId?: string): Promise<number> {
  const rows = await sql`
    update donations set status = 'cancelled', decided_at = now(), reject_reason = ${DONATION_CANCEL_EXPIRED}
    where status = 'pending' and created_at <= now() - make_interval(hours => ${DONATION_PENDING_TTL_HOURS})
      ${userId ? sql`and user_id = ${userId}` : sql``}
    returning id`;
  return rows.length;
}

/** Tạo lượt ủng hộ (chờ chuyển khoản). Tên lấy theo tên đang dùng trong chợ lúc này. */
export async function createDonation(
  sql: Sql, user: { id: string; displayName: string }, input: DonationInput, payment: PaymentInfo | null,
): Promise<DonationView> {
  if (!payment) throw new ConflictError("Ban tổ chức chưa khai tài khoản nhận ủng hộ");
  return sql.begin(async (tx) => {
    // Khóa theo người dùng để hai yêu cầu cùng lúc không vượt giới hạn.
    await tx`select pg_advisory_xact_lock(hashtext(${"donation:" + user.id}))`;
    await expirePendingDonations(tx as unknown as Sql, user.id);
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from donations where user_id = ${user.id} and status in ('pending', 'claimed')`;
    if (n >= DONATION_OPEN_MAX) {
      throw new ConflictError(`Bạn đang có ${n} lượt ủng hộ chờ xác nhận — chuyển khoản, hủy mã chưa dùng hoặc chờ ban tổ chức xác nhận trước khi tạo thêm`);
    }
    const [r] = await tx<Row[]>`
      insert into donations (user_id, display_name, anonymous, amount)
      values (${user.id}, ${user.displayName.slice(0, DONOR_NAME_MAX)}, ${input.anonymous}, ${input.amount}) returning *`;
    return toView(r, payment);
  });
}

/** Lượt ủng hộ của mình (mới trước). */
export async function listMine(sql: Sql, userId: string, payment: PaymentInfo | null): Promise<DonationView[]> {
  await expirePendingDonations(sql, userId);
  const rows = await sql<Row[]>`select * from donations where user_id = ${userId} order by id desc limit 20`;
  return rows.map((r) => toView(r, payment));
}

/** Người ủng hộ báo đã chuyển: pending → claimed (đúng một lần). changed = lần này thật sự đổi (để gửi thông báo). */
export async function claimDonation(
  sql: Sql, userId: string, id: number, payment: PaymentInfo | null,
): Promise<{ view: DonationView; changed: boolean }> {
  const [r] = await sql<Row[]>`
    update donations set status = 'claimed', claimed_at = now()
    where id = ${id} and user_id = ${userId} and status = 'pending' returning *`;
  if (r) return { view: toView(r, payment), changed: true };
  const [cur] = await sql<Row[]>`select * from donations where id = ${id} and user_id = ${userId}`;
  if (!cur) throw new NotFoundError("Không có lượt ủng hộ này");
  if (cur.status === "rejected") throw new ConflictError("Lượt ủng hộ này đã bị từ chối");
  if (cur.status === "cancelled") throw new ConflictError("Mã này đã hủy — tạo mã mới để ủng hộ");
  return { view: toView(cur, payment), changed: false };
}

/**
 * Người ủng hộ tự hủy mã chưa chuyển (pending → cancelled). Đã báo chuyển khoản / đã xử lý thì không hủy được; hủy lại mã đã
 * hủy thì giữ nguyên.
 */
export async function cancelDonation(sql: Sql, userId: string, id: number, payment: PaymentInfo | null): Promise<DonationView> {
  const [r] = await sql<Row[]>`
    update donations set status = 'cancelled', decided_at = now(), reject_reason = ${DONATION_CANCEL_SELF}
    where id = ${id} and user_id = ${userId} and status = 'pending' returning *`;
  if (r) return toView(r, payment);
  const [cur] = await sql<Row[]>`select * from donations where id = ${id} and user_id = ${userId}`;
  if (!cur) throw new NotFoundError("Không có lượt ủng hộ này");
  if (cur.status === "cancelled") return toView(cur, payment);
  throw new ConflictError(cur.status === "claimed"
    ? "Bạn đã báo chuyển khoản, không hủy được — ban tổ chức sẽ kiểm tra và xác nhận"
    : "Lượt ủng hộ này đã được xử lý, không hủy được");
}

export async function listAdmin(sql: Sql, filter: DonationFilter, q = ""): Promise<AdminDonation[]> {
  await expirePendingDonations(sql);
  const statuses = DONATION_FILTERS[filter];
  const like = `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  const rows = await sql<Row[]>`
    select d.*, coalesce(u.email, d.email) as email from donations d left join users u on u.id = d.user_id
    where ${statuses ? sql`d.status = any(${statuses as unknown as string[]})` : sql`true`}
      and (${q === ""} or ('UH' || d.id) ilike ${like} or d.display_name ilike ${like} or coalesce(u.email, d.email, '') ilike ${like})
    order by (d.status = 'claimed') desc, d.id desc limit 300`;
  return rows.map((r) => ({ ...toView(r, null), email: r.email ?? null }));
}

/**
 * Admin / cộng tác viên xác nhận (pending | claimed | cancelled → confirmed; người ủng hộ quên bấm "đã chuyển", hoặc chuyển
 * bằng mã đã hủy / quá hạn, vẫn xác nhận được) hoặc từ chối (pending | claimed | confirmed | cancelled → rejected; từ chối cả
 * lượt đã xác nhận nhầm). Trả về lượt sau khi đổi.
 */
export async function decideDonation(
  sql: Sql, id: number, action: "confirm" | "reject", actorId: string, reason = "",
): Promise<AdminDonation> {
  const from = action === "confirm" ? ["pending", "claimed", "cancelled"] : ["pending", "claimed", "confirmed", "cancelled"];
  const [r] = await sql<Row[]>`
    update donations set status = ${action === "confirm" ? "confirmed" : "rejected"}, decided_at = now(), decided_by = ${actorId},
      reject_reason = ${action === "reject" ? reason || null : null}
    where id = ${id} and status = any(${from}) returning *`;
  if (!r) {
    const [cur] = await sql<Row[]>`select * from donations where id = ${id}`;
    if (!cur) throw new NotFoundError("Không có lượt ủng hộ này");
    throw new ConflictError(action === "confirm" ? "Lượt này đã được xác nhận hoặc đã bị từ chối" : "Lượt này đã bị từ chối");
  }
  const [u] = r.user_id ? await sql<{ email: string }[]>`select email from users where id = ${r.user_id}` : [];
  return { ...toView(r, null), email: u?.email ?? r.email ?? null };
}

/** Admin xóa hẳn lượt ủng hộ (dọn dữ liệu thử), mọi trạng thái. Trả về lượt vừa xóa (để biết có cần cập nhật bảng vinh danh). */
export async function deleteDonation(sql: Sql, id: number): Promise<AdminDonation> {
  const [r] = await sql<Row[]>`delete from donations where id = ${id} returning *`;
  if (!r) throw new NotFoundError("Không có lượt ủng hộ này");
  return { ...toView(r, null), email: r.email ?? null };
}

/**
 * Admin / cộng tác viên thêm tay lượt ủng hộ (người chuyển qua QR mà không tạo mã / không bấm "đã chuyển"): vào thẳng trạng
 * thái đã xác nhận. Email trùng tài khoản trong chợ thì gắn vào tài khoản đó (người ấy thấy trong "Lượt ủng hộ của tôi").
 */
export async function createManualDonation(sql: Sql, input: ManualDonationInput, actorId: string): Promise<AdminDonation> {
  const [u] = input.email ? await sql<{ id: string }[]>`select id from users where lower(email) = ${input.email} limit 1` : [];
  const [r] = await sql<Row[]>`
    insert into donations (user_id, display_name, anonymous, amount, email, status, decided_at, decided_by)
    values (${u?.id ?? null}, ${input.name}, ${input.anonymous}, ${input.amount}, ${input.email}, 'confirmed', now(), ${actorId})
    returning *`;
  return { ...toView(r, null), email: input.email };
}

/**
 * Bảng vinh danh: tổng và các lượt đã xác nhận gần nhất (tên hoặc null nếu ẩn danh). Theo cài đặt hòm công đức: ẩn tổng →
 * total = null, goal = 0; ẩn số tiền từng lượt → amount = null. full = trang admin (luôn đủ số liệu).
 */
export async function loadBoard(sql: Sql, v: BoardVisibility, full = false): Promise<DonationBoard> {
  const [{ total, count }] = await sql<{ total: number; count: number }[]>`
    select coalesce(sum(amount), 0)::bigint::float8 as total, count(*)::int as count from donations where status = 'confirmed'`;
  const rows = await sql<{ display_name: string; anonymous: boolean; amount: number; decided_at: Date }[]>`
    select display_name, anonymous, amount, decided_at from donations where status = 'confirmed'
    order by decided_at desc, id desc limit ${BOARD_RECENT}`;
  const showTotal = full || v.showTotal, showAmounts = full || v.showAmounts;
  return {
    total: showTotal ? total : null, count, goal: showTotal ? v.goal : 0,
    recent: rows.map((r) => ({ name: r.anonymous ? null : r.display_name, amount: showAmounts ? r.amount : null, at: r.decided_at.toISOString() })),
  };
}
