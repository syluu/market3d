import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanupOrphans } from "./cleanup.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, store: MemoryImageStore, stall = 0, stall2 = 0;
const OLD = new Date(Date.now() - 2 * 24 * 3600_000);
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new MemoryImageStore();
});

describe("cleanupOrphans", () => {
  it("xóa file cũ không ai dùng; giữ file đang dùng (cả _s), file mới, file ngoài stalls/", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/a.webp"]}::text[])`;
    await db.sql`update stalls set menu_paths = ${["stalls/1/menu/m.webp"]}::text[], banner_path = 'stalls/1/banner/b.webp'
      where id = ${stall}`;
    const keep = [
      "stalls/1/products/1/a.webp", "stalls/1/products/1/a_s.webp", "stalls/1/menu/m.webp", "stalls/1/menu/m_s.webp",
      "stalls/1/banner/b.webp", "stalls/1/banner/b_s.webp",
    ];
    for (const k of keep) store.put(PUBLIC_BUCKET, k, 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan_s.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/menu/new.webp", 10, new Date()); // vừa upload, chưa confirm
    store.put(PUBLIC_BUCKET, "other/x.webp", 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed.sort()).toEqual(["stalls/1/products/1/orphan.webp", "stalls/1/products/1/orphan_s.webp"]);
    for (const k of keep) expect(store.has(PUBLIC_BUCKET, k)).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "stalls/1/menu/new.webp")).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "other/x.webp")).toBe(true);
  });

  it("ảnh của sản phẩm đã xóa hoặc của sạp đã gỡ là mồ côi", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths, deleted_at)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/d.webp"]}::text[], now())`;
    await db.sql`update stalls set menu_paths = ${["stalls/2/menu/g.webp"]}::text[], deleted_at = now() where id = ${stall2}`;
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/d.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/2/menu/g.webp", 10, OLD);
    expect((await cleanupOrphans(db.sql, store)).removed.sort())
      .toEqual(["stalls/1/products/1/d.webp", "stalls/2/menu/g.webp"]);
  });

  it("định xóa quá nửa số file (và > 20 file) → bỏ qua, không xóa gì", async () => {
    for (let i = 0; i < 30; i++) store.put(PUBLIC_BUCKET, `stalls/9/menu/${i}.webp`, 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed).toEqual([]);
    expect(r.skipped).toMatch(/bỏ qua/);
    expect(store.has(PUBLIC_BUCKET, "stalls/9/menu/0.webp")).toBe(true);
  });
});
