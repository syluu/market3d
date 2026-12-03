import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks, publicRoutes } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";

/** Cộng tác viên: email trong cài đặt collaborators vào /api/admin như admin, trừ Cài đặt chung, AOI, cộng tác viên, đổi vai trò. */
const ADMIN = "00000000-0000-0000-0000-0000000000c1";
const COLLAB = "00000000-0000-0000-0000-0000000000c2";
const USER = "00000000-0000-0000-0000-0000000000c3";
type Who = "admin" | "collab" | "user";
let db: TestDb, catalog: CatalogStore, server: Server, base = "";
const H = {} as Record<Who, Record<string, string>>;
const call = (who: Who, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, "https://img.test/"));
  await catalog.start();
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  publicRoutes(app, { auth, sql: db.sql, catalog, config: { supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: "" } });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "Content-Type": "application/json" };
  H.admin = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  H.collab = { ...json, Authorization: "Bearer " + await signer.token(COLLAB, "Ctv@X.vn") };
  H.user = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

describe("cộng tác viên", () => {
  it("chưa có trong danh sách → 403; admin thêm email (chữ hoa được chuẩn hóa) → vào được", async () => {
    expect((await call("collab", "GET", "/api/admin/stalls")).status).toBe(403);
    const r = await call("admin", "PUT", "/api/admin/settings", { collaborators: ["CTV@x.vn", "ctv@x.vn"] });
    expect(r.status).toBe(200);
    expect((await r.json()).settings.collaborators).toEqual(["ctv@x.vn"]);
    expect((await call("collab", "GET", "/api/admin/stalls")).status).toBe(200);
    expect((await call("user", "GET", "/api/admin/stalls")).status).toBe(403);
    const me = await (await call("collab", "GET", "/api/me")).json();
    expect(me).toMatchObject({ role: "user", staff: "collab" });
    expect(await (await call("admin", "GET", "/api/me")).json()).toMatchObject({ staff: "admin" });
    expect(await (await call("user", "GET", "/api/me")).json()).toMatchObject({ staff: null });
  });

  it("được sửa sân khấu / thông báo; không sửa được cài đặt chung, AOI, danh sách cộng tác viên; không thấy danh sách", async () => {
    const g = await (await call("collab", "GET", "/api/admin/settings")).json();
    expect(g.settings.collaborators).toBeUndefined();
    expect(g.settings.stageSlides).toEqual([]);
    expect((await call("collab", "PUT", "/api/admin/settings", { announcements: { items: [], seconds: 10 } })).status).toBe(200);
    expect((await call("collab", "PUT", "/api/admin/settings", { stageSlideSeconds: 12 })).status).toBe(200);
    for (const body of [{ gateTitle: "CHỢ CTV" }, { collaborators: [] }, { showPerf: false }, { stageSlideSeconds: 9, gateTitle: "X" }]) {
      expect((await call("collab", "PUT", "/api/admin/settings", body)).status).toBe(403);
    }
    expect((await call("collab", "GET", "/api/admin/aoi")).status).toBe(403);
    expect((await call("admin", "GET", "/api/admin/aoi")).status).toBe(200);
  });

  it("không đổi vai trò, không khóa được admin; khóa được người dùng thường", async () => {
    await call("user", "GET", "/api/me"); // tạo tài khoản
    expect((await call("collab", "PATCH", `/api/admin/users/${USER}`, { role: "admin" })).status).toBe(403);
    expect((await call("collab", "PATCH", `/api/admin/users/${ADMIN}`, { disabled: true })).status).toBe(403);
    expect((await call("collab", "PATCH", `/api/admin/users/${USER}`, { disabled: true })).status).toBe(200);
    expect((await call("admin", "PATCH", `/api/admin/users/${USER}`, { disabled: false })).status).toBe(200);
  });

  it("sạp: sửa tên được; đổi người bán và gỡ sạp chỉ admin; đếm việc chờ được, nhật ký không xem được", async () => {
    const s = await (await call("admin", "POST", "/api/admin/stalls", { name: "SẠP CTV", slot: 3, sellerEmail: "ban@x.vn" })).json();
    expect((await call("collab", "PATCH", `/api/admin/stalls/${s.id}`, { name: "CTV ĐỔI TÊN", sellerEmail: "ban@x.vn" })).status).toBe(200);
    const change = await call("collab", "PATCH", `/api/admin/stalls/${s.id}`, { sellerEmail: "khac@x.vn" });
    expect(change.status).toBe(403);
    expect((await change.json()).error).toMatch(/Chỉ admin/);
    expect((await call("collab", "DELETE", `/api/admin/stalls/${s.id}`)).status).toBe(403);
    const list = await (await call("collab", "GET", "/api/admin/stalls")).json();
    expect(list.stalls.find((x: { id: number }) => x.id === s.id)).toMatchObject({ name: "CTV ĐỔI TÊN", sellerEmail: "ban@x.vn", openOrders: 0 });
    expect((await call("collab", "GET", "/api/admin/pending-counts")).status).toBe(200);
    expect((await call("collab", "GET", "/api/admin/audit")).status).toBe(403);
    // Nhật ký ghi đúng người làm.
    await vi.waitFor(async () => {
      const a = await (await call("admin", "GET", "/api/admin/audit?actor=ctv@")).json();
      expect(a.entries.map((e: { action: string; target: string }) => [e.action, e.target])).toContainEqual(["stall.update", "B02 · CTV ĐỔI TÊN"]);
    });
    expect((await call("admin", "PATCH", `/api/admin/stalls/${s.id}`, { sellerEmail: "khac@x.vn" })).status).toBe(200);
    expect((await call("admin", "DELETE", `/api/admin/stalls/${s.id}`)).status).toBe(204);
  });

  it("admin bỏ email → mất quyền ngay ở lần gọi sau", async () => {
    await call("admin", "PUT", "/api/admin/settings", { collaborators: [] });
    expect((await call("collab", "GET", "/api/admin/stalls")).status).toBe(403);
    expect(await (await call("collab", "GET", "/api/me")).json()).toMatchObject({ staff: null });
  });
});
