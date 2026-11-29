import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { IMAGE_MAX_BYTES, thumbPath } from "../../shared/seller.ts";
import { DEFAULT_SETTINGS } from "../../shared/settings.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";

/** Sân khấu: upload ảnh slide (admin) và lưu slide / nhạc qua PUT /api/admin/settings. */
const ADMIN = "00000000-0000-0000-0000-0000000000a7";
const USER = "00000000-0000-0000-0000-0000000000b7";
type Who = "admin" | "user" | "none";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore;
let base = "", noStore = "";
const servers: Server[] = [];
const H = { none: { "Content-Type": "application/json" } } as unknown as Record<Who, Record<string, string>>;

async function listen(app: express.Express): Promise<string> {
  const s = app.listen(0);
  servers.push(s);
  await new Promise((r) => s.once("listening", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const call = (who: Who, method: string, path: string, body?: unknown, at = base) =>
  fetch(at + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, "https://img.test/"));
  await catalog.start();
  store = new MemoryImageStore();
  const stats = async () => ({ online: 0, visibleAvg: 0 });
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, images: store, stats, limits: { stageUploads: new RateLimiter(3) } });
  apiFallbacks(app);
  base = await listen(app);
  const app2 = express();
  adminApiRoutes(app2, { auth, sql: db.sql, catalog, stats });
  apiFallbacks(app2);
  noStore = await listen(app2);
  H.admin = { ...H.none, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  H.user = { ...H.none, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
afterAll(async () => { for (const s of servers) s.close(); catalog.stop(); await db.drop(); });

describe("POST /api/admin/stage/uploads", () => {
  it("401 / 403 / 503 khi chưa có Storage", async () => {
    expect((await call("none", "POST", "/api/admin/stage/uploads", {})).status).toBe(401);
    expect((await call("user", "POST", "/api/admin/stage/uploads", {})).status).toBe(403);
    expect((await call("user", "POST", "/api/admin/stage/uploads/confirm", { path: "x" })).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/stage/uploads", {}, noStore)).status).toBe(503);
  });

  it("vé → PUT → xác nhận; thiếu file / sai đường dẫn → 400; quá 2 MB → 400 và xóa file; quá nhanh → 429", async () => {
    const r = await call("admin", "POST", "/api/admin/stage/uploads", {});
    expect(r.status).toBe(201);
    const t = await r.json();
    expect(t.path).toMatch(/^stage\/[0-9a-f-]{36}\.webp$/);
    expect(t.uploadUrl).toContain(t.path);
    expect(t.thumbUploadUrl).toContain(thumbPath(t.path));

    expect((await call("admin", "POST", "/api/admin/stage/uploads/confirm", { path: t.path })).status).toBe(400); // chưa PUT
    store.put(PUBLIC_BUCKET, t.path, 5000);
    store.put(PUBLIC_BUCKET, thumbPath(t.path), 900);
    const ok = await call("admin", "POST", "/api/admin/stage/uploads/confirm", { path: t.path });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ path: t.path });

    for (const path of ["stalls/1/menu/0b7a3c1e-1234-4abc-8def-0123456789ab.webp", "stage/../x.webp", "stage/x.webp", 1, null]) {
      expect((await call("admin", "POST", "/api/admin/stage/uploads/confirm", { path })).status).toBe(400);
    }

    const big = (await (await call("admin", "POST", "/api/admin/stage/uploads", {})).json()).path;
    store.put(PUBLIC_BUCKET, big, IMAGE_MAX_BYTES + 1);
    store.put(PUBLIC_BUCKET, thumbPath(big), 900);
    expect((await call("admin", "POST", "/api/admin/stage/uploads/confirm", { path: big })).status).toBe(400);
    expect(store.has(PUBLIC_BUCKET, big)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(big))).toBe(false);

    await call("admin", "POST", "/api/admin/stage/uploads", {}); // lần thứ 3 trong phút (giới hạn test = 3)
    expect((await call("admin", "POST", "/api/admin/stage/uploads", {})).status).toBe(429);
  });
});

describe("PUT /api/admin/settings: sân khấu", () => {
  const IMG = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";
  const url = "https://example.com/nhac.mp3";

  it("401 / 403", async () => {
    expect((await call("none", "PUT", "/api/admin/settings", { stageSlideSeconds: 5 })).status).toBe(401);
    expect((await call("user", "PUT", "/api/admin/settings", { stageSlideSeconds: 5 })).status).toBe(403);
  });

  it("mặc định; lưu slide → catalog công khai có ngay", async () => {
    const g = await (await call("admin", "GET", "/api/admin/settings")).json();
    expect(g.settings.stageSlides).toEqual([]);
    expect(g.settings.stageMusic).toEqual(DEFAULT_SETTINGS.stageMusic);
    const etag = catalog.current.etag;
    const slides = [{ image: IMG, title: "Đấu giá", caption: "iPhone" }, { image: "", title: "Chào mừng", caption: "" }];
    const p = await call("admin", "PUT", "/api/admin/settings", { stageSlides: slides, stageSlideSeconds: 5 });
    expect(p.status).toBe(200);
    expect((await p.json()).settings).toMatchObject({ stageSlides: slides, stageSlideSeconds: 5, gateTheme: "default" });
    expect(catalog.current.catalog.settings.stageSlides).toEqual(slides);
    expect(catalog.current.etag).not.toBe(etag);
  });

  it("nhạc: server đặt startedAt khi bật (bỏ qua giá trị client), giữ khi chỉ đổi âm lượng, null khi tắt", async () => {
    const t0 = Date.now();
    const on = await (await call("admin", "PUT", "/api/admin/settings", {
      stageMusic: { url, playing: true, volume: 0.6, startedAt: "2000-01-01T00:00:00Z" },
    })).json();
    const started = Date.parse(on.settings.stageMusic.startedAt);
    expect(started).toBeGreaterThanOrEqual(t0 - 1000);
    expect(started).toBeLessThanOrEqual(Date.now() + 1000);
    expect(catalog.current.catalog.settings.stageMusic).toEqual(on.settings.stageMusic);

    const vol = await (await call("admin", "PUT", "/api/admin/settings", { stageMusic: { url, playing: true, volume: 0.2 } })).json();
    expect(vol.settings.stageMusic).toEqual({ url, playing: true, volume: 0.2, startedAt: on.settings.stageMusic.startedAt });

    const off = await (await call("admin", "PUT", "/api/admin/settings", { stageMusic: { url, playing: false, volume: 0.2 } })).json();
    expect(off.settings.stageMusic).toEqual({ url, playing: false, volume: 0.2, startedAt: null });
  });

  it("nhạc: nhận link YouTube (lưu dạng chuẩn), từ chối link Zing MP3 / NhacCuaTui", async () => {
    const r = await call("admin", "PUT", "/api/admin/settings", {
      stageMusic: { url: "https://youtu.be/dQw4w9WgXcQ?si=xyz", playing: true, volume: 0.5 },
    });
    expect(r.status).toBe(200);
    const m = (await r.json()).settings.stageMusic;
    expect(m).toMatchObject({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", playing: true, volume: 0.5 });
    expect(catalog.current.catalog.settings.stageMusic).toEqual(m);
    const before = catalog.current.catalog.settings;
    for (const url of ["https://zingmp3.vn/bai-hat/Abc/ZW123.html", "https://www.nhaccuatui.com/bai-hat/abc.xyz.html"]) {
      const bad = await call("admin", "PUT", "/api/admin/settings", { stageMusic: { url, playing: true } });
      expect(bad.status, url).toBe(400);
      expect((await bad.json()).error).toMatch(/YouTube/);
    }
    expect(catalog.current.catalog.settings).toEqual(before);
    await call("admin", "PUT", "/api/admin/settings", { stageMusic: { url: null, playing: false } });
  });

  it("400: slide sai, quá nhiều slide, link nhạc scheme lạ / quá dài, bật khi chưa có link, trường lạ; không ghi gì", async () => {
    const before = catalog.current.catalog.settings;
    for (const body of [
      { stageSlides: [{ image: "stage/x.webp", title: "A" }] },
      { stageSlides: Array(11).fill({ title: "A" }) },
      { stageSlides: [{ title: "A", evil: 1 }] },
      { stageSlideSeconds: 1 },
      { stageMusic: { url: "javascript:alert(1)" } },
      { stageMusic: { url: "https://x.com/" + "a".repeat(500) } },
      { stageMusic: { playing: true } },
      { stageMusic: { url, volume: 2 } },
      { stageMusic: { url }, hack: 1 },
    ]) {
      const r = await call("admin", "PUT", "/api/admin/settings", body);
      expect(r.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(typeof (await r.json()).error).toBe("string");
    }
    expect(catalog.current.catalog.settings).toEqual(before);
  });
});
