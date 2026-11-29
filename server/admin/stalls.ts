import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { AdminStall } from "../../shared/admin.ts";
import type { StallInput } from "../validate.ts";
import { MAX_SLOT } from "../../shared/admin.ts";
import { ConflictError, NotFoundError } from "./errors.ts";

type Tx = postgres.TransactionSql<{}>;


/** Banner bị xóa khỏi sạp (đổi người bán / gỡ sạp): route xóa file trong Storage sau khi DB đã ghi. */
export interface ClearedBanner {
  /** Banner đã duyệt (bucket public-images) */
  approved: string | null;
  /** Bản chờ duyệt (bucket pending) */
  pending: string | null;
}

/**
 * Banner thuộc về người bán, không thuộc về ô: đổi người bán hoặc gỡ sạp thì xóa mọi trạng thái banner
 * (gọi trong transaction đã khóa dòng sạp).
 */
async function clearBanner(tx: Tx, stallId: number): Promise<ClearedBanner> {
  const [b] = await tx<{ banner_path: string | null; banner_pending_path: string | null }[]>`
    select banner_path, banner_pending_path from stalls where id = ${stallId}`;
  await tx`update stalls set banner_path = null, banner_pending_path = null, banner_pending_at = null,
    banner_status = 'none', banner_reject_reason = null where id = ${stallId}`;
  return { approved: b.banner_path, pending: b.banner_pending_path };
}
interface Row {
  id: number; slot: number; name: string; awning_color: number;
  seller_email: string | null; seller_name: string | null;
}

const toAdminStall = (r: Row): AdminStall => ({
  id: r.id, slot: r.slot, code: slotPosition(r.slot).code, name: r.name, awningColor: r.awning_color,
  sellerEmail: r.seller_email, sellerName: r.seller_name,
});

/** Lỗi unique của Postgres → ConflictError có thông báo dễ hiểu. */
function mapUnique(e: unknown): never {
  const err = e as { code?: string; constraint_name?: string };
  if (err.code === "23505") {
    if (err.constraint_name === "stalls_slot_active") throw new ConflictError("Ô này đã có sạp");
    if (err.constraint_name === "stalls_seller_email_active" || err.constraint_name === "stalls_one_per_seller") {
      throw new ConflictError("Email này đang là người bán của sạp khác");
    }
  }
  throw e;
}

async function getStall(q: Sql | Tx, id: number): Promise<AdminStall | null> {
  const [r] = await q<Row[]>`
    select s.id, s.slot, s.name, s.awning_color, s.seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.id = ${id} and s.deleted_at is null`;
  return r ? toAdminStall(r) : null;
}

export async function listStalls(sql: Sql): Promise<AdminStall[]> {
  const rows = await sql<Row[]>`
    select s.id, s.slot, s.name, s.awning_color, s.seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null order by s.slot`;
  return rows.map(toAdminStall);
}

/** Người bán cũ không còn sạp → về 'user' (admin giữ nguyên). */
async function demote(tx: Tx, userId: string) {
  await tx`update users set role = 'user' where id = ${userId} and role = 'seller'
    and not exists (select 1 from stalls where seller_id = ${userId} and deleted_at is null)`;
}

/** Khóa các dòng users liên quan (theo thứ tự id, tránh deadlock) trước khi đổi người bán. */
async function lockUsers(tx: Tx, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (list.length) await tx`select id from users where id = any(${list}) order by id for update`;
}

/** Gán (hoặc bỏ gán khi email = null) người bán cho sạp, trong transaction. */
async function setSeller(tx: Tx, stallId: number, email: string | null) {
  const [cur] = await tx<{ seller_id: string | null }[]>`select seller_id from stalls where id = ${stallId}`;
  const [found] = email ? await tx<{ id: string }[]>`select id from users where email = ${email}` : [];
  await lockUsers(tx, [cur.seller_id, found?.id]);
  // Đọc lại role sau khi khóa (role có thể đã đổi).
  const [user] = found ? await tx<{ id: string; role: string }[]>`select id, role from users where id = ${found.id}` : [];
  const newId = user?.id ?? null;
  await tx`update stalls set seller_email = ${email}, seller_id = ${newId} where id = ${stallId}`;
  if (user && user.role === "user") await tx`update users set role = 'seller' where id = ${user.id}`;
  if (cur.seller_id && cur.seller_id !== newId) await demote(tx, cur.seller_id);
}

/**
 * Tạo sạp trong transaction có sẵn (admin tạo sạp, duyệt đăng ký thuê sạp). Không có slot → ô trống nhỏ nhất.
 * Lỗi unique (ô đã có sạp, email đã là người bán) để nguyên cho người gọi (mapStallConflict).
 */
export async function insertStallTx(tx: Tx, input: StallInput & { name: string }): Promise<number> {
  let slot = input.slot;
  if (slot === undefined) {
    const used = new Set((await tx<{ slot: number }[]>`select slot from stalls where deleted_at is null`).map((r) => r.slot));
    slot = 0;
    while (used.has(slot)) slot++;
    if (slot > MAX_SLOT) throw new ConflictError("Chợ đã hết ô trống (tối đa 128 ô)");
  }
  const [{ id }] = await tx<{ id: number }[]>`
    insert into stalls (slot, name, awning_color) values (${slot}, ${input.name}, ${input.awningColor ?? 0})
    returning id`;
  if (input.sellerEmail) await setSeller(tx, id, input.sellerEmail);
  return id;
}

/** Lỗi unique khi tạo / sửa sạp → ConflictError dễ hiểu (lỗi khác ném lại nguyên). */
export const mapStallConflict = mapUnique;

export async function createStall(sql: Sql, input: StallInput & { name: string }): Promise<AdminStall> {
  try {
    const id = await sql.begin((tx) => insertStallTx(tx, input));
    return (await getStall(sql, id))!;
  } catch (e) { return mapUnique(e); }
}

/**
 * Sửa sạp. Đổi sang người bán khác (kể cả bỏ gán) thì xóa banner của sạp: `onBannerCleared` được gọi
 * sau khi transaction xong với các đường dẫn cần xóa file. Gán lại đúng người bán hiện tại thì giữ banner.
 */
export async function updateStall(
  sql: Sql, id: number, input: StallInput,
  opts: { onBannerCleared?: (b: ClearedBanner) => void } = {},
): Promise<AdminStall> {
  try {
    const cleared = await sql.begin(async (tx) => {
      const [row] = await tx<{ seller_email: string | null }[]>`
        select seller_email from stalls where id = ${id} and deleted_at is null for update`;
      if (!row) throw new NotFoundError("Không có sạp");
      const fields: Record<string, unknown> = {};
      if (input.name !== undefined) fields.name = input.name;
      if (input.slot !== undefined) fields.slot = input.slot;
      if (input.awningColor !== undefined) fields.awning_color = input.awningColor;
      if (Object.keys(fields).length) {
        await tx`update stalls set ${tx(fields, ...Object.keys(fields))} where id = ${id}`;
      }
      let cleared: ClearedBanner | null = null;
      if (input.sellerEmail !== undefined) {
        if (input.sellerEmail !== row.seller_email) cleared = await clearBanner(tx, id);
        await setSeller(tx, id, input.sellerEmail);
      }
      await tx`update stalls set version = version + 1 where id = ${id}`;
      return cleared;
    });
    if (cleared) opts.onBannerCleared?.(cleared);
    return (await getStall(sql, id))!;
  } catch (e) {
    if (e instanceof NotFoundError) throw e;
    return mapUnique(e);
  }
}

/** Gỡ sạp (xóa mềm): ô trở lại "Cho thuê", người bán về 'user', banner bị xóa (trả đường dẫn để xóa file). */
export async function deleteStall(sql: Sql, id: number): Promise<ClearedBanner> {
  return sql.begin(async (tx) => {
    const [row] = await tx<{ seller_id: string | null }[]>`
      select seller_id from stalls where id = ${id} and deleted_at is null for update`;
    if (!row) throw new NotFoundError("Không có sạp");
    await lockUsers(tx, [row.seller_id]);
    const cleared = await clearBanner(tx, id);
    await tx`update stalls set deleted_at = now(), version = version + 1 where id = ${id}`;
    if (row.seller_id) await demote(tx, row.seller_id);
    return cleared;
  });
}
