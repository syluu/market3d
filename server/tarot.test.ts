import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tarotApiRoutes, vnDay } from "./tarot.ts";
import { adminApiRoutes } from "./api/admin.ts";
import { apiFallbacks } from "./api/public.ts";
import { Auth } from "./auth.ts";
import { CatalogStore, loadCatalog } from "./catalog.ts";
import { createTestDb, type TestDb } from "./test/db.ts";
import { createTestSigner, TEST_ISSUER } from "./test/jwt.ts";
import { saveSettings } from "./settings.ts";
import { RateLimiter } from "./rateLimit.ts";

type Who = "an" | "binh" | "admin" | "none";
const REPLY = { past: "Bạn đã mạnh dạn bắt đầu.", present: "Lúc này nên lắng lại.", future: "Niềm vui đang tới.", advice: "Cứ tin mình." };
let db: TestDb, server: Server, base = "", catalog: CatalogStore;
const H = { none: { "Content-Type": "application/json" } } as unknown as Record<Who, Record<string, string>>;
/** Các lần server gọi OpenRouter; `answer` quyết định model trả lời gì. */
const calls: { url: string; auth: string; body: { model: string; messages: { role: string; content: string }[] } }[] = [];
let answer: () => Response = () => Response.json({ choices: [{ message: { content: JSON.stringify(REPLY) } }] });
/** Giờ server thấy (test đổi ngày). */
let clock = Date.UTC(2026, 11, 9, 3); // 10:00 giờ Việt Nam
const call = (who: Who, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
const ask = (who: Who, body: unknown = { topic: "work", question: "Có nên đổi nhóm?", cards: [0, 9, 19] }) => call(who, "POST", "/api/tarot/reading", body);

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  const fakeFetch = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: String((init.headers as Record<string, string>).Authorization), body: JSON.parse(String(init.body)) });
    return answer();
  };
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  tarotApiRoutes(app, { auth, sql: db.sql, apiKey: "sk-test", fetch: fakeFetch, now: () => clock, perMinute: new RateLimiter(1000) });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  H.an = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000e1", "an@x.vn", { full_name: "An" }) };
  H.binh = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000e2", "binh@x.vn", { full_name: "Bình" }) };
  H.admin = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000e3", "boss@x.vn", { full_name: "Boss" }) };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });
beforeEach(async () => {
  calls.length = 0;
  answer = () => Response.json({ choices: [{ message: { content: JSON.stringify(REPLY) } }] });
  await db.sql`delete from tarot_ai_usage`;
  await saveSettings(db.sql, { tarotAi: true, tarotAiModel: "anthropic/claude-haiku-5.5", tarotAiLimit: { perUser: 3, perDay: 5 } }, null);
});

describe("POST /api/tarot/reading", () => {
  it("gọi OpenRouter bằng khóa của server, model trong cài đặt; trả lời giải 3 lá", async () => {
    const r = await ask("an");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ lines: [REPLY.past, REPLY.present, REPLY.future], advice: REPLY.advice, left: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0].auth).toBe("Bearer sk-test");
    expect(calls[0].body.model).toBe("anthropic/claude-haiku-5.5");
    expect(calls[0].body).toMatchObject({ reasoning: { effort: "low", exclude: true }, response_format: { type: "json_object" } });
    expect(calls[0].body.messages[1].content).toContain("<cau_hoi>Có nên đổi nhóm?</cau_hoi>");
    // Tên lấy từ tài khoản đăng nhập, không từ body.
    expect(calls[0].body.messages[1].content).toContain("<ten_khach>An</ten_khach>");
  });

  it("cần đăng nhập; tắt trong Cài đặt → 503, không gọi model; yêu cầu sai → 400", async () => {
    expect((await ask("none")).status).toBe(401);
    await saveSettings(db.sql, { tarotAi: false }, null);
    expect((await ask("an")).status).toBe(503);
    await saveSettings(db.sql, { tarotAi: true }, null);
    expect((await ask("an", { topic: "work", cards: [1, 1, 2] })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("model lỗi / trả sai định dạng → 502 và không mất lượt", async () => {
    answer = () => Response.json({ error: { message: "No credits" } }, { status: 402 });
    expect((await ask("binh")).status).toBe(502);
    answer = () => Response.json({ choices: [{ message: { content: "Xin chào!" } }] });
    expect((await ask("binh")).status).toBe(502);
    expect(await (await call("binh", "GET", "/api/tarot/quota")).json()).toEqual({ left: 3, perUser: 3 });
  });

  it("giới hạn theo Cài đặt: hết lượt mỗi người, trần cả chợ, sang ngày mới đếm lại; số lượt còn lại", async () => {
    const quota = async (who: Who) => (await call(who, "GET", "/api/tarot/quota")).json();
    expect(await quota("an")).toEqual({ left: 3, perUser: 3 });
    for (const left of [2, 1, 0]) expect((await (await ask("an")).json()).left).toBe(left);
    const r = await ask("an");
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatch(/hết 3 lượt/);
    expect(await quota("an")).toEqual({ left: 0, perUser: 3 });
    // Cả chợ trần 5: An đã dùng 3, Bình dùng 2 → chạm trần, Bình còn lượt riêng nhưng bị chặn
    expect((await ask("binh")).status).toBe(200);
    expect((await ask("binh")).status).toBe(200);
    const full = await ask("binh");
    expect(full.status).toBe(429);
    expect((await full.json()).error).toMatch(/quá nhiều người/);
    expect(await quota("binh")).toEqual({ left: 0, perUser: 3 });
    // Admin nâng giới hạn → dùng tiếp ngay
    await saveSettings(db.sql, { tarotAiLimit: { perUser: 4, perDay: 100 } }, null);
    expect((await (await ask("an")).json()).left).toBe(0);
    // Sang ngày mới (giờ Việt Nam) thì đếm lại; số đếm nằm trong DB nên khởi động lại server không mất
    const today = vnDay(clock);
    clock += 24 * 3_600_000;
    expect(vnDay(clock)).not.toBe(today);
    expect(await quota("an")).toEqual({ left: 4, perUser: 4 });
    const rows = await db.sql<{ n: number }[]>`select n from tarot_ai_usage where day = ${today} order by n desc`;
    expect(rows.map((x) => x.n)).toEqual([4, 2]);
    clock -= 24 * 3_600_000;
  });

  it("vnDay theo giờ Việt Nam", () => {
    expect(vnDay(Date.UTC(2026, 11, 9, 16, 59))).toBe("2026-12-09");
    expect(vnDay(Date.UTC(2026, 11, 9, 17, 0))).toBe("2026-12-10");
  });
});

describe("admin: trạng thái và thử model", () => {
  it("chỉ admin; thử với model trong ô (chưa lưu)", async () => {
    expect((await call("an", "GET", "/api/admin/tarot")).status).toBe(403);
    const st = await (await call("admin", "GET", "/api/admin/tarot")).json();
    expect(st).toEqual({ keySet: true, usedToday: 0 });
    expect((await call("an", "POST", "/api/admin/tarot/test", { model: "google/gemini-3.7-flash" })).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/tarot/test", { model: "bad model" })).status).toBe(400);
    const r = await (await call("admin", "POST", "/api/admin/tarot/test", { model: "google/gemini-3.7-flash" })).json();
    expect(r).toMatchObject({ ok: true, reply: { advice: REPLY.advice } });
    expect(calls.at(-1)!.body.model).toBe("google/gemini-3.7-flash");
    answer = () => Response.json({ error: { message: "model not found" } }, { status: 404 });
    expect(await (await call("admin", "POST", "/api/admin/tarot/test", { model: "x/y" })).json()).toMatchObject({ ok: false, error: /model not found/ });
    answer = () => Response.json({ error: { message: "Missing Authentication header" } }, { status: 401 });
    expect(await (await call("admin", "POST", "/api/admin/tarot/test", { model: "x/y" })).json()).toMatchObject({ ok: false, error: /bị từ chối \(Missing Authentication header\)/ });
    answer = () => Response.json({ error: { message: "API key expired." } }, { status: 401 });
    expect(await (await call("admin", "POST", "/api/admin/tarot/test", { model: "x/y" })).json()).toMatchObject({ ok: false, error: /đã hết hạn/ });
  });
});
