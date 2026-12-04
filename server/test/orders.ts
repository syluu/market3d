import type { Sql } from "../db/index.ts";
import { clearUserCache } from "../userCache.ts";

export const SELLER = "00000000-0000-0000-0000-000000000051";
export const SELLER2 = "00000000-0000-0000-0000-000000000052";
export const BUYER = "00000000-0000-0000-0000-0000000000b1";
export const BUYER2 = "00000000-0000-0000-0000-0000000000b2";
export const ADMIN = "00000000-0000-0000-0000-0000000000a1";

export interface Market { stall1: number; stall2: number; tea: number; bread: number; coffee: number }

/**
 * Xóa sạch và tạo lại:
 * - sạp 1 (A01) của SELLER, có tài khoản nhận tiền: Trà sữa 30.000đ (kho 5), Bánh mì 20.000đ (kho 1)
 * - sạp 2 (B01) của SELLER2, CHƯA có tài khoản: Cà phê 25.000đ (kho 10)
 */
export async function seedMarket(sql: Sql): Promise<Market> {
  await sql`delete from order_items`;
  await sql`delete from orders`;
  await sql`delete from products`;
  await sql`delete from stalls`;
  await sql`delete from users`;
  clearUserCache(); // user được tạo lại bằng SQL trực tiếp → bộ đệm đăng nhập phải quên bản cũ
  await sql`insert into users (id, email, display_name, role) values
    (${SELLER}, 'ban@x.vn', 'Người Bán', 'seller'), (${SELLER2}, 'ban2@x.vn', 'Người Bán Hai', 'seller'),
    (${BUYER}, 'mua@x.vn', 'Người Mua', 'user'), (${BUYER2}, 'mua2@x.vn', 'Người Mua Hai', 'user'),
    (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
  const [s1] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email, pay_bank, pay_account, pay_name)
    values (0, 'SẠP MỘT', ${SELLER}, 'ban@x.vn', '970436', '0011001234567', 'NGUYEN VAN BAN') returning id`;
  const [s2] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (1, 'SẠP HAI', ${SELLER2}, 'ban2@x.vn') returning id`;
  const [tea] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock, sort_order) values (${s1.id}, 'Trà sữa', 30000, 'drink', 5, 0) returning id`;
  const [bread] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock, sort_order) values (${s1.id}, 'Bánh mì', 20000, 'food', 1, 1) returning id`;
  const [coffee] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock) values (${s2.id}, 'Cà phê', 25000, 'drink', 10) returning id`;
  return { stall1: s1.id, stall2: s2.id, tea: tea.id, bread: bread.id, coffee: coffee.id };
}
