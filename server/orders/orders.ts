import { randomInt } from "node:crypto";
import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import {
  MAX_OPEN_ORDERS, MAX_ORDER_TOTAL, ORDER_STATUS_LABEL, ORDER_TTL_MIN, acceptsOrders, formatVnd,
  type OrderItemView, type OrderStatus, type OrderView,
} from "../../shared/orders.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { invalidateStockCache } from "./payment.ts";
import { ValidationError } from "../validate.ts";
import type { OrderInput } from "./validate.ts";

type Tx = postgres.TransactionSql<{}>;
type Q = Sql | Tx;

/** Ai đang thao tác: người mua (chỉ đơn của mình), người bán (chỉ đơn của sạp mình) hoặc admin. */
export type Scope = { buyerId: string } | { stallId: number } | { admin: true };
export type Action = "claim" | "cancel" | "confirm" | "reject" | "complete";

type Who = "buyer" | "seller" | "admin";
const RULES: Record<Action, { from: OrderStatus[]; to: OrderStatus; who: Who[]; restock: boolean }> = {
  claim: { from: ["pending"], to: "claimed", who: ["buyer"], restock: false },
  cancel: { from: ["pending"], to: "cancelled", who: ["buyer"], restock: true },
  confirm: { from: ["pending", "claimed"], to: "paid", who: ["seller", "admin"], restock: false },
  reject: { from: ["pending", "claimed", "paid"], to: "cancelled", who: ["seller", "admin"], restock: true },
  complete: { from: ["paid"], to: "completed", who: ["seller", "admin"], restock: false },
};
const STAMP: Partial<Record<OrderStatus, string>> = {
  claimed: "claimed_at", paid: "paid_at", completed: "completed_at", cancelled: "cancelled_at",
};

// ---- Mã đơn ----
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bỏ I, O, 0, 1 cho dễ đọc
export function newOrderCode(): string {
  let s = "M3D";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

// ---- Đọc đơn ----
export interface OrderRow {
  id: number; code: string; status: OrderStatus; total: number; note: string;
  pay_bank: string; pay_account: string; pay_name: string;
  created_at: Date; expires_at: Date; claimed_at: Date | null; paid_at: Date | null;
  completed_at: Date | null; cancelled_at: Date | null; cancel_reason: string | null;
  stall_id: number; stall_slot: number; stall_name: string;
  buyer_id: string; buyer_name: string; buyer_email: string;
  seller_name: string | null; seller_email: string | null;
  items: OrderItemView[];
}

/** `select … from orders o join stalls s join users u` — nối thêm `where …` phía sau. */
export const orderSelect = (q: Q) => q`
  select o.id, o.code, o.status, o.total, o.note, o.pay_bank, o.pay_account, o.pay_name,
    o.created_at, o.expires_at, o.claimed_at, o.paid_at, o.completed_at, o.cancelled_at, o.cancel_reason,
    s.id as stall_id, s.slot as stall_slot, s.name as stall_name,
    u.id as buyer_id, u.display_name as buyer_name, u.email as buyer_email,
    su.display_name as seller_name, coalesce(su.email, s.seller_email) as seller_email,
    (select coalesce(json_agg(json_build_object(
        'productId', i.product_id, 'name', i.name, 'price', i.price, 'qty', i.qty) order by i.product_id), '[]')
     from order_items i where i.order_id = o.id) as items
  from orders o join stalls s on s.id = o.stall_id join users u on u.id = o.buyer_id
    left join users su on su.id = s.seller_id`;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toView(r: OrderRow): OrderView {
  return {
    id: r.id, code: r.code, status: r.status,
    stall: { id: r.stall_id, code: slotPosition(r.stall_slot).code, name: r.stall_name },
    buyer: { id: r.buyer_id, name: r.buyer_name, email: r.buyer_email },
    seller: r.seller_email ? { name: r.seller_name ?? "", email: r.seller_email } : null,
    items: r.items, total: r.total, note: r.note,
    payment: { bank: r.pay_bank, account: r.pay_account, name: r.pay_name },
    createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString(),
    claimedAt: iso(r.claimed_at), paidAt: iso(r.paid_at), completedAt: iso(r.completed_at),
    cancelledAt: iso(r.cancelled_at), cancelReason: r.cancel_reason,
  };
}

function scopeCond(q: Q, s: Scope) {
  if ("buyerId" in s) return q`o.buyer_id = ${s.buyerId}`;
  if ("stallId" in s) return q`o.stall_id = ${s.stallId}`;
  return q`true`;
}

/** Đơn trong phạm vi của người gọi; không có (hoặc không thuộc quyền) → 404. */
export async function getOrder(q: Q, scope: Scope, id: number): Promise<OrderView> {
  const [r] = await q<OrderRow[]>`${orderSelect(q)} where o.id = ${id} and ${scopeCond(q, scope)}`;
  if (!r) throw new NotFoundError("Không có đơn");
  return toView(r);
}

export async function listBuyerOrders(sql: Sql, buyerId: string): Promise<OrderView[]> {
  const rows = await sql<OrderRow[]>`${orderSelect(sql)} where o.buyer_id = ${buyerId} order by o.id desc limit 50`;
  return rows.map(toView);
}

// ---- Kho ----
/** Cộng lại kho theo order_items của các đơn. Khóa sản phẩm theo thứ tự id (cùng thứ tự với lúc đặt) để tránh deadlock. */
async function restoreStock(tx: Tx, orderIds: number[]) {
  if (!orderIds.length) return;
  await tx`select id from products where id in (select product_id from order_items where order_id = any(${orderIds}))
    order by id for update`;
  await tx`update products p set stock = p.stock + s.qty
    from (select product_id, sum(qty)::int as qty from order_items where order_id = any(${orderIds}) group by product_id) s
    where p.id = s.product_id`;
}

// ---- Đặt hàng ----
async function insertOrder(tx: Tx, buyerId: string, input: OrderInput, code: string): Promise<number> {
  // Khóa dòng user: hai request song song của cùng người không vượt MAX_OPEN_ORDERS.
  await tx`select id from users where id = ${buyerId} for update`;
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from orders where buyer_id = ${buyerId} and status in ('pending', 'claimed')`;
  if (n >= MAX_OPEN_ORDERS) {
    throw new ConflictError(
      `Bạn đang có ${n} đơn chưa xong (chờ chuyển khoản hoặc chờ xác nhận). Chờ người bán xác nhận hoặc hủy bớt trước khi đặt thêm.`);
  }

  const [stall] = await tx<{ seller_id: string | null; pay_bank: string | null; pay_account: string | null; pay_name: string | null }[]>`
    select seller_id, pay_bank, pay_account, pay_name from stalls where id = ${input.stallId} and deleted_at is null
    for share`; // admin đổi người bán / gỡ sạp (khóa dòng sạp) chờ đơn này xong mới đếm đơn chưa xong, và ngược lại
  if (!stall) throw new NotFoundError("Không có sạp");
  if (stall.seller_id === buyerId) throw new ValidationError("Không thể mua hàng của sạp mình");
  if (!acceptsOrders({ sellerId: stall.seller_id, payBank: stall.pay_bank, payAccount: stall.pay_account, payName: stall.pay_name })) {
    throw new ConflictError("Sạp này chưa nhận thanh toán");
  }

  const ids = input.items.map((i) => i.productId).sort((a, b) => a - b);
  // Khóa theo thứ tự id → hai đơn cùng món không deadlock.
  const products = await tx<{ id: number; name: string; price: number; stock: number }[]>`
    select id, name, price, stock from products
    where id = any(${ids}) and stall_id = ${input.stallId} and deleted_at is null
    order by id for update`;
  const byId = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  for (const it of input.items) {
    const p = byId.get(it.productId);
    if (!p) throw new NotFoundError("Có món không còn bán ở sạp này");
    if (p.stock < it.qty) throw new ConflictError(p.stock === 0 ? `"${p.name}" đã hết hàng` : `"${p.name}" chỉ còn ${p.stock}`);
    total += p.price * it.qty;
  }
  if (total > MAX_ORDER_TOTAL) throw new ValidationError(`Tổng đơn tối đa ${formatVnd(MAX_ORDER_TOTAL)}`);

  const [{ id }] = await tx<{ id: number }[]>`
    insert into orders (code, buyer_id, stall_id, total, note, pay_bank, pay_account, pay_name, expires_at)
    values (${code}, ${buyerId}, ${input.stallId}, ${total}, ${input.note},
      ${stall.pay_bank}, ${stall.pay_account}, ${stall.pay_name}, now() + ${`${ORDER_TTL_MIN} minutes`}::interval)
    returning id`;
  for (const it of input.items) {
    const p = byId.get(it.productId)!;
    await tx`update products set stock = stock - ${it.qty} where id = ${p.id}`;
    await tx`insert into order_items (order_id, product_id, name, price, qty) values (${id}, ${p.id}, ${p.name}, ${p.price}, ${it.qty})`;
  }
  return id;
}

export async function createOrder(sql: Sql, buyerId: string, input: OrderInput): Promise<OrderView> {
  for (let attempt = 0; ; attempt++) {
    try {
      const id = await sql.begin((tx) => insertOrder(tx, buyerId, input, newOrderCode()));
      invalidateStockCache(input.stallId);
      return getOrder(sql, { buyerId }, id);
    } catch (e) {
      const err = e as { code?: string; constraint_name?: string };
      if (err.code === "23505" && err.constraint_name === "orders_code_key" && attempt < 3) continue;
      throw e;
    }
  }
}

// ---- Chuyển trạng thái ----
/** UPDATE không khớp dòng nào → giải thích vì sao (404 hoặc 409). */
async function explain(q: Q, scope: Scope, id: number): Promise<never> {
  const [o] = await q<{ status: OrderStatus; expired: boolean }[]>`
    select o.status, o.expires_at <= now() as expired from orders o where o.id = ${id} and ${scopeCond(q, scope)}`;
  if (!o) throw new NotFoundError("Không có đơn");
  if (o.status === "pending" && o.expired) throw new ConflictError("Đơn đã hết hạn giữ hàng");
  throw new ConflictError(`Đơn đang ở trạng thái "${ORDER_STATUS_LABEL[o.status]}"`);
}

export async function transition(
  sql: Sql, scope: Scope, id: number, action: Action, opts: { actorId: string; reason?: string },
): Promise<OrderView> {
  const rule = RULES[action];
  const who: Who = "buyerId" in scope ? "buyer" : "stallId" in scope ? "seller" : "admin";
  if (!rule.who.includes(who)) throw new Error(`transition: ${who} không được ${action}`);
  if (action === "reject" && !opts.reason) throw new Error("transition: reject cần lý do");
  const stamp = STAMP[rule.to]!;
  const ok = await sql.begin(async (tx) => {
    const rows = await tx`
      update orders o set status = ${rule.to}, ${tx(stamp)} = now(),
        confirmed_by = coalesce(${action === "confirm" ? opts.actorId : null}::uuid, confirmed_by),
        cancel_reason = coalesce(${opts.reason ?? null}::text, cancel_reason)
      where o.id = ${id} and ${scopeCond(tx, scope)} and o.status = any(${rule.from})
        ${action === "claim" ? tx`and o.expires_at > now()` : tx``}
      returning o.id`;
    if (!rows.length) return false;
    if (rule.restock) await restoreStock(tx, [id]);
    return true;
  });
  if (!ok) await explain(sql, scope, id);
  const view = await getOrder(sql, scope, id);
  invalidateStockCache(view.stall.id);
  return view;
}

// ---- Xóa (dọn dữ liệu thử) ----
/**
 * Admin xóa hẳn đơn (mọi trạng thái, kèm order_items). Đơn còn giữ hàng (chờ chuyển / đã báo chuyển / đã trả tiền) thì trả
 * kho trước khi xóa; đơn đã giao / đã hủy / hết hạn không đụng kho. Trả về mã đơn và sạp (cho nhật ký, xóa cache tồn kho).
 */
export async function deleteOrder(sql: Sql, id: number): Promise<{ code: string; stallId: number; status: OrderStatus }> {
  const r = await sql.begin(async (tx) => {
    const [o] = await tx<{ code: string; stall_id: number; status: OrderStatus }[]>`
      select code, stall_id, status from orders where id = ${id} for update`;
    if (!o) return null;
    if (o.status === "pending" || o.status === "claimed" || o.status === "paid") await restoreStock(tx, [id]);
    await tx`delete from orders where id = ${id}`;
    return { code: o.code, stallId: o.stall_id, status: o.status };
  });
  if (!r) throw new NotFoundError("Không có đơn này");
  invalidateStockCache(r.stallId);
  return r;
}

// ---- Hết hạn ----
/** pending quá expires_at → expired và trả kho. Trả về số đơn đã xử lý. */
export async function expireOrders(sql: Sql): Promise<number> {
  return sql.begin(async (tx) => {
    const rows = await tx<{ id: number }[]>`
      update orders set status = 'expired', cancelled_at = now()
      where id in (select id from orders where status = 'pending' and expires_at <= now() for update skip locked)
      returning id`;
    await restoreStock(tx, rows.map((r) => r.id));
    return rows.length;
  }).finally(() => invalidateStockCache());
}
