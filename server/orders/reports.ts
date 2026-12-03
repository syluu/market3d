import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import {
  addDays, ORDER_STATUS_LABEL,
  type AdminStats, type DayStat, type OrderView, type ProductStat, type SellerStats, type StatsRange, type StatsTotals,
} from "../../shared/orders.ts";
import { orderSelect, toView, type OrderRow } from "./orders.ts";
import type { OrderFilter } from "./validate.ts";

const TZ = "Asia/Ho_Chi_Minh";
/** 00:00 giờ VN của ngày `day` */
const dayStart = (day: string) => new Date(`${day}T00:00:00+07:00`);
const like = (s: string) => "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
/** Số đơn tối đa mỗi lần xem danh sách (trang sẽ báo "chỉ hiện N đơn" khi chạm mức này). */
export const ORDER_LIST_LIMIT = 200;
/** Đơn của sạp từ lúc người bán hiện tại nhận sạp (đổi người bán → người mới không thấy đơn / doanh thu của người cũ). */
const sinceSeller = (sql: Sql, stallId: number) =>
  sql`and o.created_at >= coalesce((select seller_since from stalls where id = ${stallId}), '-infinity'::timestamptz)`;

export async function listOrders(sql: Sql, f: OrderFilter): Promise<OrderView[]> {
  const rows = await sql<OrderRow[]>`${orderSelect(sql)} where true
    ${f.stallId ? sql`and o.stall_id = ${f.stallId}` : sql``}
    ${f.stallId && f.currentSeller ? sinceSeller(sql, f.stallId) : sql``}
    ${f.statuses ? sql`and o.status = any(${[...f.statuses]})` : sql``}
    ${f.range ? sql`and o.created_at >= ${dayStart(f.range.from)} and o.created_at < ${dayStart(addDays(f.range.to, 1))}` : sql``}
    ${f.q ? sql`and (o.code ilike ${like(f.q)} or u.email ilike ${like(f.q)} or u.display_name ilike ${like(f.q)})` : sql``}
    order by (o.status in ('pending', 'claimed')) desc, o.id desc
    limit ${f.limit ?? ORDER_LIST_LIMIT}`;
  return rows.map(toView);
}

/** Điều kiện "đơn đã trả tiền trong khoảng" (theo paid_at). Có stallId (trang người bán) → chỉ đơn từ lúc người bán hiện tại nhận sạp. */
function paidIn(sql: Sql, r: StatsRange, stallId?: number) {
  return sql`o.status in ('paid', 'completed') and o.paid_at >= ${dayStart(r.from)} and o.paid_at < ${dayStart(addDays(r.to, 1))}
    ${stallId ? sql`and o.stall_id = ${stallId} ${sinceSeller(sql, stallId)}` : sql``}`;
}

async function totals(sql: Sql, r: StatsRange, stallId?: number): Promise<StatsTotals> {
  const [t] = await sql<{ revenue: number; orders: number; items_sold: number }[]>`
    select coalesce(sum(o.total), 0)::float8 as revenue, count(*)::int as orders, coalesce(sum(it.qty), 0)::int as items_sold
    from orders o cross join lateral (select sum(qty) as qty from order_items i where i.order_id = o.id) it
    where ${paidIn(sql, r, stallId)}`;
  const [w] = await sql<{ n: number; amount: number }[]>`
    select count(*)::int as n, coalesce(sum(o.total), 0)::float8 as amount from orders o
    where o.status in ('pending', 'claimed') ${stallId ? sql`and o.stall_id = ${stallId} ${sinceSeller(sql, stallId)}` : sql``}`;
  return { revenue: t.revenue, orders: t.orders, itemsSold: t.items_sold, openOrders: w.n, openAmount: w.amount };
}

async function byDay(sql: Sql, r: StatsRange, stallId?: number): Promise<DayStat[]> {
  const rows = await sql<DayStat[]>`
    select to_char(o.paid_at at time zone ${TZ}, 'YYYY-MM-DD') as day,
      sum(o.total)::float8 as revenue, count(*)::int as orders
    from orders o where ${paidIn(sql, r, stallId)}
    group by 1 order by 1`;
  return [...rows];
}

export async function sellerStats(sql: Sql, stallId: number, range: StatsRange): Promise<SellerStats> {
  const sold = await sql<{ product_id: number; name: string; qty: number; revenue: number }[]>`
    select i.product_id, max(i.name) as name, sum(i.qty)::int as qty, sum(i.qty * i.price)::float8 as revenue
    from order_items i join orders o on o.id = i.order_id
    where ${paidIn(sql, range, stallId)}
    group by i.product_id`;
  const products = await sql<{ id: number; name: string; stock: number }[]>`
    select id, name, stock from products where stall_id = ${stallId} and deleted_at is null order by sort_order, id`;
  const soldBy = new Map(sold.map((s) => [s.product_id, s]));
  const byProduct: ProductStat[] = products.map((p) => ({
    productId: p.id, name: p.name, qty: soldBy.get(p.id)?.qty ?? 0, revenue: soldBy.get(p.id)?.revenue ?? 0, stock: p.stock,
  }));
  const live = new Set(products.map((p) => p.id));
  for (const s of sold) {
    if (!live.has(s.product_id)) byProduct.push({ productId: s.product_id, name: s.name, qty: s.qty, revenue: s.revenue, stock: null });
  }
  byProduct.sort((a, b) => b.revenue - a.revenue); // sort ổn định: món chưa bán giữ thứ tự của sạp
  return { range, totals: await totals(sql, range, stallId), byDay: await byDay(sql, range, stallId), byProduct };
}

export async function adminStats(sql: Sql, range: StatsRange): Promise<AdminStats> {
  const rows = await sql<{ id: number; slot: number; name: string; revenue: number; orders: number; items_sold: number; open_orders: number }[]>`
    with paid as (
      select o.stall_id, sum(o.total) as revenue, count(*) as orders, coalesce(sum(it.qty), 0) as items_sold
      from orders o cross join lateral (select sum(qty) as qty from order_items i where i.order_id = o.id) it
      where ${paidIn(sql, range)}
      group by o.stall_id
    ), waiting as (
      select stall_id, count(*) as n from orders where status in ('pending', 'claimed') group by stall_id
    )
    select s.id, s.slot, s.name,
      coalesce(p.revenue, 0)::float8 as revenue, coalesce(p.orders, 0)::int as orders,
      coalesce(p.items_sold, 0)::int as items_sold, coalesce(w.n, 0)::int as open_orders
    from stalls s left join paid p on p.stall_id = s.id left join waiting w on w.stall_id = s.id
    where s.deleted_at is null or p.stall_id is not null or w.stall_id is not null
    order by revenue desc, s.slot`;
  return {
    range,
    totals: await totals(sql, range),
    byDay: await byDay(sql, range),
    byStall: rows.map((r) => ({
      stallId: r.id, code: slotPosition(r.slot).code, name: r.name,
      revenue: r.revenue, orders: r.orders, itemsSold: r.items_sold, openOrders: r.open_orders,
    })),
  };
}

// ---- CSV ----
function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // chống chèn công thức khi mở bằng Excel/Sheets
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const vnTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: TZ }) : "");

/** CSV UTF-8 có BOM (để Excel đọc đúng tiếng Việt), xuống dòng CRLF. */
export function ordersCsv(orders: OrderView[]): string {
  const head = ["Mã đơn", "Sạp", "Tên sạp", "Người mua", "Email", "Món", "Tổng (VND)", "Trạng thái",
    "Đặt lúc", "Thanh toán lúc", "Ghi chú", "Lý do huỷ"];
  const lines = orders.map((o) => [
    o.code, o.stall.code, o.stall.name, o.buyer.name, o.buyer.email,
    o.items.map((i) => `${i.name} x${i.qty}`).join("; "), o.total, ORDER_STATUS_LABEL[o.status],
    vnTime(o.createdAt), vnTime(o.paidAt), o.note, o.cancelReason ?? "",
  ].map(csvCell).join(","));
  return "\uFEFF" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}
