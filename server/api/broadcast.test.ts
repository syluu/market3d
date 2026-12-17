import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { RateLimiter } from "../rateLimit.ts";
import type { ShoutMsg } from "../../shared/shout.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000d1";
const COLLAB = "00000000-0000-0000-0000-0000000000d2";
const USER = "00000000-0000-0000-0000-0000000000d3";
type Who = "admin" | "collab" | "user" | "none";
let db: TestDb, catalog: CatalogStore, server: Server, base = "";
let clock = 1_000_000;
const sent: ShoutMsg[] = [];
const H = {} as Record<Who, Record<string, string>>;
const send = (who: Who, body: unknown) =>
  fetch(base + "/api/admin/broadcast", { method: "POST", headers: H[who], body: JSON.stringify(body) });
const ok = { title: "Đấu giá bắt đầu", body: "Vào xem ngay", url: "/auctions" };

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  await catalog.start();
  const app = express();
  adminApiRoutes(app, {
    auth, sql: db.sql, catalog, stats: async () => ({ online: 7, visibleAvg: 0 }), auctionViewers: () => 3,
    onShout: (m) => { sent.push(m); }, now: () => clock,
    limits: { shout: new RateLimiter(1, 10_000, () => clock) },
  });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "Content-Type": "application/json" };
  H.none = json;
  H.admin = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  H.collab = { ...json, Authorization: "Bearer " + await signer.token(COLLAB, "ctv@x.vn") };
  H.user = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
  const r = await fetch(base + "/api/admin/settings", { method: "PUT", headers: H.admin, body: JSON.stringify({ collaborators: ["ctv@x.vn"] }) });
  expect(r.status).toBe(200);
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

describe("POST /api/admin/broadcast", () => {
  it("không token 401, user thường 403; không gửi gì", async () => {
    expect((await send("none", ok)).status).toBe(401);
    expect((await send("user", ok)).status).toBe(403);
    expect(sent.length).toBe(0);
  });

  it("admin gửi → 200 { shout, online: 7, auction: 3 }, onShout nhận đúng tin, có dòng nhật ký", async () => {
    const r = await send("admin", ok);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.online).toBe(7);
    expect(j.auction).toBe(3);
    expect(j.shout).toMatchObject({ ...ok, at: clock });
    expect(typeof j.shout.id).toBe("string");
    expect(sent).toEqual([j.shout]);
    const rows = await db.sql`select target, detail from admin_audit where action = 'broadcast.send'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].target).toBe(ok.title);
    expect(rows[0].detail).toMatchObject({ body: ok.body, url: ok.url });
  });

  it("cộng tác viên gửi được", async () => {
    clock += 10_000;
    expect((await send("collab", ok)).status).toBe(200);
  });

  it("gửi lần hai trong 10 giây → 429; sau 10 giây gửi lại được", async () => {
    clock += 10_000;
    expect((await send("admin", ok)).status).toBe(200);
    clock += 5_000;
    const r = await send("admin", ok);
    expect(r.status).toBe(429);
    expect((await r.json()).error).toBe("Vừa gửi một thông báo, đợi 10 giây rồi gửi tiếp");
    clock += 5_000;
    expect((await send("admin", ok)).status).toBe(200);
  });

  it("400 (tiêu đề rỗng, link javascript:) không tính vào giới hạn", async () => {
    clock += 10_000;
    expect((await send("admin", { ...ok, title: "" })).status).toBe(400);
    expect((await send("admin", { ...ok, url: "javascript:alert(1)" })).status).toBe(400);
    expect((await send("admin", ok)).status).toBe(200);
  });
});
