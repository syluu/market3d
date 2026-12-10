import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { donationApiRoutes } from "./donations.ts";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { saveSettings } from "../settings.ts";
import { RateLimiter } from "../rateLimit.ts";
import { DEFAULT_DONATION } from "../../shared/settings.ts";
import { DONATION_OPEN_MAX, type DonationMsg } from "../../shared/donations.ts";

type Who = "an" | "binh" | "admin" | "none";
const PAY = { bank: "970436", account: "0011001234567", name: "QUY THIEN NGUYEN" };
const HOOK = "https://chat.googleapis.com/v1/spaces/QUY/messages?key=k&token=t";
let db: TestDb, server: Server, base = "", catalog: CatalogStore;
const H = { none: { "Content-Type": "application/json" } } as unknown as Record<Who, Record<string, string>>;
const msgs: DonationMsg[] = [];
const chat: string[] = [];
const call = (who: Who, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => null) });

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  const fakeFetch = async (_url: string, init: RequestInit) => { chat.push(JSON.parse(String(init.body)).text); return new Response("{}"); };
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }), onDonations: (m) => msgs.push(m) });
  donationApiRoutes(app, { auth, sql: db.sql, onChanged: (m) => msgs.push(m), fetch: fakeFetch, limits: { create: new RateLimiter(1000) } });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  H.an = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000d1", "an@x.vn", { full_name: "Nguyễn An" }) };
  H.binh = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000d2", "binh@x.vn", { full_name: "Trần Bình" }) };
  H.admin = { ...H.none, Authorization: "Bearer " + await signer.token("00000000-0000-0000-0000-0000000000d3", "boss@x.vn", { full_name: "Boss" }) };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from donations`;
  await saveSettings(db.sql, { donation: { ...DEFAULT_DONATION, enabled: true, payment: PAY, goal: 1_000_000 }, donationWebhook: HOOK }, null);
  msgs.length = 0; chat.length = 0;
  // các route công khai memo bảng vinh danh 2 giây: test nào đọc board thì đọc sau khi admin đổi (đã xóa memo)
});

const give = async (who: Who, amount = 100_000, anonymous = false) => (await json(await call(who, "POST", "/api/donations", { amount, anonymous }))).body;

describe("tạo mã ủng hộ", () => {
  it("cần đăng nhập; số tiền sai → 400; hòm tắt → 400; chưa khai tài khoản → 409", async () => {
    expect((await call("none", "POST", "/api/donations", { amount: 50_000 })).status).toBe(401);
    for (const amount of [0, 999, 1.5, "50000", 100_000_001]) expect((await call("an", "POST", "/api/donations", { amount })).status).toBe(400);
    expect((await call("an", "POST", "/api/donations", { amount: 50_000, anonymous: "yes" })).status).toBe(400);
    await saveSettings(db.sql, { donation: { ...DEFAULT_DONATION, enabled: true, image: "https://x.vn/qr.png" } }, null);
    expect((await call("an", "POST", "/api/donations", { amount: 50_000 })).status).toBe(409);
    await saveSettings(db.sql, { donation: { ...DEFAULT_DONATION, enabled: false, payment: PAY } }, null);
    expect((await call("an", "POST", "/api/donations", { amount: 50_000 })).status).toBe(400);
  });

  it("tạo → mã UH<id>, tên đang dùng, tài khoản quỹ; 'của tôi' chỉ thấy lượt của mình; tối đa DONATION_OPEN_MAX lượt chưa xác nhận", async () => {
    const d = await give("an", 200_000);
    expect(d).toMatchObject({ code: `UH${d.id}`, amount: 200_000, name: "Nguyễn An", anonymous: false, status: "pending", payment: PAY });
    expect((await json(await call("an", "GET", "/api/donations/mine"))).body.donations.map((x: { id: number }) => x.id)).toEqual([d.id]);
    expect((await json(await call("binh", "GET", "/api/donations/mine"))).body.donations).toEqual([]);
    for (let i = 1; i < DONATION_OPEN_MAX; i++) await give("an");
    const over = await call("an", "POST", "/api/donations", { amount: 10_000 });
    expect(over.status).toBe(409);
    expect((await over.json()).error).toMatch(new RegExp(`${DONATION_OPEN_MAX} lượt ủng hộ chờ xác nhận`));
  });
});

describe("hủy mã / hết hạn", () => {
  it("người ủng hộ tự hủy mã chưa chuyển → nhả chỗ trong giới hạn; không hủy được mã đã báo chuyển / của người khác", async () => {
    const a = await give("an"); const b = await give("an"); const c = await give("an");
    for (let i = 3; i < DONATION_OPEN_MAX; i++) await give("an");
    expect((await call("an", "POST", "/api/donations", { amount: 10_000 })).status).toBe(409);
    expect((await call("binh", "POST", `/api/donations/${a.id}/cancel`)).status).toBe(404);
    const x = await json(await call("an", "POST", `/api/donations/${a.id}/cancel`));
    expect(x).toMatchObject({ status: 200, body: { id: a.id, status: "cancelled", rejectReason: expect.stringContaining("hủy") } });
    expect((await call("an", "POST", `/api/donations/${a.id}/cancel`)).status).toBe(200); // hủy lại: giữ nguyên
    expect((await call("an", "POST", `/api/donations/${a.id}/claim`)).status).toBe(409); // mã đã hủy không báo chuyển được
    expect((await call("an", "POST", "/api/donations", { amount: 10_000 })).status).toBe(201);
    await call("an", "POST", `/api/donations/${b.id}/claim`);
    const y = await json(await call("an", "POST", `/api/donations/${b.id}/cancel`));
    expect(y.status).toBe(409);
    expect(y.body.error).toMatch(/đã báo chuyển khoản/);
    // Admin vẫn xác nhận được mã đã hủy (người ủng hộ lỡ chuyển bằng mã cũ).
    expect((await json(await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`))).body.status).toBe("confirmed");
    // Bộ lọc "Không xác nhận" của admin có cả lượt đã hủy.
    await call("an", "POST", `/api/donations/${c.id}/cancel`);
    const rejected = (await json(await call("admin", "GET", "/api/admin/donations?status=rejected"))).body.donations;
    expect(rejected.map((d: { id: number }) => d.id)).toEqual([c.id]);
  });

  it("mã chờ chuyển quá 48 giờ tự hủy (khi đọc / tạo); mã đã báo chuyển thì không", async () => {
    const old = await give("an"); const claimed = await give("an");
    for (let i = 2; i < DONATION_OPEN_MAX; i++) await give("an");
    await call("an", "POST", `/api/donations/${claimed.id}/claim`);
    await db.sql`update donations set created_at = now() - interval '49 hours' where id in (${old.id}, ${claimed.id})`;
    expect((await call("an", "POST", "/api/donations", { amount: 10_000 })).status).toBe(201); // chỗ của mã quá hạn được nhả
    const mine = (await json(await call("an", "GET", "/api/donations/mine"))).body.donations as { id: number; status: string; rejectReason: string | null }[];
    expect(mine.find((d) => d.id === old.id)).toMatchObject({ status: "cancelled", rejectReason: expect.stringContaining("48 giờ") });
    expect(mine.find((d) => d.id === claimed.id)?.status).toBe("claimed");
  });
});

describe("báo đã chuyển → admin xác nhận → bảng vinh danh", () => {
  it("báo chuyển: một tin Google Chat (mã, tiền, tên); người khác không báo hộ được", async () => {
    const d = await give("an", 150_000);
    expect((await call("binh", "POST", `/api/donations/${d.id}/claim`)).status).toBe(404);
    expect((await json(await call("an", "POST", `/api/donations/${d.id}/claim`))).body.status).toBe("claimed");
    expect((await json(await call("an", "POST", `/api/donations/${d.id}/claim`))).body.status).toBe("claimed"); // bấm lại
    await vi.waitFor(() => expect(chat).toHaveLength(1));
    expect(chat[0]).toContain(`UH${d.id}`);
    expect(chat[0]).toContain("150.000 đ");
    expect(chat[0]).toContain("Nguyễn An");
  });

  it("xác nhận: chỉ staff; bảng vinh danh có tên (ẩn danh → null), tổng, không có tiền từng người; room được báo kèm lời cảm ơn", async () => {
    const a = await give("an", 100_000);
    const b = await give("binh", 300_000, true);
    await call("an", "POST", `/api/donations/${a.id}/claim`);
    expect((await call("an", "POST", `/api/admin/donations/${a.id}/confirm`)).status).toBe(403);
    const list = (await json(await call("admin", "GET", "/api/admin/donations?status=open"))).body;
    expect(list.donations.map((x: { id: number }) => x.id)).toEqual([a.id, b.id]); // đã báo chuyển lên trước
    expect(list.donations[1]).toMatchObject({ email: "binh@x.vn", anonymous: true, status: "pending" });

    expect((await json(await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`))).body.status).toBe("confirmed");
    expect(msgs.at(-1)).toMatchObject({ board: { total: 100_000, count: 1, goal: 1_000_000 }, thank: { name: "Nguyễn An", amount: 100_000 } });
    // Người ủng hộ quên bấm "đã chuyển" vẫn xác nhận được; ẩn danh → tên null
    await call("admin", "POST", `/api/admin/donations/${b.id}/confirm`);
    expect(msgs.at(-1)!.thank).toEqual({ name: null, amount: 300_000 });
    const board = (await json(await call("none", "GET", "/api/donations/board"))).body;
    expect(board).toMatchObject({ total: 400_000, count: 2, goal: 1_000_000 });
    expect(board.recent).toEqual([
      { name: null, amount: 300_000, at: expect.any(String) }, { name: "Nguyễn An", amount: 100_000, at: expect.any(String) },
    ]);
    expect((await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`)).status).toBe(409);
  });

  it("từ chối (kể cả lượt đã xác nhận nhầm) → bảng giảm, không có lời cảm ơn; lượt bị từ chối không báo chuyển được nữa", async () => {
    const a = await give("an", 100_000);
    await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`);
    const r = await json(await call("admin", "POST", `/api/admin/donations/${a.id}/reject`, { reason: " Không thấy  tiền về " }));
    expect(r.body).toMatchObject({ status: "rejected", rejectReason: "Không thấy tiền về" });
    expect(msgs.at(-1)).toEqual({ board: { total: 0, count: 0, goal: 1_000_000, recent: [] } });
    expect((await call("an", "POST", `/api/donations/${a.id}/claim`)).status).toBe(409);
    expect((await call("admin", "POST", `/api/admin/donations/${a.id}/reject`, {})).status).toBe(409);
    expect((await call("admin", "POST", `/api/admin/donations/999999/confirm`)).status).toBe(404);
  });

  it("admin ẩn tổng / ẩn số tiền từng lượt: bảng công khai và lời cảm ơn không có số liệu đó; trang admin vẫn đủ", async () => {
    await saveSettings(db.sql, { donation: { ...DEFAULT_DONATION, enabled: true, payment: PAY, goal: 1_000_000, showTotal: false, showAmounts: false } }, null);
    const a = await give("an", 250_000);
    await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`);
    expect(msgs.at(-1)).toEqual({ board: { total: null, count: 1, goal: 0, recent: [{ name: "Nguyễn An", amount: null, at: expect.any(String) }] },
      thank: { name: "Nguyễn An", amount: null } });
    const board = (await json(await call("none", "GET", "/api/donations/board"))).body;
    expect(JSON.stringify(board)).not.toContain("250000");
    expect(JSON.stringify(board)).not.toContain("1000000");
    const admin = (await json(await call("admin", "GET", "/api/admin/donations?status=all"))).body.board;
    expect(admin).toMatchObject({ total: 250_000, goal: 1_000_000, recent: [{ amount: 250_000 }] });
  });

  it("thêm tay: chỉ staff; vào thẳng đã xác nhận, lên bảng + lời cảm ơn; email trùng tài khoản thì gắn vào người đó; tìm được theo email", async () => {
    const body = { name: "  Cô   Lan ", email: "Lan@Gmail.com", amount: 500_000 };
    expect((await call("an", "POST", "/api/admin/donations", body)).status).toBe(403);
    for (const bad of [{ ...body, name: " " }, { ...body, name: "x".repeat(41) }, { ...body, email: "khong-phai-email" }, { ...body, amount: 999 }, { ...body, anonymous: "y" }]) {
      expect((await call("admin", "POST", "/api/admin/donations", bad)).status).toBe(400);
    }
    const r = await json(await call("admin", "POST", "/api/admin/donations", body));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: "Cô Lan", email: "lan@gmail.com", amount: 500_000, status: "confirmed", anonymous: false });
    expect(msgs.at(-1)).toMatchObject({ board: { total: 500_000, count: 1 }, thank: { name: "Cô Lan", amount: 500_000 } });
    const list = (await json(await call("admin", "GET", "/api/admin/donations?status=all&q=lan@gmail"))).body.donations;
    expect(list).toMatchObject([{ id: r.body.id, email: "lan@gmail.com" }]);
    // không email, ẩn danh
    const anon = await json(await call("admin", "POST", "/api/admin/donations", { name: "Chú Ba", email: "", amount: 50_000, anonymous: true }));
    expect(anon.body).toMatchObject({ email: null, anonymous: true, status: "confirmed" });
    expect(msgs.at(-1)!.thank).toEqual({ name: null, amount: 50_000 });
    // email của tài khoản trong chợ → người đó thấy trong "của tôi"
    await call("an", "GET", "/api/donations/mine"); // bảo đảm đã có user an
    const linked = (await json(await call("admin", "POST", "/api/admin/donations", { name: "An", email: "an@x.vn", amount: 20_000 }))).body;
    expect((await json(await call("an", "GET", "/api/donations/mine"))).body.donations.map((x: { id: number }) => x.id)).toEqual([linked.id]);
    // nhật ký
    const [log] = await db.sql<{ action: string; target: string }[]>`select action, target from admin_audit where action = 'donation.create' order by id desc limit 1`;
    expect(log).toEqual({ action: "donation.create", target: `UH${linked.id}` });
  });

  it("admin xóa hẳn lượt ủng hộ (mọi trạng thái): lượt đã xác nhận rời bảng vinh danh, không có lời cảm ơn; người ủng hộ không thấy nữa", async () => {
    const a = await give("an", 100_000);
    await call("admin", "POST", `/api/admin/donations/${a.id}/confirm`);
    const b = await give("an", 20_000);
    expect((await call("an", "DELETE", `/api/admin/donations/${a.id}`)).status).toBe(403);
    msgs.length = 0;
    expect((await call("admin", "DELETE", `/api/admin/donations/${a.id}`)).status).toBe(204);
    expect(msgs).toEqual([{ board: { total: 0, count: 0, goal: 1_000_000, recent: [] } }]);
    expect((await call("admin", "DELETE", `/api/admin/donations/${b.id}`)).status).toBe(204);
    expect(msgs).toHaveLength(1); // lượt chưa xác nhận: bảng không đổi, không phát
    expect((await json(await call("an", "GET", "/api/donations/mine"))).body.donations).toEqual([]);
    expect((await call("admin", "DELETE", `/api/admin/donations/${a.id}`)).status).toBe(404);
    const [log] = await db.sql`select action, target from admin_audit where action = 'donation.remove' order by id desc limit 1`;
    expect(log).toEqual({ action: "donation.remove", target: `UH${b.id}` });
  });

  it("tìm theo mã / tên / email; bộ lọc", async () => {
    const a = await give("an"); const b = await give("binh");
    await call("admin", "POST", `/api/admin/donations/${b.id}/confirm`);
    const q = async (s: string) => (await json(await call("admin", "GET", `/api/admin/donations?${s}`))).body.donations.map((x: { id: number }) => x.id);
    expect(await q(`status=all&q=UH${a.id}`)).toEqual([a.id]);
    expect(await q("status=all&q=binh@")).toEqual([b.id]);
    expect(await q("status=all&q=An")).toEqual([a.id]);
    expect(await q("status=confirmed")).toEqual([b.id]);
    expect(await q("status=open")).toEqual([a.id]);
  });
});
