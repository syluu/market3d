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
import { STAGE_AUDIO_MAX_BYTES, STAGE_TRACKS_MAX } from "../../shared/stageAudio.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";

/** Sân khấu: upload ảnh slide (admin) và lưu slide / nhạc qua PUT /api/admin/settings. */
const ADMIN = "00000000-0000-0000-0000-0000000000a7";
const USER = "00000000-0000-0000-0000-0000000000b7";
type Who = "admin" | "user" | "none";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore;
let base = "", noStore = "", strict = "";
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
  adminApiRoutes(app, { auth, sql: db.sql, catalog, images: store, stats, limits: { stageUploads: new RateLimiter(3), stageAudioUploads: new RateLimiter(100) } });
  apiFallbacks(app);
  base = await listen(app);
  const app2 = express();
  adminApiRoutes(app2, { auth, sql: db.sql, catalog, stats });
  apiFallbacks(app2);
  noStore = await listen(app2);
  const app3 = express();
  adminApiRoutes(app3, { auth, sql: db.sql, catalog, images: store, stats, limits: { stageAudioUploads: new RateLimiter(1) } });
  apiFallbacks(app3);
  strict = await listen(app3);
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

describe("Thư viện nhạc: POST /api/admin/stage/audio/uploads (+ /confirm)", () => {
  const ID3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0x21, 0, 0, 0, 0, 0, 0]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const mp3 = { name: "Lạc_Trôi.mp3", size: 3_000_000, type: "audio/mpeg" };
  const ticket = async (body: unknown = mp3) => {
    const r = await call("admin", "POST", "/api/admin/stage/audio/uploads", body);
    expect(r.status).toBe(201);
    return r.json() as Promise<{ path: string; uploadUrl: string; contentType: string }>;
  };
  const confirm = (body: unknown) => call("admin", "POST", "/api/admin/stage/audio/uploads/confirm", body);
  const tracks = async () => (await (await call("admin", "GET", "/api/admin/settings")).json()).settings.stageTracks;

  it("401 / 403 / 503 khi chưa có Storage; 429 khi quá nhanh", async () => {
    expect((await call("none", "POST", "/api/admin/stage/audio/uploads", mp3)).status).toBe(401);
    expect((await call("user", "POST", "/api/admin/stage/audio/uploads", mp3)).status).toBe(403);
    expect((await call("user", "POST", "/api/admin/stage/audio/uploads/confirm", { path: "x" })).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/stage/audio/uploads", mp3, noStore)).status).toBe(503);
    expect((await call("admin", "POST", "/api/admin/stage/audio/uploads", mp3, strict)).status).toBe(201);
    expect((await call("admin", "POST", "/api/admin/stage/audio/uploads", mp3, strict)).status).toBe(429);
  });

  it("xin vé: kiểm tra tên / kiểu / cỡ (quá 20 MB → 413); vé trỏ tới stage-audio/{uuid}.{đuôi} kèm MIME chuẩn", async () => {
    for (const body of [{}, { ...mp3, name: "" }, { ...mp3, name: "a.flac" }, { ...mp3, name: "a.mp3", type: "image/png" }, { ...mp3, size: 0 },
      { ...mp3, size: "1" }, { ...mp3, name: "a.exe", type: "" }, { ...mp3, type: 5 }, null]) {
      const r = await call("admin", "POST", "/api/admin/stage/audio/uploads", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(typeof (await r.json()).error).toBe("string");
    }
    const big = await call("admin", "POST", "/api/admin/stage/audio/uploads", { ...mp3, size: STAGE_AUDIO_MAX_BYTES + 1 });
    expect(big.status).toBe(413);
    expect((await big.json()).error).toMatch(/20 MB/);
    const t = await ticket();
    expect(t.path).toMatch(/^stage-audio\/[0-9a-f-]{36}\.mp3$/);
    expect(t.uploadUrl).toContain(t.path);
    expect(t.contentType).toBe("audio/mpeg");
    const m4a = await ticket({ name: "a.m4a", size: 10, type: "audio/x-m4a" });
    expect(m4a.path).toMatch(/\.m4a$/);
    expect(m4a.contentType).toBe("audio/mp4");
    expect((await ticket({ name: "b.wav", size: 10, type: "" })).contentType).toBe("audio/wav");
    // Luật upload ký cho kho S3/MinIO: đúng MIME chuẩn của vé, tối đa 20 MB.
    expect(store.rules.get(`${PUBLIC_BUCKET}/${m4a.path}`)).toEqual({ maxBytes: STAGE_AUDIO_MAX_BYTES, contentType: "audio/mp4" });
  });

  it("xác nhận: chưa PUT → 400; không phải file nhạc → 400 và xóa; quá 20 MB → 413 và xóa; đúng → vào thư viện (không công khai)", async () => {
    const etag = catalog.current.etag;
    const t = await ticket();
    expect((await confirm({ path: t.path })).status).toBe(400);
    for (const path of ["stage-audio/x.mp3", `stage/${t.path.slice(12)}`, 1, null]) expect((await confirm({ path })).status).toBe(400);

    store.put(PUBLIC_BUCKET, t.path, 5000, new Date(), PNG);
    expect((await confirm({ path: t.path })).status).toBe(400);
    expect(store.has(PUBLIC_BUCKET, t.path)).toBe(false);

    const t2 = await ticket();
    store.put(PUBLIC_BUCKET, t2.path, STAGE_AUDIO_MAX_BYTES + 1, new Date(), ID3);
    expect((await confirm({ path: t2.path })).status).toBe(413);
    expect(store.has(PUBLIC_BUCKET, t2.path)).toBe(false);

    const t3 = await ticket();
    store.put(PUBLIC_BUCKET, t3.path, 3_000_000, new Date(), ID3);
    const ok = await confirm({ path: t3.path, title: "  Lạc   Trôi ", durationSec: 233.456 });
    expect(ok.status).toBe(200);
    const track = { path: t3.path, title: "Lạc Trôi", size: 3_000_000, durationSec: 233.5 };
    const okBody = await ok.json();
    expect(okBody).toEqual({ track, tracks: [track], versions: { stageTracks: expect.stringMatching(/^\d+$/) } });
    expect(await tracks()).toEqual([track]);
    // Phiên bản trả về là phiên bản hiện tại: đổi tên bài kèm phiên bản này → lưu được (không 409 nhầm).
    const renamed = await call("admin", "PUT", "/api/admin/settings", { stageTracks: [{ ...track, title: "Lạc Trôi (remix)" }], _versions: okBody.versions });
    expect(renamed.status).toBe(200);
    await call("admin", "PUT", "/api/admin/settings", { stageTracks: [track] });
    // Xác nhận lại cùng file: không thêm lần nữa.
    expect((await (await confirm({ path: t3.path })).json()).tracks).toEqual([track]);
    // Storage không đọc được vài byte đầu (readStart null) → vẫn nhận (bucket đã chỉ nhận MIME âm thanh); không tên → "Bài hát".
    const t4 = await ticket();
    store.put(PUBLIC_BUCKET, t4.path, 10);
    expect((await (await confirm({ path: t4.path })).json()).track).toEqual({ path: t4.path, title: "Bài hát", size: 10 });
    // Thư viện không nằm trong catalog công khai → người trong chợ không tải lại catalog.
    expect(catalog.current.catalog.settings).not.toHaveProperty("stageTracks");
    expect(catalog.current.etag).toBe(etag);
  });

  it("thư viện đủ 20 bài → xin vé / xác nhận đều 400", async () => {
    const before = await tracks();
    const full = Array.from({ length: STAGE_TRACKS_MAX }, (_, i) => ({
      path: `stage-audio/${String(i).padStart(8, "0")}-1234-4abc-8def-0123456789ab.mp3`, title: `Bài ${i}`, size: 1,
    }));
    await db.sql`insert into market_settings (key, value) values ('stage_tracks', ${db.sql.json(full)})
      on conflict (key) do update set value = excluded.value`;
    expect((await call("admin", "POST", "/api/admin/stage/audio/uploads", mp3)).status).toBe(400);
    const path = "stage-audio/9b7a3c1e-1234-4abc-8def-0123456789ab.mp3";
    store.put(PUBLIC_BUCKET, path, 10, new Date(), ID3);
    expect((await confirm({ path })).status).toBe(400);
    expect(store.has(PUBLIC_BUCKET, path)).toBe(false);
    await db.sql`update market_settings set value = ${db.sql.json(before)} where key = 'stage_tracks'`;
  });

  it("hai bài xác nhận cùng lúc → cả hai vào thư viện (không bài nào ghi đè mất bài kia)", async () => {
    const before = await tracks();
    const [t1, t2] = [await ticket(), await ticket()];
    store.put(PUBLIC_BUCKET, t1.path, 10, new Date(), ID3);
    store.put(PUBLIC_BUCKET, t2.path, 10, new Date(), ID3);
    const rs = await Promise.all([confirm({ path: t1.path, title: "Một" }), confirm({ path: t2.path, title: "Hai" })]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    const paths = (await tracks()).map((t: { path: string }) => t.path);
    expect(paths).toEqual(expect.arrayContaining([t1.path, t2.path]));
    expect(paths).toHaveLength(before.length + 2);
    await db.sql`update market_settings set value = ${db.sql.json(before)} where key = 'stage_tracks'`;
  });

  it("PUT /settings: đổi tên / xóa bài; không thêm bài lạ; phát bài trong thư viện; xóa bài đang chọn phải tắt nhạc cùng lúc", async () => {
    const [a, b] = await tracks();
    expect(a && b).toBeTruthy();
    const put = (body: unknown) => call("admin", "PUT", "/api/admin/settings", body);

    const renamed = await put({ stageTracks: [{ ...b, size: 1 }, { ...a, title: "Tên mới" }] });
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).settings.stageTracks).toEqual([b, { ...a, title: "Tên mới" }]); // cỡ file giữ theo server

    const strange = { path: "stage-audio/8b7a3c1e-1234-4abc-8def-0123456789ab.mp3", title: "Lạ", size: 1 };
    expect((await put({ stageTracks: [a, strange] })).status).toBe(400);
    expect((await put({ stageMusic: { url: strange.path, playing: true } })).status).toBe(400);

    const on = await put({ stageMusic: { url: a.path, playing: true, volume: 0.7 } });
    expect(on.status).toBe(200);
    expect(catalog.current.catalog.settings.stageMusic).toMatchObject({ url: a.path, playing: true, volume: 0.7 });

    const blocked = await put({ stageTracks: [b] });
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error).toMatch(/thư viện/);
    expect(await tracks()).toHaveLength(2);

    const del = await put({ stageTracks: [b], stageMusic: { url: null, playing: false, volume: 0.7 } });
    expect(del.status).toBe(200);
    expect((await del.json()).settings).toMatchObject({ stageTracks: [b], stageMusic: { url: null, playing: false } });
  });
});
