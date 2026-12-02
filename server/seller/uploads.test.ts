import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmUpload, createUpload } from "./uploads.ts";
import { createProduct } from "./products.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { IMAGE_MAX_BYTES, thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, store: MemoryImageStore, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new MemoryImageStore();
});

const newProduct = async (s = stall) => (await createProduct(db.sql, s, { name: "A", price: 1, category: "food" })).id;
/** Giả lập trình duyệt đã PUT xong hai file theo vé. */
const putBoth = (path: string) => {
  store.put(PUBLIC_BUCKET, path, 5000);
  store.put(PUBLIC_BUCKET, thumbPath(path), 900);
};

describe("createUpload", () => {
  it("cấp đường dẫn trong thư mục của sạp và hai signed URL", async () => {
    const pid = await newProduct();
    const t = await createUpload(db.sql, store, stall, { kind: "product", productId: pid });
    expect(t.path).toMatch(new RegExp(`^stalls/${stall}/products/${pid}/[0-9a-f-]{36}\\.webp$`));
    expect(t.uploadUrl).toContain(t.path);
    expect(t.thumbUploadUrl).toContain(thumbPath(t.path));
    // Kho S3/MinIO dựa vào luật này để chặn file khác WebP hoặc > 2 MB (Supabase chặn ở bucket).
    for (const p of [t.path, thumbPath(t.path)]) {
      expect(store.rules.get(`${PUBLIC_BUCKET}/${p}`)).toEqual({ maxBytes: IMAGE_MAX_BYTES, contentType: "image/webp" });
    }
    // Kho Supabase không có field → vé không có uploadFields (client cũ / Render chạy như trước).
    expect(t.uploadFields).toBeUndefined();
    expect(t.thumbUploadFields).toBeUndefined();
  });

  it("sản phẩm của sạp khác → NotFound; menu đã đủ 5 ảnh → Conflict", async () => {
    const other = await newProduct(stall2);
    await expect(createUpload(db.sql, store, stall, { kind: "product", productId: other })).rejects.toBeInstanceOf(NotFoundError);
    await db.sql`update stalls set menu_paths = ${["1", "2", "3", "4", "5"].map((x) => `m/${x}.webp`)}::text[] where id = ${stall}`;
    await expect(createUpload(db.sql, store, stall, { kind: "menu" })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("confirmUpload", () => {
  it("đủ hai file → thêm vào cuối danh sách; gọi lại không thêm trùng; tăng version", async () => {
    const target = { kind: "product" as const, productId: await newProduct() };
    const t1 = await createUpload(db.sql, store, stall, target);
    const t2 = await createUpload(db.sql, store, stall, target);
    putBoth(t1.path);
    putBoth(t2.path);
    const [{ version: v0 }] = await db.sql<{ version: number }[]>`select version from stalls where id = ${stall}`;
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t1.path })).toEqual({ imagePaths: [t1.path] });
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t2.path })).toEqual({ imagePaths: [t1.path, t2.path] });
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t2.path })).toEqual({ imagePaths: [t1.path, t2.path] });
    const [{ version }] = await db.sql<{ version: number }[]>`select version from stalls where id = ${stall}`;
    expect(version).toBe(v0 + 2);
  });

  it("thiếu file → lỗi; file > 2 MB → lỗi và xóa cả hai file", async () => {
    const t = await createUpload(db.sql, store, stall, { kind: "menu" });
    store.put(PUBLIC_BUCKET, t.path, 1000); // chưa có bản _s
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toThrow(/chưa upload xong/);
    store.put(PUBLIC_BUCKET, thumbPath(t.path), IMAGE_MAX_BYTES + 1);
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toThrow(/2 MB/);
    expect(store.has(PUBLIC_BUCKET, t.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(t.path))).toBe(false);
  });

  it("đường dẫn của sạp khác hoặc sai thư mục → ValidationError", async () => {
    const t = await createUpload(db.sql, store, stall2, { kind: "menu" });
    putBoth(t.path);
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toBeInstanceOf(ValidationError);
    const pid = await newProduct();
    const moved = t.path.replace(`stalls/${stall2}/`, `stalls/${stall}/`); // đúng sạp nhưng là thư mục menu
    await expect(confirmUpload(db.sql, store, stall, { kind: "product", productId: pid, path: moved }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("giới hạn được kiểm tra lại khi confirm (nhiều vé cấp cùng lúc)", async () => {
    const tickets = [];
    for (let i = 0; i < 6; i++) tickets.push(await createUpload(db.sql, store, stall, { kind: "menu" }));
    for (const t of tickets) putBoth(t.path);
    for (const t of tickets.slice(0, 5)) await confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path });
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: tickets[5].path })).rejects.toBeInstanceOf(ConflictError);
    const pid = await newProduct();
    await db.sql`update products set image_paths = ${Array.from({ length: 10 }, (_, i) => `x/${i}.webp`)}::text[] where id = ${pid}`;
    await expect(createUpload(db.sql, store, stall, { kind: "product", productId: pid })).rejects.toThrow(/10 ảnh/);
  });
});
