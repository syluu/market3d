import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createProduct, deleteProduct, reorderProducts, updateProduct } from "./products.ts";
import { getSellerView, setMenu } from "./stall.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { COUNTER_MAX, PRODUCTS_MAX } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { ({ stall, stall2 } = await seedSellers(db.sql)); });

const version = async (id: number) =>
  (await db.sql<{ version: number }[]>`select version from stalls where id = ${id}`)[0].version;
const item = (name: string, onCounter = false) => ({ name, price: 10000, category: "food" as const, onCounter });
const names = async () => (await getSellerView(db.sql, stall, true)).products.map((p) => p.name);

describe("sản phẩm", () => {
  it("tạo: thêm vào cuối danh sách, tăng version sạp", async () => {
    await createProduct(db.sql, stall, item("A"));
    const b = await createProduct(db.sql, stall, { ...item("B"), description: "ngon" });
    expect(b).toMatchObject({ name: "B", price: 10000, category: "food", description: "ngon", imagePaths: [], onCounter: false });
    expect(await names()).toEqual(["A", "B"]);
    expect(await version(stall)).toBe(3);
  });

  it("số lượng: mặc định 0, đặt khi tạo, sửa riêng không đụng trường khác", async () => {
    expect((await createProduct(db.sql, stall, item("A"))).stock).toBe(0);
    const b = await createProduct(db.sql, stall, { ...item("B"), stock: 7 });
    expect(b.stock).toBe(7);
    const { product } = await updateProduct(db.sql, stall, b.id, { stock: 3 });
    expect(product).toMatchObject({ name: "B", stock: 3 });
    // Sửa tên mà không gửi stock → giữ nguyên tồn kho
    expect((await updateProduct(db.sql, stall, b.id, { name: "B2" })).product.stock).toBe(3);
  });

  it("tối đa COUNTER_MAX (10) món bày (quầy trước + kệ sau), khi tạo và khi sửa", async () => {
    const first = await createProduct(db.sql, stall, item("Q0", true));
    for (let i = 1; i < COUNTER_MAX; i++) await createProduct(db.sql, stall, item("Q" + i, true));
    await expect(createProduct(db.sql, stall, item("Qx", true))).rejects.toBeInstanceOf(ConflictError);
    const x = await createProduct(db.sql, stall, item("X"));
    await expect(updateProduct(db.sql, stall, x.id, { onCounter: true })).rejects.toThrow(/10 món/);
    // Món đang trên quầy vẫn sửa được (kể cả gửi lại onCounter: true).
    await updateProduct(db.sql, stall, first.id, { onCounter: true, name: "Q0b" });
    // Sạp khác không bị ảnh hưởng.
    await createProduct(db.sql, stall2, item("Y", true));
  });

  it("sửa: chỉ đổi trường gửi lên; imagePaths là hoán vị, không xóa gì", async () => {
    const p = await createProduct(db.sql, stall, item("A"));
    const three = ["i/1.webp", "i/2.webp", "i/3.webp"];
    await db.sql`update products set image_paths = ${three}::text[] where id = ${p.id}`;
    const r = await updateProduct(db.sql, stall, p.id, { price: 5, imagePaths: ["i/3.webp", "i/1.webp", "i/2.webp"] });
    expect(r.product).toMatchObject({ name: "A", price: 5, imagePaths: ["i/3.webp", "i/1.webp", "i/2.webp"] });
    expect(r.removed).toEqual([]);
  });

  it("imagePaths thiếu ảnh (vd ảnh vừa confirm ở tab khác) hoặc lạ → 409, DB giữ nguyên", async () => {
    const p = await createProduct(db.sql, stall, item("A"));
    await db.sql`update products set image_paths = ${["i/1.webp", "i/2.webp"]}::text[] where id = ${p.id}`;
    await expect(updateProduct(db.sql, stall, p.id, { imagePaths: ["i/1.webp"] })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateProduct(db.sql, stall, p.id, { imagePaths: ["i/1.webp", "i/9.webp"] })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateProduct(db.sql, stall, p.id, { imagePaths: ["i/1.webp", "i/2.webp", "i/3.webp"] })).rejects.toThrow(/tải lại/);
    const [row] = await db.sql`select image_paths from products where id = ${p.id}`;
    expect(row.image_paths).toEqual(["i/1.webp", "i/2.webp"]);
  });

  it("removeImagePaths: bớt ảnh có thật và trả để xóa file; ảnh lạ → 409", async () => {
    const p = await createProduct(db.sql, stall, item("A"));
    await db.sql`update products set image_paths = ${["i/1.webp", "i/2.webp", "i/3.webp"]}::text[] where id = ${p.id}`;
    const r = await updateProduct(db.sql, stall, p.id, { removeImagePaths: ["i/2.webp"] });
    expect(r.product.imagePaths).toEqual(["i/1.webp", "i/3.webp"]);
    expect(r.removed).toEqual(["i/2.webp"]);
    await expect(updateProduct(db.sql, stall, p.id, { removeImagePaths: ["i/2.webp"] })).rejects.toBeInstanceOf(ConflictError);
  });

  it("không sửa/xóa được sản phẩm của sạp khác hoặc đã xóa", async () => {
    const p = await createProduct(db.sql, stall2, item("B"));
    await expect(updateProduct(db.sql, stall, p.id, { price: 1 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteProduct(db.sql, stall, p.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await deleteProduct(db.sql, stall2, p.id)).toEqual([]);
    await expect(deleteProduct(db.sql, stall2, p.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("xóa: xóa mềm, bỏ khỏi quầy, trả ảnh để xóa file", async () => {
    const p = await createProduct(db.sql, stall, item("A", true));
    await db.sql`update products set image_paths = ${["i/1.webp"]}::text[] where id = ${p.id}`;
    expect(await deleteProduct(db.sql, stall, p.id)).toEqual(["i/1.webp"]);
    const [row] = await db.sql<{ deleted_at: Date | null; on_counter: boolean }[]>`
      select deleted_at, on_counter from products where id = ${p.id}`;
    expect(row.deleted_at).not.toBeNull();
    expect(row.on_counter).toBe(false);
    expect(await names()).toEqual([]);
  });

  it("sắp xếp: phải gửi đúng đủ id của sạp", async () => {
    const a = await createProduct(db.sql, stall, item("A"));
    const b = await createProduct(db.sql, stall, item("B"));
    const c = await createProduct(db.sql, stall, item("C"));
    await reorderProducts(db.sql, stall, [c.id, a.id, b.id]);
    expect(await names()).toEqual(["C", "A", "B"]);
    await expect(reorderProducts(db.sql, stall, [a.id, b.id])).rejects.toBeInstanceOf(ValidationError);
    const other = await createProduct(db.sql, stall2, item("Z"));
    await expect(reorderProducts(db.sql, stall, [a.id, b.id, other.id])).rejects.toBeInstanceOf(ValidationError);
  });

  it(`tối đa ${PRODUCTS_MAX} sản phẩm mỗi sạp`, async () => {
    await db.sql`insert into products (stall_id, name, price, category)
      select ${stall}, 'p' || g, 1, 'other' from generate_series(1, ${PRODUCTS_MAX}) g`;
    await expect(createProduct(db.sql, stall, item("X"))).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("sạp và menu", () => {
  it("getSellerView: thông tin sạp, mã ô, cờ upload", async () => {
    expect(await getSellerView(db.sql, stall, false)).toMatchObject({
      uploads: false, products: [],
      stall: { id: stall, slot: 0, code: "A01", name: "SẠP MỘT", menuPaths: [], bannerStatus: "none", bannerRejectReason: null },
    });
  });

  it("setMenu: hoán vị đổi thứ tự (không xóa), thiếu/lạ → 409, remove bớt ảnh và trả để xóa file", async () => {
    await db.sql`update stalls set menu_paths = ${["m/1.webp", "m/2.webp"]}::text[] where id = ${stall}`;
    const v0 = await version(stall);
    expect(await setMenu(db.sql, stall, { paths: ["m/2.webp", "m/1.webp"] })).toEqual({ menuPaths: ["m/2.webp", "m/1.webp"], removed: [] });
    expect(await version(stall)).toBe(v0 + 1);
    await expect(setMenu(db.sql, stall, { paths: ["m/2.webp"] })).rejects.toBeInstanceOf(ConflictError);
    await expect(setMenu(db.sql, stall, { paths: ["m/2.webp", "m/9.webp"] })).rejects.toBeInstanceOf(ConflictError);
    await expect(setMenu(db.sql, stall, { remove: ["m/9.webp"] })).rejects.toBeInstanceOf(ConflictError);
    expect(await setMenu(db.sql, stall, { remove: ["m/2.webp"] })).toEqual({ menuPaths: ["m/1.webp"], removed: ["m/2.webp"] });
  });
});
