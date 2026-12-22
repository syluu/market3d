import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { sellerApiRoutes } from "./seller.ts";
import { orderApiRoutes } from "./orders.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PENDING_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { saveSettings } from "../settings.ts";
import { thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, SELLER2, USER, seedSellers } from "../test/seller.ts";
import { world } from "../world.ts";

/** Cộng tác viên (email trong cài đặt collaborators), không có sạp. */
const COLLAB = "00000000-0000-0000-0000-0000000005c7";
type Who = "seller" | "seller2" | "user" | "collab";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore, stall = 0, base = "";
let server: Server;
const H = {} as Record<Who, Record<string, string>>;

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set() });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  store = new MemoryImageStore();
  const app = express();
  const seller = sellerApiRoutes(app, { auth, sql: db.sql, catalog, images: store, limits: { uploads: new RateLimiter(1000), writes: new RateLimiter(1000), presence: new RateLimiter(1000) } });
  orderApiRoutes(app, { auth, sql: db.sql, seller });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "Content-Type": "application/json" };
  H.seller = { ...json, Authorization: "Bearer " + await signer.token(SELLER, "ban@x.vn") };
  H.seller2 = { ...json, Authorization: "Bearer " + await signer.token(SELLER2, "ban2@x.vn") };
  H.user = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
  H.collab = { ...json, Authorization: "Bearer " + await signer.token(COLLAB, "ctv@x.vn") };
});
beforeEach(async () => {
  ({ stall } = await seedSellers(db.sql));
  await saveSettings(db.sql, { collaborators: ["ctv@x.vn"] }, null);
  await catalog.reload();
  world.sellerHeartbeats.clear();
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

const call = (who: Who, method: string, path: string, body?: unknown, manage?: number | string) =>
  fetch(base + path, {
    method,
    headers: { ...H[who], ...(manage === undefined ? {} : { "X-Manage-Stall": String(manage) }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("quản lý hộ sạp (X-Manage-Stall)", () => {
  it("cộng tác viên xem được sạp của người khác", async () => {
    const r = await call("collab", "GET", "/api/seller/stall", undefined, stall);
    expect(r.status).toBe(200);
    expect((await r.json()).stall.id).toBe(stall);
  });

  it("cộng tác viên sửa được tài khoản nhận tiền; chủ sạp thấy giá trị mới", async () => {
    const r = await call("collab", "PUT", "/api/seller/payment", { bank: "970422", account: "123456789", name: "tran thi mot" }, stall);
    expect(r.status).toBe(200);
    const mine = await (await call("seller", "GET", "/api/seller/payment")).json();
    expect(mine.payment).toMatchObject({ bank: "970422", account: "123456789" });
  });

  it("chủ sạp khác hoặc người thường gửi header → 403", async () => {
    expect((await call("seller2", "GET", "/api/seller/stall", undefined, stall)).status).toBe(403);
    expect((await call("user", "GET", "/api/seller/stall", undefined, stall)).status).toBe(403);
  });

  it("sạp không tồn tại / đã gỡ → 404; mã sai → 400", async () => {
    expect((await call("collab", "GET", "/api/seller/stall", undefined, 999999)).status).toBe(404);
    expect((await call("collab", "GET", "/api/seller/stall", undefined, "abc")).status).toBe(400);
    await db.sql`update stalls set deleted_at = now() where id = ${stall}`;
    expect((await call("collab", "GET", "/api/seller/stall", undefined, stall)).status).toBe(404);
  });

  it("không header: như cũ (cộng tác viên không sạp → 403, chủ sạp → sạp mình)", async () => {
    const r = await call("collab", "GET", "/api/seller/stall");
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe("Bạn chưa có sạp");
    expect((await (await call("seller", "GET", "/api/seller/stall")).json()).stall.id).toBe(stall);
  });

  it("ping presence khi quản lý hộ → 204, sạp không thành online", async () => {
    const r = await call("collab", "POST", "/api/seller/presence", undefined, stall);
    expect(r.status).toBe(204);
    expect(world.sellerHeartbeats.size).toBe(0);
  });

  it("gửi banner cho sạp khi quản lý hộ (vé → confirm) → chờ duyệt", async () => {
    const t = await (await call("collab", "POST", "/api/uploads", { kind: "banner" }, stall)).json();
    store.put(PENDING_BUCKET, t.path);
    store.put(PENDING_BUCKET, thumbPath(t.path));
    const r = await call("collab", "POST", "/api/uploads/confirm", { kind: "banner", path: t.path }, stall);
    expect(r.status).toBe(200);
    expect((await r.json()).banner.status).toBe("pending");
  });

  it("gỡ banner chờ duyệt của sạp khi quản lý hộ", async () => {
    const t = await (await call("seller", "POST", "/api/uploads", { kind: "banner" })).json();
    store.put(PENDING_BUCKET, t.path);
    store.put(PENDING_BUCKET, thumbPath(t.path));
    expect((await call("seller", "POST", "/api/uploads/confirm", { kind: "banner", path: t.path })).status).toBe(200);
    const r = await call("collab", "DELETE", "/api/seller/banner/pending", undefined, stall);
    expect(r.status).toBe(200);
  });
});

describe("nhật ký khi quản lý hộ", () => {
  const audit = () => db.sql<{ actor_email: string; action: string; target: string; detail: Record<string, unknown> }[]>`
    select actor_email, action, target, detail from admin_audit order by id`;
  const product = async () => (await (await call("seller", "POST", "/api/seller/products", { name: "Trà", price: 1000, category: "drink" })).json()).id as number;
  beforeEach(async () => { await db.sql`delete from admin_audit`; });

  it("sửa sản phẩm → một dòng seller.products.update, target là mã ô", async () => {
    const id = await product();
    expect((await call("collab", "PATCH", `/api/seller/products/${id}`, { price: 2000 }, stall)).status).toBe(200);
    const rows = await audit();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_email: "ctv@x.vn", action: "seller.products.update", target: "A01" });
  });

  it("lưu webhook → link bị che trong nhật ký", async () => {
    await saveSettings(db.sql, { sellerWebhooks: true, marketWebhook: null }, null);
    const webhook = "https://chat.googleapis.com/v1/spaces/X/messages?key=k&token=t";
    expect((await call("collab", "PUT", "/api/seller/notify", { webhook }, stall)).status).toBe(200);
    const rows = await audit();
    expect(rows).toHaveLength(1);
    expect((rows[0].detail.body as { webhook: string }).webhook).toBe("***");
    expect(JSON.stringify(rows[0].detail)).not.toContain("token=t");
  });

  it("GET, presence, xin vé upload, request lỗi, chủ sạp tự sửa → không ghi", async () => {
    await call("collab", "GET", "/api/seller/stall", undefined, stall);
    await call("collab", "POST", "/api/seller/presence", undefined, stall);
    await call("collab", "POST", "/api/uploads", { kind: "banner" }, stall);
    expect((await call("collab", "PATCH", "/api/seller/products/999999", { price: 2 }, stall)).status).toBe(404);
    const id = await product();
    await call("seller", "PATCH", `/api/seller/products/${id}`, { price: 3000 });
    expect(await audit()).toHaveLength(0);
  });
});
