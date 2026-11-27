import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { sellerApiRoutes } from "./seller.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, USER, seedSellers } from "../test/seller.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a6";
const IMG = "https://img.test/";
type Who = "seller" | "admin" | "user";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore, stall = 0;
let base = "", noStore = "";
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
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, IMG));
  store = new MemoryImageStore();
  const limits = { uploads: new RateLimiter(1000), writes: new RateLimiter(1000) };
  const stats = async () => ({ online: 0, visibleAvg: 0 });
  const app = express();
  sellerApiRoutes(app, { auth, sql: db.sql, catalog, images: store, limits });
  adminApiRoutes(app, { auth, sql: db.sql, catalog, images: store, imageBase: IMG, stats });
  apiFallbacks(app);
  base = await listen(app);
  // App thứ hai: admin nhưng server chưa có khóa Storage.
  const app2 = express();
  adminApiRoutes(app2, { auth, sql: db.sql, catalog, stats });
  apiFallbacks(app2);
  noStore = await listen(app2);
  const json = { "Content-Type": "application/json" };
  H.seller = { ...json, Authorization: "Bearer " + await signer.token(SELLER, "ban@x.vn") };
  H.admin = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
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
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
/** Xin vé banner, giả lập trình duyệt PUT hai file vào pending, rồi confirm. */
async function submit() {
  const t = await json("seller", "POST", "/api/uploads", { kind: "banner" });
  store.put(PENDING_BUCKET, t.path);
  store.put(PENDING_BUCKET, thumbPath(t.path));
  const r = await json("seller", "POST", "/api/uploads/confirm", { kind: "banner", path: t.path });
  return { path: t.path as string, banner: r.banner };
}
/** Bản đang chờ của sạp như trang admin thấy: { path, submittedAt }. */
async function seen() {
  const b = (await json("admin", "GET", "/api/admin/banners")).banners.find((x: { stallId: number }) => x.stallId === stall);
  return { path: b.path as string, submittedAt: b.submittedAt as string };
}
const bannerUrl = () => catalog.current.catalog.stalls.find((s) => s.id === stall)!.bannerUrl;

describe("banner qua HTTP", () => {
  it("gửi → admin thấy → duyệt → catalog có bannerUrl → bản mới → duyệt thì xóa file cũ → gỡ", async () => {
    const a = await submit();
    expect(a.banner).toMatchObject({ status: "pending", path: null });
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.banner.status).toBe("pending");
    expect(v.banner.pendingThumbUrl).toContain(thumbPath(a.path));
    expect(v.stall.bannerStatus).toBe("pending");
    expect(bannerUrl()).toBeNull();

    const list = (await json("admin", "GET", "/api/admin/banners")).banners;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ stallId: stall, code: "A01", path: a.path });

    const sa = await seen();
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: a.path })).status).toBe(400);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, sa)).status).toBe(204);
    expect(bannerUrl()).toBe(IMG + a.path);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.path))).toBe(true);
    expect((await json("admin", "GET", "/api/admin/banners")).banners).toEqual([]);

    const b = await submit();
    const sb = await seen();
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { ...sb, path: a.path })).status).toBe(409);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, sb)).status).toBe(204);
    expect(bannerUrl()).toBe(IMG + b.path);
    expect(store.has(PUBLIC_BUCKET, a.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.path))).toBe(false);

    expect((await json("seller", "DELETE", "/api/seller/banner")).banner).toMatchObject({ status: "none", path: null });
    expect(bannerUrl()).toBeNull();
    expect(store.has(PUBLIC_BUCKET, b.path)).toBe(false);
  });

  it("từ chối cần lý do 1–200 ký tự; người bán thấy lý do rồi bấm Đã hiểu", async () => {
    const a = await submit();
    const url = `/api/admin/banners/${stall}/reject`;
    const sa = await seen();
    expect((await call("admin", "POST", url, sa)).status).toBe(400);
    expect((await call("admin", "POST", url, { path: a.path, reason: "Mờ" })).status).toBe(400);
    expect((await call("admin", "POST", url, { ...sa, reason: "x".repeat(201) })).status).toBe(400);
    expect((await call("admin", "POST", url, { ...sa, reason: "Ảnh có số điện thoại" })).status).toBe(204);
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.banner).toMatchObject({ status: "rejected", rejectReason: "Ảnh có số điện thoại", pendingUrl: null });
    expect(store.has(PENDING_BUCKET, a.path)).toBe(false);
    expect((await json("seller", "DELETE", "/api/seller/banner/pending")).banner).toMatchObject({ status: "none", rejectReason: null });
  });

  it("người bán hủy rồi gửi lại nội dung khác vào đúng path cũ: admin duyệt/từ chối bằng màn hình cũ → 409", async () => {
    const a = await submit();
    const old = await seen();
    await json("seller", "DELETE", "/api/seller/banner/pending");
    store.put(PENDING_BUCKET, a.path, 4242);
    store.put(PENDING_BUCKET, thumbPath(a.path), 424);
    await json("seller", "POST", "/api/uploads/confirm", { kind: "banner", path: a.path });
    const r = await call("admin", "POST", `/api/admin/banners/${stall}/approve`, old);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/Banner đã thay đổi, hãy tải lại danh sách/);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/reject`, { ...old, reason: "x" })).status).toBe(409);
    expect(store.has(PUBLIC_BUCKET, a.path)).toBe(false);
    expect(bannerUrl()).toBeNull();
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, await seen())).status).toBe(204);
    expect(await store.size(PUBLIC_BUCKET, a.path)).toBe(4242);
  });

  it("quyền và lỗi: người dùng thường 403, người bán vào admin 403, id/path sai 400, không có Storage 503", async () => {
    expect((await call("user", "DELETE", "/api/seller/banner")).status).toBe(403);
    expect((await call("user", "GET", "/api/admin/banners")).status).toBe(403);
    expect((await call("seller", "GET", "/api/admin/banners")).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/banners/abc/approve", { path: "x" })).status).toBe(400);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, {})).status).toBe(400);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: "stalls/1/menu/x.webp" })).status).toBe(400);
    expect((await call("admin", "GET", "/api/admin/banners", undefined, noStore)).status).toBe(503);
    expect((await call("seller", "POST", "/api/uploads", { kind: "poster" })).status).toBe(400);
  });

  it("admin đổi người bán hoặc gỡ sạp: banner (đã duyệt + chờ duyệt) bị xóa khỏi DB và Storage; gán lại đúng người bán thì giữ", async () => {
    const approve = async () => {
      const a = await submit();
      expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, await seen())).status).toBe(204);
      const p = await submit();
      return { approved: a.path, pending: p.path };
    };
    const files = (x: { approved: string; pending: string }) => [
      store.has(PUBLIC_BUCKET, x.approved), store.has(PUBLIC_BUCKET, thumbPath(x.approved)),
      store.has(PENDING_BUCKET, x.pending), store.has(PENDING_BUCKET, thumbPath(x.pending)),
    ];
    const status = async () => (await db.sql`select banner_status from stalls where id = ${stall}`)[0].banner_status;

    // Gán lại đúng người bán + đổi tên/màu/ô: giữ nguyên.
    const x = await approve();
    expect((await call("admin", "PATCH", `/api/admin/stalls/${stall}`, { sellerEmail: "ban@x.vn", name: "Đổi tên", awningColor: 2, slot: 8 })).status).toBe(200);
    expect(files(x)).toEqual([true, true, true, true]);
    expect(bannerUrl()).toBe(IMG + x.approved);
    expect(await status()).toBe("pending");

    // Đổi sang người bán khác: xóa hết.
    expect((await call("admin", "PATCH", `/api/admin/stalls/${stall}`, { sellerEmail: "moi@x.vn" })).status).toBe(200);
    expect(files(x)).toEqual([false, false, false, false]);
    expect(bannerUrl()).toBeNull();
    expect(await status()).toBe("none");

    // Gỡ sạp: xóa hết.
    await db.sql`update stalls set seller_id = ${SELLER}, seller_email = 'ban@x.vn' where id = ${stall}`;
    const y = await approve();
    expect((await call("admin", "DELETE", `/api/admin/stalls/${stall}`)).status).toBe(204);
    expect(files(y)).toEqual([false, false, false, false]);

    // Server không có Storage: vẫn xóa banner trong DB, không lỗi (job dọn ảnh là chốt chặn cuối).
    const { stall: other } = await seedSellers(db.sql);
    await db.sql`update stalls set banner_path = 'stalls/1/banner/a.webp', banner_status = 'approved' where id = ${other}`;
    expect((await call("admin", "PATCH", `/api/admin/stalls/${other}`, { sellerEmail: null }, noStore)).status).toBe(200);
    expect((await db.sql`select banner_path from stalls where id = ${other}`)[0].banner_path).toBeNull();
  });
});

