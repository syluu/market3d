import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { TarotQuota, tarotApiRoutes } from "./tarot.ts";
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
let quota: TarotQuota;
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
  quota = new TarotQuota(3, 5);
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  tarotApiRoutes(app, { auth, sql: db.sql, apiKey: "sk-test", fetch: fakeFetch, quota, perMinute: new RateLimiter(1000) });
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
  await saveSettings(db.sql, { tarotAi: true, tarotAiModel: "anthropic/claude-haiku-5.5" }, null);
});

describe("POST /api/tarot/reading", () => {
  it("gọi OpenRouter bằng khóa của server, model trong cài đặt; trả lời giải 3 lá", async () => {
    const r = await ask("an");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ lines: [REPLY.past, REPLY.present, REPLY.future], advice: REPLY.advice });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0].auth).toBe("Bearer sk-test");
    expect(calls[0].body.model).toBe("anthropic/claude-haiku-5.5");
    expect(calls[0].body).toMatchObject({ reasoning: { effort: "low", exclude: true }, response_format: { type: "json_object" } });
    expect(calls[0].body.messages[1].content).toContain("<cau_hoi>Có nên đổi nhóm?</cau_hoi>");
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
    const before = quota.usedToday;
    answer = () => Response.json({ error: { message: "No credits" } }, { status: 402 });
    expect((await ask("binh")).status).toBe(502);
    answer = () => Response.json({ choices: [{ message: { content: "Xin chào!" } }] });
    expect((await ask("binh")).status).toBe(502);
    expect(quota.usedToday).toBe(before);
  });

  it("hết lượt trong ngày → 429 kèm lời nhắn", async () => {
    const q = new TarotQuota(2, 3);
    expect(q.take("u1")).toBeNull();
    expect(q.take("u1")).toBeNull();
    expect(q.take("u1")).toMatch(/2 lượt/);
    expect(q.take("u2")).toBeNull();
    expect(q.take("u3")).toMatch(/quá nhiều người/);
    q.refund("u1"); // gọi model lỗi: trả lại lượt
    expect(q.take("u1")).toBeNull();
    expect(q.take("u2")).toMatch(/quá nhiều người/);
    // qua ngày mới thì đếm lại
    let t = Date.UTC(2026, 11, 9, 10);
    const q2 = new TarotQuota(1, 10, () => t);
    expect(q2.take("u")).toBeNull();
    expect(q2.take("u")).not.toBeNull();
    t += 24 * 3_600_000;
    expect(q2.take("u")).toBeNull();
    // qua route: dùng hết 3 lượt của An (đã dùng 1 ở test đầu)
    expect((await ask("an")).status).toBe(200);
    expect((await ask("an")).status).toBe(200);
    const r = await ask("an");
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatch(/lượt/);
  });
});

describe("admin: trạng thái và thử model", () => {
  it("chỉ admin; thử với model trong ô (chưa lưu)", async () => {
    expect((await call("an", "GET", "/api/admin/tarot")).status).toBe(403);
    const st = await (await call("admin", "GET", "/api/admin/tarot")).json();
    expect(st).toMatchObject({ keySet: true, perUser: expect.any(Number) });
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
