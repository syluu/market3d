import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { auctionApiRoutes, PublicMemo } from "./auctions.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { RateLimiter } from "../rateLimit.ts";
import { AuctionHub } from "../auctions/hub.ts";
import { createLot, scheduleLot } from "../auctions/admin.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";

/** Route công khai của đấu giá: memo ngắn (bỏ khi hub báo đổi) + giới hạn theo IP (DG7). */
const ADMIN = "00000000-0000-0000-0000-00000000a7d1";
const LOT = {
  title: "Loa bluetooth", description: "", images: [], startPrice: 200_000, step: 10_000, reservePrice: null,
  durationSec: 120, extendWindowSec: 30, extendSec: 30,
};

let db: TestDb, hub: AuctionHub, server: Server, base = "";
const t = Date.parse("2026-12-01T13:00:00Z");

beforeAll(async () => {
  db = await createTestDb();
  await db.sql`insert into users (id, email, display_name, role) values (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  hub = new AuctionHub({ sql: db.sql, now: () => t, publish: () => {}, coalesceMs: 0 });
  const app = express();
  auctionApiRoutes(app, {
    auth, sql: db.sql, hub, now: () => t, proxyHops: 1, memoMs: 60_000,
    limits: { catalog: new RateLimiter(3), lot: new RateLimiter(3) },
  });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });
beforeEach(async () => { await hub.idle(); });

// Mỗi test dùng IP riêng (giới hạn 3 lần / phút mỗi IP cho từng route) để không ăn chung lượt.
const get = (path: string, ip: string) => fetch(base + path, { headers: { "X-Forwarded-For": ip } });

async function scheduledLot(title = LOT.title): Promise<number> {
  const l = await createLot(db.sql, { ...LOT, title }, ADMIN);
  await scheduleLot(db.sql, l.id, new Date(t + 3600_000), t);
  return l.id;
}

describe("GET /api/auctions/catalog", () => {
  it("memo: ghi thẳng DB không thấy ngay; hub.changed() → bỏ memo, thấy bản mới", async () => {
    await db.sql`delete from auction_lots`;
    await hub.changed();
    expect((await (await get("/api/auctions/catalog", "203.0.113.1")).json()).upcoming).toEqual([]);
    await scheduledLot("Món A"); // ghi thẳng DB, không qua hub
    expect((await (await get("/api/auctions/catalog", "203.0.113.1")).json()).upcoming).toEqual([]); // còn trong memo
    await hub.changed();
    const fresh = await (await get("/api/auctions/catalog", "203.0.113.1")).json();
    expect(fresh.upcoming.map((l: { title: string }) => l.title)).toEqual(["Món A"]);
  });
});

describe("giới hạn theo IP", () => {
  it("catalog: quá giới hạn → 429 (có Retry-After); IP khác vẫn đọc được", async () => {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await get("/api/auctions/catalog", "203.0.113.2")).status);
    expect(codes).toEqual([200, 200, 200, 429]);
    const r = await get("/api/auctions/catalog", "203.0.113.2");
    expect(r.headers.get("retry-after")).toBe("60");
    expect((await r.json()).error).toMatch(/quá nhanh/);
    expect((await get("/api/auctions/catalog", "198.51.100.9")).status).toBe(200);
  });

  it("chi tiết món: đếm riêng với catalog; món không có vẫn tính lượt (404 rồi 429)", async () => {
    const id = await scheduledLot();
    expect((await get("/api/auctions/catalog", "203.0.113.3")).status).toBe(200);
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await get(`/api/auctions/${id}`, "203.0.113.3")).status);
    expect(codes).toEqual([200, 200, 200]);
    expect((await get("/api/auctions/999999", "203.0.113.3")).status).toBe(429);
    expect((await get("/api/auctions/999999", "198.51.100.10")).status).toBe(404);
  });

  it("IP lấy từ phần tử X-Forwarded-For do proxy ghi (cuối cùng), không phải phần người gọi tự thêm", async () => {
    // Người gọi tự gửi "X-Forwarded-For: giả", proxy nối IP thật vào cuối → vẫn bị đếm theo IP thật.
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await get("/api/auctions/catalog", `10.0.0.${i}, 203.0.113.50`)).status);
    expect(codes.at(-1)).toBe(429);
  });
});

describe("PublicMemo", () => {
  it("giữ trong ttl; hết ttl hoặc đổi generation thì đọc lại; đọc lỗi không giữ; vượt max thì xóa", async () => {
    let now = 0, gen = 0, loads = 0;
    const memo = new PublicMemo<number>(1000, () => gen, () => now, 2);
    const load = () => Promise.resolve(++loads);
    expect(await memo.get("a", load)).toBe(1);
    now = 999;
    expect(await memo.get("a", load)).toBe(1);
    now = 1000;
    expect(await memo.get("a", load)).toBe(2);
    gen++;
    expect(await memo.get("a", load)).toBe(3);
    await expect(memo.get("b", () => Promise.reject(new Error("db")))).rejects.toThrow("db");
    expect(await memo.get("b", load)).toBe(4);
    expect(await memo.get("c", load)).toBe(5); // đủ 2 khóa → xóa hết rồi mới thêm
    expect(await memo.get("a", load)).toBe(6);
  });
});
