import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT } from "jose";
import { apiFallbacks, publicRoutes } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, TEST_DATABASE_URL, type TestDb } from "../test/db.ts";

const ISSUER = "https://t.supabase.co/auth/v1";
const IMG = "https://t.supabase.co/storage/v1/object/public/public-images/";
let db: TestDb, server: Server, base = "", key: CryptoKey, stallId = 0;

beforeAll(async () => {
  db = await createTestDb();
  const rows = await db.sql`insert into stalls (slot, name) values (0, 'SẠP A') returning id`;
  stallId = rows[0].id;
  await db.sql`insert into products (stall_id, name, price, category) values (${stallId}, 'Kẹo', 1000, 'food')`;
  const kp = await generateKeyPair("ES256");
  key = kp.privateKey;
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "k", alg: "ES256" }] });
  const auth = new Auth({ sql: db.sql, jwks, issuer: ISSUER, adminEmails: new Set() });
  const catalog = new CatalogStore(() => loadCatalog(db.sql, IMG));
  await catalog.start();
  const app = express();
  publicRoutes(app, {
    auth, catalog, sql: db.sql,
    config: { supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: IMG },
  });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });

const bearer = async () => "Bearer " + await new SignJWT({ sub: "00000000-0000-0000-0000-000000000009", email: "u@x.vn", app_metadata: { provider: "google", providers: ["google"] } })
  .setProtectedHeader({ alg: "ES256", kid: "k" }).setIssuer(ISSUER).setAudience("authenticated").setExpirationTime("1h").sign(key);

describe("public API", () => {
  it("GET /api/config", async () => {
    const r = await fetch(base + "/api/config");
    expect(await r.json()).toEqual({ supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: IMG });
  });

  it("GET /api/stalls có ETag và trả 304 khi không đổi", async () => {
    const r = await fetch(base + "/api/stalls");
    const body = await r.json();
    expect(body.stalls.map((s: { name: string }) => s.name)).toEqual(["SẠP A"]);
    const etag = r.headers.get("etag")!;
    expect(etag).toBeTruthy();
    const r2 = await fetch(base + "/api/stalls", { headers: { "If-None-Match": etag } });
    expect(r2.status).toBe(304);
    const r3 = await fetch(base + "/api/stalls", { headers: { "If-None-Match": `W/${etag}` } });
    expect(r3.status).toBe(304);
  });

  it("GET /api/stalls/:id", async () => {
    const r = await fetch(`${base}/api/stalls/${stallId}`);
    expect((await r.json()).products[0].name).toBe("Kẹo");
    expect((await fetch(`${base}/api/stalls/999999`)).status).toBe(404);
    expect((await fetch(`${base}/api/stalls/abc`)).status).toBe(400);
    expect((await fetch(`${base}/api/stalls/9999999999`)).status).toBe(400);
    expect((await fetch(`${base}/api/stalls/1e0`)).status).toBe(400);
  });

  it("GET /api/me cần đăng nhập", async () => {
    expect((await fetch(base + "/api/me")).status).toBe(401);
    const r = await fetch(base + "/api/me", { headers: { Authorization: await bearer() } });
    expect(await r.json()).toMatchObject({ email: "u@x.vn", role: "user", stallId: null });
  });

  it("/api/me: email đã gắn tài khoản khác → 409 JSON", async () => {
    const mk = (sub: string) => new SignJWT({ sub, email: "u@x.vn", app_metadata: { provider: "google" } })
      .setProtectedHeader({ alg: "ES256", kid: "k" }).setIssuer(ISSUER).setAudience("authenticated").setExpirationTime("1h").sign(key);
    const r = await fetch(base + "/api/me", { headers: { Authorization: "Bearer " + await mk("00000000-0000-0000-0000-000000000042") } });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/tài khoản khác/);
  });

  it("/api không tồn tại → 404 JSON", async () => {
    const r = await fetch(base + "/api/khong-co");
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "Không tìm thấy" });
  });

  it("/api/me: JWKS timeout → 503 JSON (không phải 401)", async () => {
    const jwks = (async () => { throw new errors.JWKSTimeout(); }) as never;
    const auth = new Auth({ sql: db.sql, jwks, issuer: ISSUER, adminEmails: new Set() });
    const app = express();
    publicRoutes(app, { auth, catalog: { current: { catalog: { stalls: [] }, etag: "x" } } as never, sql: db.sql, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: IMG } });
    apiFallbacks(app);
    const s = app.listen(0);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/api/me`, { headers: { Authorization: await bearer() } });
      expect(r.status).toBe(503);
      expect((await r.json()).error).toMatch(/thử lại sau/);
    } finally { spy.mockRestore(); s.close(); }
  });

  it("lỗi 4xx khác của body-parser giữ nguyên status (charset lạ → 415)", async () => {
    const app = express();
    app.use(express.json());
    app.post("/api/x", (_req, res) => { res.json({ ok: true }); });
    apiFallbacks(app);
    const s = app.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/api/x`, {
        method: "POST", headers: { "Content-Type": "application/json; charset=latin-9" }, body: "{}",
      });
      expect(r.status).toBe(415);
      expect(await r.json()).toEqual({ error: "Yêu cầu không hợp lệ" });
    } finally { s.close(); }
  });

  it("lỗi bất ngờ → 500 JSON", async () => {
    const bad = createTestDbLike();
    await bad.end();
    const app = express();
    publicRoutes(app, { auth: null, catalog: { current: { catalog: { stalls: [] }, etag: "x" } } as never, sql: bad, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: IMG } });
    apiFallbacks(app);
    const s = app.listen(0);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/api/stalls/1`);
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: "Lỗi máy chủ" });
    } finally { spy.mockRestore(); s.close(); }
  });
});

function createTestDbLike() { return postgres(TEST_DATABASE_URL, { max: 1 }); }
