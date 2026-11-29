import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks, publicRoutes } from "./public.ts";
import { rentRoutes } from "./rent.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { RateLimiter } from "../rateLimit.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import type { AdminRentRequest, RentSlotInfo } from "../../shared/rent.ts";

/** Thuê sạp: người dùng đăng ký ô trống → admin / cộng tác viên duyệt (tạo sạp) hoặc từ chối. */
const ADMIN = "00000000-0000-0000-0000-0000000000d1";
const A = "00000000-0000-0000-0000-0000000000d2";
const B = "00000000-0000-0000-0000-0000000000d3";
const C = "00000000-0000-0000-0000-0000000000d4";
type Who = "admin" | "a" | "b" | "c" | "none";
let db: TestDb, catalog: CatalogStore, server: Server, base = "";
const H = { none: { "Content-Type": "application/json" } } as unknown as Record<Who, Record<string, string>>;
const call = (who: Who, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T>(who: Who, method: string, path: string, body?: unknown): Promise<T> => (await call(who, method, path, body)).json() as Promise<T>;

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, "https://img.test/"));
  await catalog.start();
  // Ô 0 đã có sạp; chợ 5 hàng → ô 0…9.
  await db.sql`insert into stalls (slot, name) values (0, 'Sạp có sẵn')`;
  await catalog.reload();
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  publicRoutes(app, { auth, sql: db.sql, catalog, config: { supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: "" } });
  rentRoutes(app, { auth, sql: db.sql, catalog, writes: new RateLimiter(1000) });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  H.admin = { ...H.none, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  H.a = { ...H.none, Authorization: "Bearer " + await signer.token(A, "a@x.vn") };
  H.b = { ...H.none, Authorization: "Bearer " + await signer.token(B, "b@x.vn") };
  H.c = { ...H.none, Authorization: "Bearer " + await signer.token(C, "c@x.vn") };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

describe("thuê sạp", () => {
  it("khách xem được số người đăng ký; phải đăng nhập mới đăng ký; ô có sạp / ô ngoài chợ / dữ liệu sai bị chặn", async () => {
    expect(await json<RentSlotInfo>("none", "GET", "/api/rent/3")).toMatchObject({ slot: 3, code: expect.any(String), vacant: true, pending: 0, mine: null });
    expect((await call("none", "POST", "/api/rent", { slot: 3, stallName: "X" })).status).toBe(401);
    expect((await call("a", "POST", "/api/rent", { slot: 0, stallName: "X" })).status).toBe(409); // ô 0 đã có sạp
    expect((await call("a", "POST", "/api/rent", { slot: 10, stallName: "X" })).status).toBe(400); // ngoài 5 hàng
    expect((await call("a", "POST", "/api/rent", { slot: 3, stallName: "  " })).status).toBe(400);
    expect((await call("a", "POST", "/api/rent", { slot: 3, stallName: "X", note: "n".repeat(301) })).status).toBe(400);
    expect((await call("none", "GET", "/api/rent/abc")).status).toBe(400);
  });

  it("nhiều người đăng ký cùng ô; người sau thấy số người; mỗi người một đăng ký chờ; email lấy từ tài khoản", async () => {
    const ra = await call("a", "POST", "/api/rent", { slot: 3, stallName: " Tạp  hóa A ", note: "Đồ ăn vặt", email: "hack@x.vn" });
    expect(ra.status).toBe(201);
    expect(await ra.json()).toMatchObject({ slot: 3, stallName: "Tạp hóa A", note: "Đồ ăn vặt", status: "pending" });
    expect((await json<RentSlotInfo>("b", "GET", "/api/rent/3")).pending).toBe(1);
    expect((await call("b", "POST", "/api/rent", { slot: 3, stallName: "Sạp B" })).status).toBe(201);
    expect((await call("c", "POST", "/api/rent", { slot: 3, stallName: "Sạp C" })).status).toBe(201);
    const infoA = await json<RentSlotInfo>("a", "GET", "/api/rent/3");
    expect(infoA).toMatchObject({ pending: 3, mine: { status: "pending", stallName: "Tạp hóa A" } });
    // A đang chờ ở ô 3 → không đăng ký thêm ô khác; thấy đăng ký đang chờ ở ô khác.
    expect((await call("a", "POST", "/api/rent", { slot: 5, stallName: "A2" })).status).toBe(409);
    expect((await json<RentSlotInfo>("a", "GET", "/api/rent/5")).pendingElsewhere).toMatchObject({ slot: 3 });
    const list = (await json<{ requests: AdminRentRequest[] }>("admin", "GET", "/api/admin/rent-requests")).requests;
    expect(list.map((r) => r.email)).toEqual(["a@x.vn", "b@x.vn", "c@x.vn"]); // đang chờ, cũ trước
    expect(list.every((r) => r.pendingForSlot === 3 && r.vacant && !r.hasStall)).toBe(true);
  });

  it("C tự hủy; admin từ chối B (kèm lý do); duyệt A → tạo sạp ở ô 3 cho a@x.vn, đăng ký khác của ô bị từ chối", async () => {
    const list = (await json<{ requests: AdminRentRequest[] }>("admin", "GET", "/api/admin/rent-requests")).requests;
    const id = (email: string) => list.find((r) => r.email === email)!.id;
    expect((await call("a", "POST", `/api/rent/${id("c@x.vn")}/cancel`)).status).toBe(404); // không phải của A
    expect((await call("c", "POST", `/api/rent/${id("c@x.vn")}/cancel`)).status).toBe(204);
    expect((await call("a", "POST", `/api/admin/rent-requests/${id("a@x.vn")}/approve`)).status).toBe(403); // người dùng thường
    const rb = await call("admin", "POST", `/api/admin/rent-requests/${id("b@x.vn")}/reject`, { reason: "Trùng loại hàng" });
    expect(rb.status).toBe(204);
    expect((await json<RentSlotInfo>("b", "GET", "/api/rent/3")).mine).toMatchObject({ status: "rejected", rejectReason: "Trùng loại hàng" });
    // Đăng ký lại sau khi bị từ chối được (rồi bị từ chối tự động khi A được duyệt).
    expect((await call("b", "POST", "/api/rent", { slot: 3, stallName: "Sạp B lần 2" })).status).toBe(201);

    const ok = await call("admin", "POST", `/api/admin/rent-requests/${id("a@x.vn")}/approve`);
    expect(ok.status).toBe(200);
    const { stallId } = await ok.json() as { stallId: number };
    const [st] = await db.sql<{ slot: number; name: string; seller_email: string }[]>`select slot, name, seller_email from stalls where id = ${stallId}`;
    expect(st).toEqual({ slot: 3, name: "Tạp hóa A", seller_email: "a@x.vn" });
    expect(catalog.current.catalog.stalls.some((s) => s.slot === 3 && s.name === "Tạp hóa A")).toBe(true);
    expect((await json<RentSlotInfo>("b", "GET", "/api/rent/3"))).toMatchObject({ vacant: false, pending: 0, mine: { status: "rejected", rejectReason: "Ô đã được cho người khác thuê" } });
    expect((await call("admin", "POST", `/api/admin/rent-requests/${id("a@x.vn")}/approve`)).status).toBe(409); // đã xử lý
    // A giờ là người bán, không đăng ký thêm được.
    expect(await json("a", "GET", "/api/me")).toMatchObject({ role: "seller", stallId });
    expect((await call("a", "POST", "/api/rent", { slot: 5, stallName: "A2" })).status).toBe(409);
    const after = (await json<{ requests: AdminRentRequest[] }>("admin", "GET", "/api/admin/rent-requests")).requests;
    expect(after.filter((r) => r.status === "pending")).toHaveLength(0);
    expect(after.find((r) => r.email === "a@x.vn")?.status).toBe("approved");
  });
});

