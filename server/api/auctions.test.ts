import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { auctionApiRoutes, type AuctionDeps } from "./auctions.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { AuctionHub } from "../auctions/hub.ts";
import { thumbPath } from "../../shared/seller.ts";
import { BID_GRACE_MS, type AuctionMessage } from "../../shared/auction.ts";
import type { UserNotice } from "../../shared/userNotice.ts";
import { onUserNotice } from "../world.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";

const ADMIN = "00000000-0000-0000-0000-00000000a0d1";
const AN = "00000000-0000-0000-0000-00000000a0d2";
const BINH = "00000000-0000-0000-0000-00000000a0d3";
type Who = "admin" | "an" | "binh" | "none";
const PAY = { bank: "970436", account: "0011001234567", name: "Công ty A" };

let apiDeps: AuctionDeps;
let db: TestDb, catalog: CatalogStore, hub: AuctionHub, store: MemoryImageStore, server: Server, base = "";
let t = Date.parse("2026-12-01T13:00:00Z");
const msgs: AuctionMessage[] = [];
/** Tin riêng room gửi cho từng tài khoản (world.userNotice). */
const notices: { userId: string; m: UserNotice }[] = [];
onUserNotice((userId, m) => { notices.push({ userId, m }); });
/** Google Chat giả: ghi lại tin đã gửi, trả status đặt sẵn. */
const chat = { sent: [] as { url: string; text: string }[], status: 200 };
const fakeFetch = async (url: string, init: RequestInit) => {
  chat.sent.push({ url, text: JSON.parse(String(init.body)).text });
  return new Response(chat.status === 200 ? "{}" : "bad", { status: chat.status });
};
const HOOK = "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t";
const H = { none: { "Content-Type": "application/json" } } as unknown as Record<Who, Record<string, string>>;
const call = (who: Who, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => null) });

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, "https://img.test/"));
  await catalog.start();
  store = new MemoryImageStore();
  const now = () => t;
  hub = new AuctionHub({ sql: db.sql, now, publish: (m) => msgs.push(m), fetch: fakeFetch });
  const app = express();
  adminApiRoutes(app, {
    auth, sql: db.sql, catalog, images: store, auctionHub: hub, stats: async () => ({ online: 0, visibleAvg: 0 }),
    limits: { auctionUploads: new RateLimiter(2) }, fetch: fakeFetch, now,
  });
  auctionApiRoutes(app, apiDeps = { auth, sql: db.sql, hub, now, limits: { bids: new RateLimiter(5, 10_000) }, fetch: fakeFetch });
  apiFallbacks(app);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  H.admin = { ...H.none, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  H.an = { ...H.none, Authorization: "Bearer " + await signer.token(AN, "an@x.vn") };
  H.binh = { ...H.none, Authorization: "Bearer " + await signer.token(BINH, "binh@x.vn") };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });
beforeEach(async () => {
  await hub.idle();
  await db.sql`delete from auction_lots`; msgs.length = 0; notices.length = 0; chat.sent.length = 0; chat.status = 200;
});

const LOT = { title: "Loa bluetooth", description: "Mới 100%", startPrice: 200_000, step: 10_000, reservePrice: 250_000, durationSec: 120 };
async function startLot() {
  const created = await json(await call("admin", "POST", "/api/admin/auctions", LOT));
  expect(created.status).toBe(201);
  expect((await call("admin", "POST", `/api/admin/auctions/${created.body.id}/schedule`, {})).status).toBe(200);
  await hub.tick();
  return created.body.id as number;
}

describe("quyền", () => {
  it("khách xem được trạng thái và món (không có giá sàn), không trả giá được; người thường không vào được route admin", async () => {
    const id = await startLot();
    const pub = await json(await call("none", "GET", "/api/auctions"));
    expect(pub.status).toBe(200);
    expect(pub.body.live).toMatchObject({ id, title: "Loa bluetooth", reserveMet: false });
    expect(JSON.stringify(pub.body)).not.toContain("reservePrice");
    const cat = await json(await call("none", "GET", "/api/auctions/catalog"));
    expect(cat).toMatchObject({ status: 200, body: { upcoming: [], past: [] } });
    const one = await json(await call("none", "GET", `/api/auctions/${id}`));
    expect(one.status).toBe(200);
    expect(one.body).not.toHaveProperty("reservePrice");
    expect((await call("none", "POST", `/api/auctions/${id}/bids`, { amount: 200_000 })).status).toBe(401);
    expect((await call("an", "GET", "/api/admin/auctions")).status).toBe(403);
    expect((await call("an", "POST", "/api/admin/auctions", LOT)).status).toBe(403);
    const admin = await json(await call("admin", "GET", "/api/admin/auctions"));
    expect(admin.body.lots[0]).toMatchObject({ id, reservePrice: 250_000 });
  });
});

describe("trả giá qua API", () => {
  it("201 + phát tin bid; giá thấp → 409 kèm giá tối thiểu; số sai → 400; món không có → 404", async () => {
    const id = await startLot();
    const ok = await json(await call("an", "POST", `/api/auctions/${id}/bids`, { amount: 200_000 }));
    expect(ok.status).toBe(201);
    await hub.idle(); // trả lời 201 trước, phát trạng thái chạy nền
    expect(msgs.at(-1)).toMatchObject({ event: { type: "bid", lotId: id, name: "an", amount: 200_000 }, state: { live: { currentPrice: 200_000 } } });
    const low = await json(await call("binh", "POST", `/api/auctions/${id}/bids`, { amount: 205_000 }));
    expect(low).toMatchObject({ status: 409, body: { error: expect.stringContaining("210.000") } });
    expect((await call("binh", "POST", `/api/auctions/${id}/bids`, { amount: "210000" })).status).toBe(400);
    expect((await call("binh", "POST", "/api/auctions/999999/bids", { amount: 1 })).status).toBe(404);
  });

  it("giới hạn tốc độ trả giá → 429", async () => {
    const id = await startLot();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call("binh", "POST", `/api/auctions/${id}/bids`, { amount: 1 })).status);
    expect(codes.at(-1)).toBe(429);
  });
});

describe("thắng → giỏ → báo chuyển khoản → admin xác nhận", () => {
  it("đi hết luồng", async () => {
    await call("admin", "PUT", "/api/admin/settings", { auctionPayment: PAY });
    const id = await startLot();
    await call("an", "POST", `/api/auctions/${id}/bids`, { amount: 260_000 });
    t += 120_000 + BID_GRACE_MS;
    await hub.tick();
    expect(msgs.at(-1)).toMatchObject({ event: { type: "end", lotId: id }, state: { lastResult: { result: "sold", winner: { id: AN } } } });
    expect((await json(await call("binh", "GET", "/api/auctions/won"))).body.lots).toEqual([]);
    const won = await json(await call("an", "GET", "/api/auctions/won"));
    expect(won.body.lots[0]).toMatchObject({
      payStatus: "unpaid", payCode: `DG${id}`, payment: { bank: "970436", name: "CONG TY A" }, lot: { finalPrice: 260_000 },
    });
    expect((await call("binh", "POST", `/api/auctions/${id}/claim`)).status).toBe(404);
    expect((await json(await call("an", "POST", `/api/auctions/${id}/claim`))).body.payStatus).toBe("claimed");
    const paid = await json(await call("admin", "PUT", `/api/admin/auctions/${id}/pay`, { status: "paid" }));
    expect(paid.body).toMatchObject({ payStatus: "paid", winnerEmail: "an@x.vn" });
    // Người thắng nhận tin riêng (popup) khi admin đổi thanh toán.
    expect(notices.at(-1)).toEqual({ userId: AN, m: { kind: "auction", lotId: id, title: "Loa bluetooth", event: "pay", payStatus: "paid", amount: 260_000 } });
    expect((await call("admin", "PUT", `/api/admin/auctions/${id}/pay`, { status: "lost" })).status).toBe(400);
    const bids = await json(await call("admin", "GET", `/api/admin/auctions/${id}/bids`));
    expect(bids.body.bids).toEqual([expect.objectContaining({ email: "an@x.vn", amount: 260_000 })]);
    // Món đã có người thắng (đã thanh toán) vẫn xóa được — dọn dữ liệu thử: rời giỏ người thắng, mất cả lượt trả giá.
    expect((await call("admin", "DELETE", `/api/admin/auctions/${id}`)).status).toBe(204);
    expect((await json(await call("an", "GET", "/api/auctions/won"))).body.lots).toEqual([]);
    expect(await db.sql`select 1 from auction_bids where lot_id = ${id}`).toHaveLength(0);
  });

  it("có webhook: người thắng báo đã chuyển khoản → gửi đúng một tin Google Chat", async () => {
    await call("admin", "PUT", "/api/admin/settings", { auctionPayment: PAY, auctionWebhook: HOOK });
    const id = await startLot();
    await call("an", "POST", `/api/auctions/${id}/bids`, { amount: 260_000 });
    t += 120_000 + BID_GRACE_MS;
    await hub.tick();
    // Chốt có người thắng → một tin "đã chốt" cho admin.
    await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
    expect(chat.sent[0].text).toContain("đã chốt");
    expect(chat.sent[0].text).toContain("an@x.vn");
    await call("an", "POST", `/api/auctions/${id}/claim`);
    await call("an", "POST", `/api/auctions/${id}/claim`); // bấm lại: không gửi lần nữa
    await vi.waitFor(() => expect(chat.sent).toHaveLength(2));
    expect(chat.sent[1].url).toBe(HOOK);
    expect(chat.sent[1].text).toContain("cần kiểm tra chuyển khoản");
    expect(chat.sent[1].text).toContain(`DG${id}`);
    expect(chat.sent[1].text).toContain("260.000 đ");
    expect(chat.sent[1].text).toContain("Loa bluetooth");
  });

  it("webhook đấu giá: kiểm tra link, gửi thử, chỉ admin", async () => {
    await call("admin", "PUT", "/api/admin/settings", { auctionWebhook: null });
    expect((await call("admin", "PUT", "/api/admin/settings", { auctionWebhook: "https://evil.vn/x" })).status).toBe(400);
    expect((await call("an", "POST", "/api/admin/notify/test", { webhook: HOOK })).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/notify/test", {})).status).toBe(400); // chưa lưu link
    expect((await call("admin", "POST", "/api/admin/notify/test", { webhook: HOOK })).status).toBe(204);
    expect(chat.sent.map((m) => m.url)).toEqual([HOOK]);
    chat.status = 404;
    const bad = await json(await call("admin", "POST", "/api/admin/notify/test", { webhook: HOOK }));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/404/);
    // webhook chung cho đơn của các sạp: gửi thử theo target
    chat.status = 200;
    expect((await call("admin", "POST", "/api/admin/notify/test", { target: "market" })).status).toBe(400); // chưa lưu
    await call("admin", "PUT", "/api/admin/settings", { marketWebhook: HOOK, sellerWebhooks: false });
    expect((await call("admin", "POST", "/api/admin/notify/test", { target: "market" })).status).toBe(204);
    expect(chat.sent.at(-1)!.text).toContain("đơn hàng của các sạp");
    await call("admin", "PUT", "/api/admin/settings", { marketWebhook: null, sellerWebhooks: true });
    // webhook thông tin đấu giá (Space chung): gửi thử theo target, dùng link đã lưu
    expect((await call("admin", "POST", "/api/admin/notify/test", { target: "auctionPublic" })).status).toBe(400); // chưa lưu
    const PUB = HOOK.replace("AAAA", "PUBL");
    const saved = await json(await call("admin", "PUT", "/api/admin/settings", { auctionPublicWebhook: PUB, auctionPublicNotify: true }));
    expect(saved.body.settings).toMatchObject({ auctionPublicWebhook: PUB, auctionPublicNotify: true });
    expect((await call("admin", "PUT", "/api/admin/settings", { auctionPublicWebhook: "https://evil.vn/x" })).status).toBe(400);
    expect((await call("admin", "PUT", "/api/admin/settings", { auctionPublicNotify: "yes" })).status).toBe(400);
    expect((await call("admin", "POST", "/api/admin/notify/test", { target: "auctionPublic" })).status).toBe(204);
    expect(chat.sent.at(-1)!.url).toBe(PUB);
    expect(chat.sent.at(-1)!.text).toContain("tin đấu giá cho mọi người");
    expect(chat.sent.at(-1)!.text).toContain("Khi một món đấu giá bắt đầu hoặc chốt");
    expect(chat.sent.at(-1)!.text).not.toContain("chuyển khoản");
    await call("admin", "PUT", "/api/admin/settings", { auctionPublicWebhook: null, auctionPublicNotify: false });
  });

  it("cài đặt đấu giá không lộ ra catalog công khai", async () => {
    await call("admin", "PUT", "/api/admin/settings", { auctionPayment: PAY, auctionChain: { enabled: true, gapSec: 45 }, auctionResultSec: 30, auctionWebhook: HOOK });
    await catalog.reload();
    const s = catalog.current.catalog.settings as unknown as Record<string, unknown>;
    expect(s).not.toHaveProperty("auctionPayment");
    expect(s).not.toHaveProperty("auctionWebhook");
    expect(s).not.toHaveProperty("auctionPublicWebhook");
    expect(s).not.toHaveProperty("auctionPublicNotify");
    // Xóa (null) lưu được — trước đây tx.json(null) ra SQL NULL và vi phạm not null.
    const cleared = await json(await call("admin", "PUT", "/api/admin/settings", { auctionPayment: null, auctionWebhook: null }));
    expect(cleared.status).toBe(200);
    expect(cleared.body.settings).toMatchObject({ auctionPayment: null, auctionWebhook: null, auctionResultSec: 30 });
    expect(s).not.toHaveProperty("auctionChain");
  });
});

describe("người thắng không thanh toán", () => {
  it("hủy kết quả (bắt buộc lý do) → báo người thắng; mời người giá cao kế tiếp → họ thấy món trong giỏ; chỉ admin", async () => {
    const id = await startLot();
    // Bình đã hết lượt trả trong 10 giây ở test giới hạn tốc độ → người trả thứ hai là admin.
    expect((await call("admin", "POST", `/api/auctions/${id}/bids`, { amount: 250_000 })).status).toBe(201);
    await call("an", "POST", `/api/auctions/${id}/bids`, { amount: 260_000 });
    t += 120_000 + BID_GRACE_MS;
    await hub.tick();
    expect((await call("an", "POST", `/api/admin/auctions/${id}/void`, { reason: "x" })).status).toBe(403);
    expect((await call("admin", "POST", `/api/admin/auctions/${id}/void`, { reason: " " })).status).toBe(400);
    const v = await json(await call("admin", "POST", `/api/admin/auctions/${id}/void`, { reason: "Quá hạn 3 ngày" }));
    expect(v).toMatchObject({ status: 200, body: { result: "void", winner: null, voidReason: "Quá hạn 3 ngày", voidCount: 1 } });
    expect(notices.at(-1)).toMatchObject({ userId: AN, m: { kind: "auction", lotId: id, event: "void" } });
    expect((await json(await call("an", "GET", "/api/auctions/won"))).body.lots).toEqual([]);
    const o = await json(await call("admin", "POST", `/api/admin/auctions/${id}/offer`));
    expect(o).toMatchObject({ status: 200, body: { result: "sold", winner: { id: ADMIN }, finalPrice: 250_000, payStatus: "unpaid" } });
    expect(notices.at(-1)).toMatchObject({ userId: ADMIN, m: { event: "offer", amount: 250_000, payStatus: "unpaid" } });
    expect((await json(await call("admin", "GET", "/api/auctions/won"))).body.lots[0]).toMatchObject({ lot: { id }, payStatus: "unpaid" });
    expect((await call("admin", "POST", `/api/admin/auctions/${id}/relist`)).status).toBe(409); // đang có người thắng
  });
});

describe("admin", () => {
  it("lên lịch giờ cụ thể, hủy món đang đấu (phát tin cancel), đấu lại, xóa", async () => {
    const created = await json(await call("admin", "POST", "/api/admin/auctions", LOT));
    const at = new Date(t + 3_600_000).toISOString();
    const s = await json(await call("admin", "POST", `/api/admin/auctions/${created.body.id}/schedule`, { startsAt: at }));
    expect(s.body).toMatchObject({ status: "scheduled", startsAt: at });
    expect((await call("admin", "POST", `/api/admin/auctions/${created.body.id}/schedule`, { startsAt: "mai" })).status).toBe(400);
    const pub = (await json(await call("none", "GET", "/api/auctions"))).body;
    expect(pub.upcoming).toHaveLength(1);
    expect(pub.upcoming[0]).toMatchObject({ startPrice: null, step: null });
    expect((await json(await call("none", "GET", `/api/auctions/${created.body.id}`))).body).toMatchObject({ startPrice: null, step: null });
    const id = await startLot();
    expect((await call("admin", "DELETE", `/api/admin/auctions/${id}`)).status).toBe(409); // đang đấu → hủy phiên trước
    expect((await call("admin", "DELETE", `/api/admin/auctions/${created.body.id}`)).status).toBe(204); // đã lên lịch xóa được
    expect((await json(await call("none", "GET", "/api/auctions"))).body.upcoming).toEqual([]);
    expect((await call("admin", "DELETE", `/api/admin/auctions/${created.body.id}`)).status).toBe(404);

    const c = await json(await call("admin", "POST", `/api/admin/auctions/${id}/cancel`, { reason: "Hết hàng" }));
    expect(c.body).toMatchObject({ status: "cancelled", cancelReason: "Hết hàng" });
    expect(msgs.at(-1)?.event).toEqual({ type: "cancel", lotId: id });
    const copy = await json(await call("admin", "POST", `/api/admin/auctions/${id}/relist`));
    expect(copy).toMatchObject({ status: 201, body: { status: "draft", title: "Loa bluetooth" } });
    expect((await call("admin", "DELETE", `/api/admin/auctions/${copy.body.id}`)).status).toBe(204);
    expect((await call("admin", "PATCH", `/api/admin/auctions/${id}`, { title: "x" })).status).toBe(409);
    expect((await call("admin", "POST", "/api/admin/auctions", { ...LOT, reservePrice: 1 })).status).toBe(400);
  });

  it("upload ảnh: vé → xác nhận → lưu vào món; giới hạn vé / phút", async () => {
    const ticket = await json(await call("admin", "POST", "/api/admin/auctions/uploads"));
    expect(ticket.status).toBe(201);
    const path = ticket.body.path as string;
    expect(path).toMatch(/^auction\/.+\.webp$/);
    expect((await call("admin", "POST", "/api/admin/auctions/uploads/confirm", { path })).status).toBe(400); // chưa upload
    store.put(PUBLIC_BUCKET, path, 1000);
    store.put(PUBLIC_BUCKET, thumbPath(path), 100);
    expect((await call("admin", "POST", "/api/admin/auctions/uploads/confirm", { path })).status).toBe(200);
    const lot = await json(await call("admin", "POST", "/api/admin/auctions", { ...LOT, images: [path] }));
    expect(lot.body.images).toEqual([path]);
    await call("admin", "POST", "/api/admin/auctions/uploads");
    expect((await call("admin", "POST", "/api/admin/auctions/uploads")).status).toBe(429);
  });
});

describe("đăng ký món của người dùng", () => {
  const SUB = { title: "Tai nghe cũ", description: "Còn tốt", images: ["auction/11111111-1111-4111-8111-111111111111.webp"], startPrice: 150_000, payout: PAY };
  const PAY_NORM = { ...PAY, name: "CONG TY A" }; // parsePaymentInfo viết hoa, bỏ dấu tên chủ tài khoản

  it("khách → 401; email ngoài domain → 403", async () => {
    expect((await call("none", "POST", "/api/auctions/submissions", SUB)).status).toBe(401);
    expect((await call("none", "GET", "/api/auctions/mine")).status).toBe(401);
    apiDeps.bidDomains = new Set(["smartosc.com"]);
    try {
      const r = await json(await call("an", "POST", "/api/auctions/submissions", SUB));
      expect(r.status).toBe(403);
      expect(r.body.error).toContain("smartosc.com");
      expect((await call("an", "POST", "/api/auctions/uploads", {})).status).toBe(403);
      expect((await json(await call("an", "GET", "/api/auctions/mine"))).body.canSubmit).toBe(false);
    } finally { apiDeps.bidDomains = undefined; }
  });

  it("rút món không cần còn quyền đăng ký (chỉ cần là chủ món)", async () => {
    const id = (await json(await call("an", "POST", "/api/auctions/submissions", SUB))).body.id as number;
    apiDeps.bidDomains = new Set(["smartosc.com"]);
    try {
      expect((await call("an", "DELETE", `/api/auctions/submissions/${id}`)).status).toBe(204);
    } finally { apiDeps.bidDomains = undefined; }
  });

  it("gửi món → trong 'món của tôi' kèm payout, không lộ ra công khai, có một tin Google Chat", async () => {
    await call("admin", "PUT", "/api/admin/settings", { auctionWebhook: HOOK });
    const r = await json(await call("an", "POST", "/api/auctions/submissions", SUB));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "pending", payout: PAY_NORM, startPrice: 150_000 });
    const mine = await json(await call("an", "GET", "/api/auctions/mine"));
    expect(mine.body.lots).toHaveLength(1);
    expect(mine.body.lots[0]).toMatchObject({ id: r.body.id, payout: PAY_NORM });
    expect((await json(await call("binh", "GET", "/api/auctions/mine"))).body.lots).toEqual([]);
    expect(mine.body.canSubmit).toBe(true);
    expect((await call("none", "GET", `/api/auctions/${r.body.id}`)).status).toBe(404);
    expect(JSON.stringify((await json(await call("none", "GET", "/api/auctions/catalog"))).body)).not.toContain("Tai nghe cũ");
    await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
    expect(chat.sent[0].text).toContain("Tai nghe cũ");
    expect(chat.sent[0].text).toContain("*an*");
    await call("admin", "PUT", "/api/admin/settings", { auctionWebhook: null });
  });

  it("sửa / rút món; sai dữ liệu → 400; người khác → 404; đã duyệt → 409", async () => {
    const r = await json(await call("an", "POST", "/api/auctions/submissions", SUB));
    const id = r.body.id as number;
    expect((await call("an", "POST", "/api/auctions/submissions", { ...SUB, images: [] })).status).toBe(400);
    expect((await json(await call("an", "PATCH", `/api/auctions/submissions/${id}`, { title: "Tên mới" }))).body.title).toBe("Tên mới");
    expect((await call("binh", "PATCH", `/api/auctions/submissions/${id}`, { title: "x" })).status).toBe(404);
    expect((await call("binh", "DELETE", `/api/auctions/submissions/${id}`)).status).toBe(404);
    await db.sql`update auction_lots set status = 'draft' where id = ${id}`;
    expect((await call("an", "PATCH", `/api/auctions/submissions/${id}`, { title: "y" })).status).toBe(409);
    await db.sql`update auction_lots set status = 'pending' where id = ${id}`;
    expect((await call("an", "DELETE", `/api/auctions/submissions/${id}`)).status).toBe(204);
    expect((await json(await call("an", "GET", "/api/auctions/mine"))).body.lots).toEqual([]);
  });

  it("vé ảnh: không có kho ảnh → 503", async () => {
    expect((await call("an", "POST", "/api/auctions/uploads", {})).status).toBe(503);
    expect((await call("an", "POST", "/api/auctions/uploads/confirm", { path: "x" })).status).toBe(503);
  });
});

describe("admin duyệt / từ chối món đăng ký", () => {
  const SUB = { title: "Tai nghe cũ", description: "Còn tốt", images: ["auction/11111111-1111-4111-8111-111111111111.webp"], startPrice: 150_000, payout: PAY };
  const submit = async () => (await json(await call("an", "POST", "/api/auctions/submissions", SUB))).body.id as number;

  it("người thường → 403; cộng tác viên và admin gọi được", async () => {
    const id = await submit();
    for (const [m, p, b] of [["POST", "approve", {}], ["POST", "reject", { reason: "x" }], ["PUT", "owner-paid", { paid: true }], ["PUT", "owner-payout", { payout: null }]] as const) {
      expect((await call("an", m, `/api/admin/auctions/${id}/${p}`, b)).status).toBe(403);
    }
    await call("admin", "PUT", "/api/admin/settings", { collaborators: ["binh@x.vn"] });
    try {
      expect((await call("binh", "POST", `/api/admin/auctions/${id}/reject`, {})).status).toBe(400);
      expect((await json(await call("binh", "POST", `/api/admin/auctions/${id}/approve`, {}))).body.status).toBe("draft");
    } finally { await call("admin", "PUT", "/api/admin/settings", { collaborators: [] }); }
    expect((await call("admin", "POST", `/api/admin/auctions/${id}/approve`, {})).status).toBe(409);
  });

  it("từ chối cần lý do; chủ món thấy lý do; không phát tin công khai", async () => {
    const id = await submit();
    msgs.length = 0;
    expect((await call("admin", "POST", `/api/admin/auctions/${id}/reject`, {})).status).toBe(400);
    const r = await json(await call("admin", "POST", `/api/admin/auctions/${id}/reject`, { reason: "Ảnh mờ" }));
    expect(r).toMatchObject({ status: 200, body: { status: "rejected", rejectReason: "Ảnh mờ" } });
    const mine = await json(await call("an", "GET", "/api/auctions/mine"));
    expect(mine.body.lots[0]).toMatchObject({ id, status: "rejected", rejectReason: "Ảnh mờ" });
    await hub.idle();
    expect(msgs).toEqual([]);
  });

  it("đã trả chủ món: 409 khi chưa thanh toán, 400 sai body, rồi đánh dấu / bỏ đánh dấu", async () => {
    const id = await submit();
    const url = `/api/admin/auctions/${id}/owner-paid`;
    expect((await call("admin", "PUT", url, { paid: true })).status).toBe(409);
    expect((await call("admin", "PUT", url, {})).status).toBe(400);
    await db.sql`update auction_lots set status = 'ended', result = 'sold', winner_id = ${BINH}, final_price = 160000, pay_status = 'paid' where id = ${id}`;
    expect((await json(await call("admin", "PUT", url, { paid: true }))).body.ownerPaidAt).toEqual(expect.any(String));
    expect((await json(await call("admin", "PUT", url, { paid: false }))).body.ownerPaidAt).toBeNull();
  });

  it("sửa tài khoản nhận tiền của chủ món: mọi trạng thái; 400 sai ngân hàng; 409 món không có chủ; null xóa", async () => {
    const id = await submit();
    const url = `/api/admin/auctions/${id}/owner-payout`;
    const NEW = { bank: "970422", account: "123456789", name: "Nguyen Van B" };
    expect((await call("admin", "PUT", url, { payout: { ...NEW, bank: "000000" } })).status).toBe(400);
    expect((await call("admin", "PUT", url, {})).status).toBe(400);
    expect((await json(await call("admin", "PUT", url, { payout: NEW }))).body.ownerPayout).toEqual({ ...NEW, name: "NGUYEN VAN B" });
    await db.sql`update auction_lots set status = 'ended', result = 'sold', winner_id = ${BINH}, final_price = 160000, pay_status = 'paid' where id = ${id}`;
    expect((await json(await call("admin", "PUT", url, { payout: PAY }))).body.ownerPayout).toMatchObject({ bank: PAY.bank });
    expect((await json(await call("admin", "PUT", url, { payout: null }))).body.ownerPayout).toBeNull();
    const own = (await json(await call("admin", "POST", "/api/admin/auctions", LOT))).body.id as number;
    expect((await call("admin", "PUT", `/api/admin/auctions/${own}/owner-payout`, { payout: PAY })).status).toBe(409);
  });
});
