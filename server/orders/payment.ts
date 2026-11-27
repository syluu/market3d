import type { Sql } from "../db/index.ts";
import type { PaymentInfo } from "../../shared/orders.ts";
import { NotFoundError } from "../admin/errors.ts";

export async function getPayment(sql: Sql, stallId: number): Promise<PaymentInfo | null> {
  const [r] = await sql<{ pay_bank: string | null; pay_account: string | null; pay_name: string | null }[]>`
    select pay_bank, pay_account, pay_name from stalls where id = ${stallId} and deleted_at is null`;
  if (!r) throw new NotFoundError("Không có sạp");
  return r.pay_bank && r.pay_account && r.pay_name ? { bank: r.pay_bank, account: r.pay_account, name: r.pay_name } : null;
}

/** null = xoá (sạp ngừng nhận đơn). Đơn đã tạo giữ bản chép riêng nên không bị ảnh hưởng. */
export async function setPayment(sql: Sql, stallId: number, p: PaymentInfo | null): Promise<PaymentInfo | null> {
  const rows = await sql`
    update stalls set pay_bank = ${p?.bank ?? null}, pay_account = ${p?.account ?? null}, pay_name = ${p?.name ?? null}
    where id = ${stallId} and deleted_at is null returning id`;
  if (!rows.length) throw new NotFoundError("Không có sạp");
  return p;
}

/** Đặt "số còn bán được" của một sản phẩm thuộc sạp. */
export async function setStock(sql: Sql, stallId: number, productId: number, stock: number) {
  const [r] = await sql<{ id: number; stock: number }[]>`
    update products set stock = ${stock}
    where id = ${productId} and stall_id = ${stallId} and deleted_at is null returning id, stock`;
  if (!r) throw new NotFoundError("Không có sản phẩm");
  return { productId: r.id, stock: r.stock };
}

/** Tồn kho công khai: { productId: stock } của các sản phẩm còn bán. */
export async function stallStock(sql: Sql, stallId: number): Promise<Record<number, number>> {
  const rows = await sql<{ id: number; stock: number }[]>`
    select p.id, p.stock from products p join stalls s on s.id = p.stall_id
    where p.stall_id = ${stallId} and p.deleted_at is null and s.deleted_at is null`;
  return Object.fromEntries(rows.map((r) => [r.id, r.stock]));
}
