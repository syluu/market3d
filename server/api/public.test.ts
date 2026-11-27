import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { publicRoutes } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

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
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });

const bearer = async () => "Bearer " + await new SignJWT({ sub: "00000000-0000-0000-0000-000000000009", email: "u@x.vn" })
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
  });

  it("GET /api/stalls/:id", async () => {
    const r = await fetch(`${base}/api/stalls/${stallId}`);
    expect((await r.json()).products[0].name).toBe("Kẹo");
    expect((await fetch(`${base}/api/stalls/999999`)).status).toBe(404);
    expect((await fetch(`${base}/api/stalls/abc`)).status).toBe(400);
  });

  it("GET /api/me cần đăng nhập", async () => {
    expect((await fetch(base + "/api/me")).status).toBe(401);
    const r = await fetch(base + "/api/me", { headers: { Authorization: await bearer() } });
    expect(await r.json()).toMatchObject({ email: "u@x.vn", role: "user", stallId: null });
  });
});
