import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listUsers, updateUser } from "./users.ts";
import { NotFoundError } from "./errors.ts";
import { ValidationError } from "../validate.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
const A = "00000000-0000-0000-0000-00000000000a";
const S = "00000000-0000-0000-0000-00000000000b";
const U = "00000000-0000-0000-0000-00000000000c";

beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from stalls`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role, created_at) values
    (${A}, 'boss@x.vn', 'Boss', 'admin', now() - interval '3 day'),
    (${S}, 'ban@x.vn', 'Chị Bán', 'seller', now() - interval '2 day'),
    (${U}, 'khach_1@x.vn', 'Khách 100%', 'user', now() - interval '1 day')`;
  await db.sql`insert into stalls (slot, name, seller_id, seller_email) values (3, 'S', ${S}, 'ban@x.vn')`;
});

describe("listUsers", () => {
  it("mới nhất trước, kèm mã ô của người bán", async () => {
    const list = await listUsers(db.sql, "");
    expect(list.map((u) => u.email)).toEqual(["khach_1@x.vn", "ban@x.vn", "boss@x.vn"]);
    expect(list[1]).toMatchObject({ role: "seller", stallCode: "B02" });
  });
  it("tìm theo email hoặc tên, không phân biệt hoa thường", async () => {
    expect((await listUsers(db.sql, "BÁN")).map((u) => u.id)).toEqual([S]);
    expect((await listUsers(db.sql, "boss@")).map((u) => u.id)).toEqual([A]);
  });
  it("ký tự % và _ được hiểu theo nghĩa đen", async () => {
    expect((await listUsers(db.sql, "100%")).map((u) => u.id)).toEqual([U]);
    expect((await listUsers(db.sql, "_")).map((u) => u.id)).toEqual([U]);
  });
});

describe("updateUser", () => {
  it("cấp và bỏ admin; người có sạp bỏ admin thì thành seller", async () => {
    expect((await updateUser(db.sql, A, U, { role: "admin" })).role).toBe("admin");
    expect((await updateUser(db.sql, A, U, { role: "user" })).role).toBe("user");
    expect((await updateUser(db.sql, A, S, { role: "admin" })).role).toBe("admin");
    expect((await updateUser(db.sql, A, S, { role: "user" })).role).toBe("seller");
  });
  it("khóa và mở khóa", async () => {
    expect((await updateUser(db.sql, A, U, { disabled: true })).disabled).toBe(true);
    expect((await updateUser(db.sql, A, U, { disabled: false })).disabled).toBe(false);
  });
  it("không được tự hạ quyền hay tự khóa", async () => {
    await expect(updateUser(db.sql, A, A, { role: "user" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateUser(db.sql, A, A, { disabled: true })).rejects.toBeInstanceOf(ValidationError);
  });
  it("người dùng không tồn tại → NotFoundError", async () => {
    await expect(updateUser(db.sql, A, "00000000-0000-0000-0000-000000000999", { role: "admin" }))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});
