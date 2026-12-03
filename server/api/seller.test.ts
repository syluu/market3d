import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { sellerApiRoutes } from "./seller.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { COUNTER_MAX, thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, SELLER2, USER, seedSellers } from "../test/seller.ts";
import { world } from "../world.ts";

type Who = "seller" | "seller2" | "user";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore, stall = 0;
let base = "", noImages = "";
const servers: Server[] = [];
const H = {} as Record<Who, Record<string, string>>;

async function listen(app: express.Express): Promise<string> {
  const s = app.listen(0);
  servers.push(s);
  await new Promise((r) => s.once("listening", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set() });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  store = new MemoryImageStore();
  const big = { uploads: new RateLimiter(1000), writes: new RateLimiter(1000) };
  const app = express();
  sellerApiRoutes(app, { auth, sql: db.sql, catalog, images: store, limits: big });
  apiFallbacks(app);
  base = await listen(app);
  // App thứ hai: chưa có khóa Storage; giới hạn ghi 2 lần/phút để thử 429.
  const app2 = express();
  sellerApiRoutes(app2, { auth, sql: db.sql, catalog, images: null, limits: { uploads: new RateLimiter(30), writes: new RateLimiter(2) } });
  apiFallbacks(app2);
  noImages = await listen(app2);
  const json = { "Content-Type": "application/json" };
  H.seller = { ...json, Authorization: "Bearer " + await signer.token(SELLER, "ban@x.vn") };
  H.seller2 = { ...json, Authorization: "Bearer " + await signer.token(SELLER2, "ban2@x.vn") };
  H.user = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
beforeEach(async () => {
  ({ stall } = await seedSellers(db.sql));
  await catalog.reload();
});
afterAll(async () => { for (const s of servers) s.close(); catalog.stop(); await db.drop(); });

const call = (who: Who, method: string, path: string, body?: unknown, at = base) =>
  fetch(at + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
async function json(who: Who, method: string, path: string, body?: unknown) {
  const r = await call(who, method, path, body);
  expect(r.ok, `${method} ${path} → ${r.status}`).toBe(true);
  return r.status === 204 ? undefined : r.json();
}
const myStall = () => catalog.current.catalog.stalls.find((s) => s.id === stall)!;

describe("POST /api/seller/presence (trang /seller đang mở)", () => {
  it("204 và ghi người bán online cho đúng sạp; không token 401; không có sạp 403", async () => {
    world.sellerHeartbeats.clear();
    expect((await fetch(base + "/api/seller/presence", { method: "POST" })).status).toBe(401);
    expect((await call("user", "POST", "/api/seller/presence")).status).toBe(403);
    expect((await call("seller", "POST", "/api/seller/presence")).status).toBe(204);
    const owners = new Map([[stall, { slot: 0, userId: SELLER }]]);
    expect(world.sellerHeartbeats.online(owners)).toEqual([stall]);
    world.sellerHeartbeats.clear();
  });

  it("không tính vào giới hạn ghi; có giới hạn riêng (mặc định 10 lần/phút)", async () => {
    // app2: giới hạn ghi 2 lần/phút; ping 3 lần vẫn 204, rồi một thao tác ghi vẫn được
    for (let i = 0; i < 3; i++) expect((await call("seller2", "POST", "/api/seller/presence", undefined, noImages)).status).toBe(204);
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) statuses.push((await call("seller2", "POST", "/api/seller/presence", undefined, noImages)).status);
    expect(statuses.filter((x) => x === 429)).toHaveLength(2); // lần 11, 12 trong cùng phút
    world.sellerHeartbeats.clear();
  });
});

describe("quyền truy cập", () => {
  it("không token 401; người không có sạp 403; người bán xem được sạp của mình", async () => {
    expect((await fetch(base + "/api/seller/stall")).status).toBe(401);
    expect((await call("user", "GET", "/api/seller/stall")).status).toBe(403);
    expect((await call("user", "POST", "/api/uploads", { kind: "menu" })).status).toBe(403);
    expect(await json("seller", "GET", "/api/seller/stall"))
      .toMatchObject({ uploads: true, stall: { id: stall, code: "A01" }, products: [] });
  });
});

describe("sản phẩm", () => {
  it("bày trên quầy → catalog có món ngay; sửa tăng version; xóa", async () => {
    const p = await json("seller", "POST", "/api/seller/products", { name: "Trà sữa", price: 25000, category: "drink", onCounter: true });
    expect(p).toMatchObject({ name: "Trà sữa", onCounter: true });
    expect(myStall().counter).toEqual([{ productId: p.id, category: "drink", image: null }]);
    const v1 = myStall().version;
    expect(await json("seller", "PATCH", `/api/seller/products/${p.id}`, { onCounter: false })).toMatchObject({ onCounter: false });
    expect(myStall().counter).toEqual([]);
    expect(myStall().version).toBe(v1 + 1);
    expect((await call("seller", "DELETE", `/api/seller/products/${p.id}`)).status).toBe(204);
    expect((await json("seller", "GET", "/api/seller/stall")).products).toEqual([]);
  });

  it("400 dữ liệu sai, 404 sản phẩm sạp khác, 409 quá COUNTER_MAX (10) món bày", async () => {
    expect((await call("seller", "POST", "/api/seller/products", { name: "A", price: -1, category: "food" })).status).toBe(400);
    expect((await call("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "xe" })).status).toBe(400);
    const other = await json("seller2", "POST", "/api/seller/products", { name: "B", price: 1, category: "food" });
    expect((await call("seller", "PATCH", `/api/seller/products/${other.id}`, { price: 2 })).status).toBe(404);
    for (let i = 0; i < COUNTER_MAX; i++) {
      await json("seller", "POST", "/api/seller/products", { name: "Q" + i, price: 1, category: "toy", onCounter: true });
    }
    const r = await call("seller", "POST", "/api/seller/products", { name: "Qx", price: 1, category: "toy", onCounter: true });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/10 món/);
  });

  it("sắp xếp: 204; danh sách thiếu id → 400", async () => {
    const a = await json("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "food" });
    const b = await json("seller", "POST", "/api/seller/products", { name: "B", price: 1, category: "food" });
    expect((await call("seller", "PUT", "/api/seller/products/order", { ids: [b.id, a.id] })).status).toBe(204);
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.products.map((p: { name: string }) => p.name)).toEqual(["B", "A"]);
    expect((await call("seller", "PUT", "/api/seller/products/order", { ids: [a.id] })).status).toBe(400);
  });
});

describe("upload ảnh", () => {
  /** Xin vé, giả lập trình duyệt PUT hai file, rồi confirm. */
  async function upload(who: Who, target: Record<string, unknown>) {
    const t = await json(who, "POST", "/api/uploads", target);
    store.put(PUBLIC_BUCKET, t.path, 5000);
    store.put(PUBLIC_BUCKET, thumbPath(t.path), 900);
    return { t, res: await json(who, "POST", "/api/uploads/confirm", { ...target, path: t.path }) };
  }

  it("ảnh sản phẩm: vé → PUT → confirm; PATCH imagePaths chỉ đổi thứ tự (409 nếu thiếu), removeImagePaths thì xóa file; xóa sản phẩm thì xóa hết", async () => {
    const p = await json("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "food" });
    const target = { kind: "product", productId: p.id };
    const a = await upload("seller", target);
    const b = await upload("seller", target);
    expect(b.res).toEqual({ imagePaths: [a.t.path, b.t.path] });
    // Danh sách thiếu ảnh (như khi ảnh mới vừa confirm ở nơi khác) → 409, không xóa file nào.
    const stale = await call("seller", "PATCH", `/api/seller/products/${p.id}`, { imagePaths: [b.t.path] });
    expect(stale.status).toBe(409);
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(true);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.t.path))).toBe(true);
    expect(store.has(PUBLIC_BUCKET, b.t.path)).toBe(true);
    expect((await call("seller", "PATCH", `/api/seller/products/${p.id}`, { removeImagePaths: ["nope.webp"] })).status).toBe(409);
    await json("seller", "PATCH", `/api/seller/products/${p.id}`, { imagePaths: [b.t.path, a.t.path] });
    await json("seller", "PATCH", `/api/seller/products/${p.id}`, { removeImagePaths: [a.t.path] });
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.t.path))).toBe(false);
    expect(store.has(PUBLIC_BUCKET, b.t.path)).toBe(true);
    await call("seller", "DELETE", `/api/seller/products/${p.id}`);
    expect(store.has(PUBLIC_BUCKET, b.t.path)).toBe(false);
  });

  it("confirm ảnh của sạp khác → 400; chưa PUT → 400; kind lạ → 400", async () => {
    const t = await json("seller2", "POST", "/api/uploads", { kind: "menu" });
    store.put(PUBLIC_BUCKET, t.path);
    store.put(PUBLIC_BUCKET, thumbPath(t.path));
    expect((await call("seller", "POST", "/api/uploads/confirm", { kind: "menu", path: t.path })).status).toBe(400);
    const mine = await json("seller", "POST", "/api/uploads", { kind: "menu" });
    expect((await call("seller", "POST", "/api/uploads/confirm", { kind: "menu", path: mine.path })).status).toBe(400);
    expect((await call("seller", "POST", "/api/uploads", { kind: "poster" })).status).toBe(400);
  });

  it("menu: thêm ảnh; PUT /menu: paths chỉ đổi thứ tự (409 nếu thiếu), remove thì xóa file", async () => {
    const a = await upload("seller", { kind: "menu" });
    const b = await upload("seller", { kind: "menu" });
    expect((await call("seller", "PUT", "/api/seller/menu", { paths: [b.t.path] })).status).toBe(409);
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(true);
    expect(await json("seller", "PUT", "/api/seller/menu", { remove: [a.t.path] })).toEqual({ menuPaths: [b.t.path] });
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(false);
    expect((await json("seller", "GET", "/api/seller/stall")).stall.menuPaths).toEqual([b.t.path]);
  });
});

describe("thiếu khóa Storage và giới hạn tốc độ", () => {
  it("upload 503 nhưng sản phẩm vẫn sửa được; quá 2 lần ghi/phút → 429; GET không bị tính", async () => {
    expect((await call("seller", "POST", "/api/uploads", { kind: "menu" }, noImages)).status).toBe(503);
    const r = await call("seller", "GET", "/api/seller/stall", undefined, noImages);
    expect((await r.json()).uploads).toBe(false);
    for (let i = 0; i < 2; i++) {
      const c = await call("seller", "POST", "/api/seller/products", { name: "A" + i, price: 1, category: "food" }, noImages);
      expect(c.status).toBe(201);
    }
    const over = await call("seller", "POST", "/api/seller/products", { name: "A2", price: 1, category: "food" }, noImages);
    expect(over.status).toBe(429);
    expect((await call("seller", "GET", "/api/seller/stall", undefined, noImages)).status).toBe(200);
  });
});

describe("GET /api/seller/orders.csv", () => {
  it("chỉ đơn của sạp mình, theo bộ lọc; người không có sạp → 403", async () => {
    const [{ id: stall2 }] = await db.sql<{ id: number }[]>`select id from stalls where seller_id = ${SELLER2}`;
    const add = (code: string, stallId: number) => db.sql`
      insert into orders (code, buyer_id, stall_id, total, pay_bank, pay_account, pay_name, expires_at)
      values (${code}, ${USER}, ${stallId}, 1000, '970436', '0011001234567', 'NGUYEN VAN A', now() + interval '1 hour')`;
    try {
      await add("M3DMINE22", stall);
      await add("M3DOTHER2", stall2);
      const r = await call("seller", "GET", "/api/seller/orders.csv?status=all");
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toMatch(/text\/csv/);
      const text = await r.text();
      expect(text).toContain("M3DMINE22");
      expect(text).not.toContain("M3DOTHER2");
      expect(await (await call("seller", "GET", "/api/seller/orders.csv?status=paid")).text()).not.toContain("M3DMINE22");
      expect((await call("seller", "GET", "/api/seller/orders.csv?status=xyz")).status).toBe(400);
      expect((await call("user", "GET", "/api/seller/orders.csv")).status).toBe(403);
    } finally {
      await db.sql`delete from orders`;
    }
  });
});
