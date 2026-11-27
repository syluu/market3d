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
    expect(tables.map((t) => t.table_name)).toEqual(["products", "schema_migrations", "stalls", "users"]);
    expect(await migrate(db.sql)).toEqual([]);
  });

  it("một ô chỉ có một sạp đang hoạt động, nhưng tạo lại được sau khi gỡ", async () => {
    await db.sql`insert into stalls (slot, name) values (5, 'A')`;
    await expect(db.sql`insert into stalls (slot, name) values (5, 'B')`).rejects.toThrow(/stalls_slot_active/);
    await db.sql`update stalls set deleted_at = now() where slot = 5`;
    await db.sql`insert into stalls (slot, name) values (5, 'C')`;
  });

  it("005: chặn giá > 1 tỷ, > 10 ảnh mỗi sản phẩm, > 5 ảnh menu", async () => {
    const [s] = await db.sql<{ id: number }[]>`insert into stalls (slot, name) values (7, 'G') returning id`;
    await expect(db.sql`insert into products (stall_id, name, price, category) values (${s.id}, 'x', 1000000001, 'other')`)
      .rejects.toThrow(/products_price_max/);
    const eleven = Array.from({ length: 11 }, (_, i) => `a${i}.webp`);
    await expect(db.sql`insert into products (stall_id, name, price, category, image_paths)
      values (${s.id}, 'x', 1, 'other', ${eleven}::text[])`).rejects.toThrow(/products_images_max/);
    await expect(db.sql`update stalls set menu_paths = ${eleven.slice(0, 6)}::text[] where id = ${s.id}`)
      .rejects.toThrow(/stalls_menu_max/);
  });
});
