import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { aoiSettings } from "../aoiSettings.ts";
import { publicSettings } from "../../shared/settings.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER, type TestSigner } from "../test/jwt.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const USER = "00000000-0000-0000-0000-0000000000b2";
let db: TestDb, server: Server, base = "", signer: TestSigner, catalog: CatalogStore;
let adminH: Record<string, string>, userH: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb();
  signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  await catalog.start();
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 7, visibleAvg: 3.5 }) });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "Content-Type": "application/json" };
  adminH = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  userH = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

describe("/api/admin quyền truy cập", () => {
  it("không token → 401, user thường → 403", async () => {
    expect((await fetch(base + "/api/admin/stalls")).status).toBe(401);
    expect((await call("GET", "/api/admin/stalls", userH)).status).toBe(403);
  });
});

describe("/api/admin/stalls", () => {
  it("tạo → catalog cập nhật ngay; sửa; gỡ", async () => {
    const r = await call("POST", "/api/admin/stalls", adminH, { name: "SẠP MỚI", slot: 30, awningColor: 2 });
    expect(r.status).toBe(201);
    const s = await r.json();
    expect(s).toMatchObject({ code: "A16", name: "SẠP MỚI" });
    expect(catalog.current.catalog.rows).toBe(16);

    const p = await call("PATCH", `/api/admin/stalls/${s.id}`, adminH, { name: "ĐỔI TÊN" });
    expect((await p.json()).name).toBe("ĐỔI TÊN");
    expect(catalog.current.catalog.stalls[0].name).toBe("ĐỔI TÊN");

    const list = await (await call("GET", "/api/admin/stalls", adminH)).json();
    expect(list.stalls).toHaveLength(1);

    expect((await call("DELETE", `/api/admin/stalls/${s.id}`, adminH)).status).toBe(204);
    expect(catalog.current.catalog.stalls).toEqual([]);
  });

  it("400 dữ liệu sai, 404 không có sạp, 409 trùng ô, 400 JSON hỏng", async () => {
    expect((await call("POST", "/api/admin/stalls", adminH, { slot: 1 })).status).toBe(400);
    expect((await call("PATCH", "/api/admin/stalls/999999", adminH, { name: "X" })).status).toBe(404);
    await call("POST", "/api/admin/stalls", adminH, { name: "A", slot: 5 });
    const dup = await call("POST", "/api/admin/stalls", adminH, { name: "B", slot: 5 });
    expect(dup.status).toBe(409);
    expect((await dup.json()).error).toMatch(/Ô này đã có sạp/);
    const bad = await fetch(base + "/api/admin/stalls", { method: "POST", headers: adminH, body: "{" });
    expect(bad.status).toBe(400);
  });
});

describe("/api/admin/stalls: chợ 5 hàng, dài ra / ngắn lại theo từng hàng", () => {
  it("10 sạp vẫn 5 hàng; sạp thứ 11 lấy ô trống nhỏ nhất (A06) → 6 hàng; gỡ → về 5 hàng, không dưới 5", async () => {
    await db.sql`delete from stalls`;
    await catalog.reload();
    expect(catalog.current.catalog.rows).toBe(5);
    const ids: number[] = [];
    for (let i = 0; i < 11; i++) {
      const r = await call("POST", "/api/admin/stalls", adminH, { name: `S${i}` });
      expect(r.status).toBe(201);
      const s = await r.json();
      expect(s.slot).toBe(i);
      ids.push(s.id);
      expect(catalog.current.catalog.rows).toBe(i < 10 ? 5 : 6);
    }
    expect((await (await call("POST", "/api/admin/stalls", adminH, { name: "S11" })).json()).code).toBe("B06");
    expect(catalog.current.catalog.rows).toBe(6);
    // Gỡ một sạp ở giữa: ô đó thành "Cho thuê", sạp mới lấp vào đó, dãy không đổi.
    expect((await call("DELETE", `/api/admin/stalls/${ids[3]}`, adminH)).status).toBe(204);
    expect((await (await call("POST", "/api/admin/stalls", adminH, { name: "LẤP" })).json()).slot).toBe(3);
    // Gỡ hết hai sạp ở hàng 6 → về 5 hàng; gỡ hết → vẫn 5 hàng.
    for (const s of catalog.current.catalog.stalls.filter((x) => x.slot >= 10)) await call("DELETE", `/api/admin/stalls/${s.id}`, adminH);
    expect(catalog.current.catalog.rows).toBe(5);
    for (const s of catalog.current.catalog.stalls) await call("DELETE", `/api/admin/stalls/${s.id}`, adminH);
    expect(catalog.current.catalog.rows).toBe(5);
  });
});

describe("/api/admin/settings", () => {
  it("401 không token, 403 user thường", async () => {
    expect((await fetch(base + "/api/admin/settings")).status).toBe(401);
    expect((await call("GET", "/api/admin/settings", userH)).status).toBe(403);
    expect((await call("PUT", "/api/admin/settings", userH, { gateTheme: "tet" })).status).toBe(403);
  });

  it("mặc định; lưu → GET thấy, catalog công khai có ngay (version đổi), lưu một phần giữ phần còn lại", async () => {
    const g = await (await call("GET", "/api/admin/settings", adminH)).json();
    expect(g.settings).toMatchObject({ gateTheme: "default", gateTitle: "CHỢ 3D" });
    expect(catalog.current.catalog.settings).toEqual(publicSettings(g.settings)); // thư viện nhạc không công khai
    const etag = catalog.current.etag;

    const p = await call("PUT", "/api/admin/settings", adminH, { gateTheme: "tet", gateTitle: "  CHỢ TẾT  " });
    expect(p.status).toBe(200);
    expect((await p.json()).settings).toMatchObject({ gateTheme: "tet", gateTitle: "CHỢ TẾT" });
    expect(catalog.current.catalog.settings).toMatchObject({ gateTheme: "tet", gateTitle: "CHỢ TẾT" });
    expect(catalog.current.etag).not.toBe(etag);

    await call("PUT", "/api/admin/settings", adminH, { gateTheme: "midautumn" });
    expect((await (await call("GET", "/api/admin/settings", adminH)).json()).settings).toMatchObject({ gateTheme: "midautumn", gateTitle: "CHỢ TẾT" });
    const [row] = await db.sql`select updated_by from market_settings where key = 'gate_theme'`;
    expect(row.updated_by).toBe(ADMIN);
  });

  it("400: chủ đề lạ, tên quá dài, NUL, trường lạ, body rỗng; không ghi gì", async () => {
    const before = catalog.current.catalog.settings;
    for (const body of [{ gateTheme: "halloween" }, { gateTitle: "x".repeat(41) }, { gateTitle: "A\u0000B" }, { gateTitle: "OK", hack: 1 }, {}]) {
      const r = await call("PUT", "/api/admin/settings", adminH, body);
      expect(r.status).toBe(400);
      expect(typeof (await r.json()).error).toBe("string");
    }
    expect(catalog.current.catalog.settings).toEqual(before);
  });

  it("giá trị hỏng trong DB (sửa tay) → mặc định, không lỗi", async () => {
    await db.sql`update market_settings set value = '"không-có"'::jsonb where key = 'gate_theme'`;
    expect((await (await call("GET", "/api/admin/settings", adminH)).json()).settings.gateTheme).toBe("default");
    await call("PUT", "/api/admin/settings", adminH, { gateTheme: "default", gateTitle: "CHỢ 3D" });
  });
});

describe("/api/admin/users", () => {
  it("liệt kê, cấp admin, không tự khóa mình", async () => {
    await call("GET", "/api/admin/stalls", userH); // tạo user khach@x.vn
    const list = await (await call("GET", "/api/admin/users?q=khach", adminH)).json();
    expect(list.users.map((u: { email: string }) => u.email)).toEqual(["khach@x.vn"]);
    const up = await call("PATCH", `/api/admin/users/${USER}`, adminH, { role: "admin" });
    expect((await up.json()).role).toBe("admin");
    await call("PATCH", `/api/admin/users/${USER}`, adminH, { role: "user" });
    expect((await call("PATCH", `/api/admin/users/${ADMIN}`, adminH, { disabled: true })).status).toBe(400);
    expect((await call("PATCH", "/api/admin/users/abc", adminH, { disabled: true })).status).toBe(400);
  });
});

describe("/api/admin/aoi", () => {
  it("đọc và đổi cấu hình AOI", async () => {
    const g = await (await call("GET", "/api/admin/aoi", adminH)).json();
    expect(g).toMatchObject({ online: 7, visibleAvg: 3.5, settings: { enabled: aoiSettings.enabled } });
    const p = await call("POST", "/api/admin/aoi", adminH, { enabled: false, max: 60 });
    expect((await p.json()).settings).toMatchObject({ enabled: false, max: 60 });
    expect(aoiSettings.enabled).toBe(false);
    expect((await call("POST", "/api/admin/aoi", adminH, { max: 9999 })).status).toBe(400);
    await call("POST", "/api/admin/aoi", adminH, { enabled: true, max: 30 });
  });
});

describe("/api/admin/settings: phiên bản (hai admin sửa cùng lúc)", () => {
  it("GET trả versions; PUT kèm _versions cũ → 409, không ghi; đúng phiên bản → lưu, trả phiên bản mới; không gửi → không kiểm tra", async () => {
    const g = await (await call("GET", "/api/admin/settings", adminH)).json();
    expect(typeof g.versions.announcements).toBe("string");
    const v0 = g.versions.stageSlideSeconds as string;

    const a = await call("PUT", "/api/admin/settings", adminH, { stageSlideSeconds: 11, _versions: { stageSlideSeconds: v0 } });
    expect(a.status).toBe(200);
    const v1 = (await a.json()).versions.stageSlideSeconds as string;
    expect(v1).not.toBe(v0);

    // Admin thứ hai còn giữ phiên bản cũ.
    const b = await call("PUT", "/api/admin/settings", adminH, { stageSlideSeconds: 20, _versions: { stageSlideSeconds: v0 } });
    expect(b.status).toBe(409);
    expect((await b.json()).error).toBe("Người khác vừa sửa cài đặt này — hãy tải lại.");
    expect((await (await call("GET", "/api/admin/settings", adminH)).json()).settings.stageSlideSeconds).toBe(11);

    // Phiên bản của khóa khác không liên quan; giá trị phiên bản hỏng bị bỏ qua.
    expect((await call("PUT", "/api/admin/settings", adminH, { stageSlideSeconds: 12, _versions: { stageSlideSeconds: v1, gateTitle: "1" } })).status).toBe(200);
    expect((await call("PUT", "/api/admin/settings", adminH, { stageSlideSeconds: 13, _versions: { stageSlideSeconds: "abc" } })).status).toBe(200);
    expect((await call("PUT", "/api/admin/settings", adminH, { stageSlideSeconds: 14 })).status).toBe(200);
  });

  it("webhook Google Chat, đèn / nhạc / video sân khấu, cộng tác viên: lưu kèm phiên bản cũ → 409, giá trị người kia giữ nguyên", async () => {
    const hook = (n: number) => `https://chat.googleapis.com/v1/spaces/AAA${n}/messages?key=k&token=t${n}`;
    const music = (volume: number) => ({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", playing: false, volume });
    const cases: [string, unknown, unknown][] = [
      ["auctionWebhook", hook(1), hook(2)],
      ["auctionPublicWebhook", hook(7), hook(8)],
      ["auctionPublicNotify", true, false],
      ["marketWebhook", hook(3), null],
      ["donationWebhook", hook(5), hook(6)],
      ["sellerWebhooks", false, true],
      ["stageLights", false, true],
      ["stageVideo", true, false],
      ["stageMusic", music(0.5), music(0.8)],
      ["collaborators", ["ctv@x.vn"], []],
    ];
    for (const [key, first, second] of cases) {
      const v0 = (await (await call("GET", "/api/admin/settings", adminH)).json()).versions[key] as string;
      expect(typeof v0, key).toBe("string");
      // Admin A lưu với phiên bản vừa tải → được, phiên bản đổi.
      const a = await call("PUT", "/api/admin/settings", adminH, { [key]: first, _versions: { [key]: v0 } });
      expect(a.status, key).toBe(200);
      const after = await a.json();
      expect(after.versions[key], key).not.toBe(v0);
      // Admin B còn giữ phiên bản lúc tải trang → 409, không ghi.
      const b = await call("PUT", "/api/admin/settings", adminH, { [key]: second, _versions: { [key]: v0 } });
      expect(b.status, key).toBe(409);
      expect((await b.json()).error).toBe("Người khác vừa sửa cài đặt này — hãy tải lại.");
      const now = (await (await call("GET", "/api/admin/settings", adminH)).json()).settings[key];
      expect(now, key).toEqual(after.settings[key]);
      // Tải lại (phiên bản mới) thì lưu được.
      expect((await call("PUT", "/api/admin/settings", adminH, { [key]: second, _versions: { [key]: after.versions[key] } })).status, key).toBe(200);
    }
  });
});

describe("/api/admin/pending-counts và nhật ký", () => {
  it("đếm việc đang chờ", async () => {
    const r = await call("GET", "/api/admin/pending-counts", adminH);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ banners: 0, rentals: 0, donations: 0, orders: 0, auctions: 0 });
    expect((await call("GET", "/api/admin/pending-counts", userH)).status).toBe(403);
  });

  it("thao tác ghi thành công vào nhật ký (kèm người làm); lỗi thì không; lọc theo thao tác và người làm", async () => {
    const s = await (await call("POST", "/api/admin/stalls", adminH, { name: "NHẬT KÝ", slot: 40 })).json();
    await call("PATCH", `/api/admin/stalls/${s.id}`, adminH, { name: "NHẬT KÝ 2" });
    expect((await call("PATCH", `/api/admin/stalls/${s.id}`, adminH, { name: "" })).status).toBe(400);
    await call("PUT", "/api/admin/settings", adminH, { gateTitle: "CHỢ NHẬT KÝ", marketWebhook: null });
    await call("DELETE", `/api/admin/stalls/${s.id}`, adminH);
    const actions = async () => (await (await call("GET", "/api/admin/audit", adminH)).json()).entries.map((e: { action: string }) => e.action);
    await vi.waitFor(async () => expect(await actions()).toEqual(expect.arrayContaining(["stall.create", "stall.update", "settings.update", "stall.remove"])));
    const all = (await (await call("GET", "/api/admin/audit", adminH)).json());
    expect(all.entries.filter((e: { action: string; target: string }) => e.action === "stall.update" && e.target.includes("NHẬT KÝ"))).toHaveLength(1);
    expect(all.entries[0]).toMatchObject({ action: "stall.remove", actor: "boss@x.vn", target: "A21 · NHẬT KÝ 2" });
    const set = all.entries.find((e: { action: string }) => e.action === "settings.update");
    expect(set.detail).toMatchObject({ keys: ["gateTitle", "marketWebhook"], values: { gateTitle: "CHỢ NHẬT KÝ", marketWebhook: null } });
    expect(all.actions).toEqual(expect.arrayContaining(["stall.create", "stall.remove"]));

    const only = await (await call("GET", "/api/admin/audit?action=stall.", adminH)).json();
    expect(only.entries.every((e: { action: string }) => e.action.startsWith("stall."))).toBe(true);
    expect((await (await call("GET", "/api/admin/audit?actor=khong-co", adminH)).json()).entries).toEqual([]);
    expect((await call("GET", "/api/admin/audit", userH)).status).toBe(403);
  });
});
