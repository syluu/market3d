import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./index.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });

describe("migrate", () => {
  it("tạo đủ bảng và không chạy lại lần hai", async () => {
    const tables = await db.sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = current_schema() order by table_name`;
    expect(tables.map((t) => t.table_name)).toEqual(["order_items", "orders", "products", "schema_migrations", "stalls", "users"]);
    expect(await migrate(db.sql)).toEqual([]);
  });

  it("một ô chỉ có một sạp đang hoạt động, nhưng tạo lại được sau khi gỡ", async () => {
    await db.sql`insert into stalls (slot, name) values (5, 'A')`;
    await expect(db.sql`insert into stalls (slot, name) values (5, 'B')`).rejects.toThrow(/stalls_slot_active/);
    await db.sql`update stalls set deleted_at = now() where slot = 5`;
    await db.sql`insert into stalls (slot, name) values (5, 'C')`;
  });

  it("stock không âm, tài khoản ngân hàng đúng định dạng", async () => {
    const [{ id }] = await db.sql<{ id: number }[]>`insert into stalls (slot, name) values (9, 'K') returning id`;
    await expect(db.sql`insert into products (stall_id, name, price, category, stock) values (${id}, 'x', 1, 'food', -1)`)
      .rejects.toThrow(/products_stock_check/);
    await expect(db.sql`update stalls set pay_account = '12ab' where id = ${id}`).rejects.toThrow(/stalls_pay_account_check/);
    await db.sql`update stalls set pay_bank = '970436', pay_account = '0011001234567', pay_name = 'NGUYEN VAN A' where id = ${id}`;
  });
});
