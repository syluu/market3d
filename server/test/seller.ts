import type { Sql } from "../db/index.ts";
import { clearUserCache } from "../userCache.ts";

export const SELLER = "00000000-0000-0000-0000-0000000005e1";
export const SELLER2 = "00000000-0000-0000-0000-0000000005e2";
export const USER = "00000000-0000-0000-0000-0000000005e3";

/** Xóa sạch rồi tạo: SELLER có sạp ô 0 (A01), SELLER2 có sạp ô 1 (B01), USER không có sạp. */
export async function seedSellers(sql: Sql): Promise<{ stall: number; stall2: number }> {
  await sql`delete from products`;
  await sql`delete from stalls`;
  await sql`delete from users`;
  clearUserCache(); // user được tạo lại bằng SQL trực tiếp → bộ đệm đăng nhập phải quên bản cũ
  await sql`insert into users (id, email, display_name, role) values
    (${SELLER}, 'ban@x.vn', 'Chị Bán', 'seller'),
    (${SELLER2}, 'ban2@x.vn', 'Anh Bán', 'seller'),
    (${USER}, 'khach@x.vn', 'Khách', 'user')`;
  const [a] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (0, 'SẠP MỘT', ${SELLER}, 'ban@x.vn') returning id`;
  const [b] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (1, 'SẠP HAI', ${SELLER2}, 'ban2@x.vn') returning id`;
  return { stall: a.id, stall2: b.id };
}
