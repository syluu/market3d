import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createStall, deleteStall, listStalls, updateStall } from "./stalls.ts";
import { ConflictError, NotFoundError } from "./errors.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";
const ADMIN = "00000000-0000-0000-0000-0000000000aa";

beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from products`;
  await db.sql`delete from stalls`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role) values
    (${U1}, 'mot@x.vn', 'Một', 'user'), (${U2}, 'hai@x.vn', 'Hai', 'user'), (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
});
const roleOf = async (id: string) => (await db.sql`select role from users where id = ${id}`)[0].role;

describe("createStall", () => {
  it("ô trống nhỏ nhất khi không chỉ định ô", async () => {
    await createStall(db.sql, { slot: 0, name: "A" });
    await createStall(db.sql, { slot: 2, name: "B" });
    const s = await createStall(db.sql, { name: "C" });
    expect(s).toMatchObject({ slot: 1, code: "B01", name: "C", awningColor: 0, sellerEmail: null, sellerName: null });
  });

  it("hết ô trống (0..127 đã đầy) → ConflictError", async () => {
    await db.sql`insert into stalls (slot, name) select g, 'S' || g from generate_series(0,127) g`;
    await expect(createStall(db.sql, { name: "Z" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("DB chặn ô > 127", async () => {
    await expect(db.sql`insert into stalls (slot, name) values (128, 'X')`).rejects.toMatchObject({ constraint_name: "stalls_slot_max" });
  });

  it("ô đã có sạp → ConflictError", async () => {
    await createStall(db.sql, { slot: 4, name: "A" });
    await expect(createStall(db.sql, { slot: 4, name: "B" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("email đã có tài khoản → nối ngay và nâng seller", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    expect(s).toMatchObject({ sellerEmail: "mot@x.vn", sellerName: "Một" });
    expect(await roleOf(U1)).toBe("seller");
  });

  it("email chưa có tài khoản → chỉ lưu email", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "moi@x.vn" });
    expect(s).toMatchObject({ sellerEmail: "moi@x.vn", sellerName: null });
  });

  it("admin được gán sạp vẫn giữ role admin", async () => {
    await createStall(db.sql, { name: "A", sellerEmail: "boss@x.vn" });
    expect(await roleOf(ADMIN)).toBe("admin");
  });

  it("email đang bán ở sạp khác → ConflictError", async () => {
    await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await expect(createStall(db.sql, { name: "B", sellerEmail: "mot@x.vn" })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("updateStall", () => {
  it("đổi tên, màu, ô và tăng version", async () => {
    const s = await createStall(db.sql, { slot: 0, name: "A" });
    const u = await updateStall(db.sql, s.id, { name: "B", awningColor: 3, slot: 9 });
    expect(u).toMatchObject({ name: "B", awningColor: 3, slot: 9, code: "B05" });
    expect((await db.sql`select version from stalls where id = ${s.id}`)[0].version).toBe(2);
  });

  it("đổi người bán: người cũ về user, người mới thành seller", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await updateStall(db.sql, s.id, { sellerEmail: "hai@x.vn" });
    expect(await roleOf(U1)).toBe("user");
    expect(await roleOf(U2)).toBe("seller");
  });

  it("bỏ gán (null) → người bán về user", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    const u = await updateStall(db.sql, s.id, { sellerEmail: null });
    expect(u).toMatchObject({ sellerEmail: null, sellerName: null });
    expect(await roleOf(U1)).toBe("user");
  });

  it("gán lại đúng người bán hiện tại → không đổi gì", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await updateStall(db.sql, s.id, { sellerEmail: "mot@x.vn", name: "B" });
    expect(await roleOf(U1)).toBe("seller");
  });

  it("sạp không tồn tại hoặc đã gỡ → NotFoundError", async () => {
    await expect(updateStall(db.sql, 999999, { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
    const s = await createStall(db.sql, { name: "A" });
    await deleteStall(db.sql, s.id);
    await expect(updateStall(db.sql, s.id, { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("chuyển sang ô đang có sạp → ConflictError", async () => {
    await createStall(db.sql, { slot: 0, name: "A" });
    const b = await createStall(db.sql, { slot: 1, name: "B" });
    await expect(updateStall(db.sql, b.id, { slot: 0 })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("deleteStall + listStalls", () => {
  it("gỡ sạp: ô trống lại, người bán về user, không còn trong danh sách", async () => {
    const s = await createStall(db.sql, { slot: 3, name: "A", sellerEmail: "mot@x.vn" });
    await deleteStall(db.sql, s.id);
    expect(await roleOf(U1)).toBe("user");
    expect(await listStalls(db.sql)).toEqual([]);
    const again = await createStall(db.sql, { slot: 3, name: "B", sellerEmail: "mot@x.vn" });
    expect(again.slot).toBe(3);
  });

  it("gỡ sạp không tồn tại → NotFoundError", async () => {
    await expect(deleteStall(db.sql, 999999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("danh sách sắp theo ô", async () => {
    await createStall(db.sql, { slot: 5, name: "E" });
    await createStall(db.sql, { slot: 1, name: "B" });
    expect((await listStalls(db.sql)).map((s) => s.code)).toEqual(["B01", "B03"]);
  });
});

describe("banner khi đổi người bán / gỡ sạp", () => {
  const A = "stalls/x/banner/a.webp", P = "stalls/x/banner/p.webp";
  const banner = async (id: number) => (await db.sql`
    select banner_path, banner_pending_path, banner_status, banner_reject_reason, banner_pending_at is not null as has_at
    from stalls where id = ${id}`)[0];
  const withBanner = async (sellerEmail?: string) => {
    const s = await createStall(db.sql, { name: "A", sellerEmail });
    await db.sql`update stalls set banner_path = ${A}, banner_pending_path = ${P}, banner_status = 'pending',
      banner_reject_reason = 'cũ', banner_pending_at = now() where id = ${s.id}`;
    return s;
  };
  const CLEARED = { banner_path: null, banner_pending_path: null, banner_status: "none", banner_reject_reason: null, has_at: false };
  const KEPT = { banner_path: A, banner_pending_path: P, banner_status: "pending", banner_reject_reason: "cũ", has_at: true };

  it("đổi sang người bán khác: xóa banner (đã duyệt + chờ duyệt) và báo các đường dẫn để xóa file", async () => {
    const s = await withBanner("mot@x.vn");
    const got: unknown[] = [];
    await updateStall(db.sql, s.id, { sellerEmail: "hai@x.vn" }, { onBannerCleared: (b) => got.push(b) });
    expect(await banner(s.id)).toEqual(CLEARED);
    expect(got).toEqual([{ approved: A, pending: P }]);
  });

  it("bỏ gán người bán (null) hoặc gán người bán cho sạp chưa có ai: cũng xóa banner", async () => {
    const s = await withBanner("mot@x.vn");
    await updateStall(db.sql, s.id, { sellerEmail: null });
    expect(await banner(s.id)).toEqual(CLEARED);
    const t = await withBanner();
    await updateStall(db.sql, t.id, { sellerEmail: "hai@x.vn" });
    expect(await banner(t.id)).toEqual(CLEARED);
  });

  it("gán lại đúng người bán hiện tại, hoặc chỉ đổi tên/màu/ô: giữ banner, không báo gì", async () => {
    const s = await withBanner("mot@x.vn");
    const got: unknown[] = [];
    const cb = { onBannerCleared: (b: unknown) => got.push(b) };
    await updateStall(db.sql, s.id, { sellerEmail: "mot@x.vn" }, cb);
    await updateStall(db.sql, s.id, { name: "B", awningColor: 2, slot: 11 }, cb);
    expect(await banner(s.id)).toEqual(KEPT);
    expect(got).toEqual([]);
  });

  it("gỡ sạp: xóa banner và trả đường dẫn để xóa file", async () => {
    const s = await withBanner("mot@x.vn");
    expect(await deleteStall(db.sql, s.id)).toEqual({ approved: A, pending: P });
    expect(await banner(s.id)).toEqual(CLEARED);
    const t = await createStall(db.sql, { name: "Z" });
    expect(await deleteStall(db.sql, t.id)).toEqual({ approved: null, pending: null });
  });
});
