import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { orderApiRoutes } from "./orders.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { invalidateStockCache } from "../orders/payment.ts";
import { BUYER, SELLER, SELLER2, seedMarket, type Market } from "../test/orders.ts";
import type { OrderNoticeMsg } from "../../shared/notify.ts";
import { saveSettings } from "../settings.ts";

type Who = "buyer" | "seller" | "seller2";
let db: TestDb, server: Server, base = "", m: Market;
const H = {} as Record<Who, Record<string, string>>;
const notices: OrderNoticeMsg[] = [];
const chat = { sent: [] as { url: string; text: string }[], status: 200 };
const HOOK = "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t";
const SHARED = "https://chat.googleapis.com/v1/spaces/CHUNG/messages?key=k&token=t";
const SELLER_GID = "109876543210987654321";

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set() });
  const app = express();
  orderApiRoutes(app, {
    auth, sql: db.sql,
    onNotice: (n) => notices.push(n),
    fetch: async (url, init) => {
      chat.sent.push({ url, text: JSON.parse(String(init.body)).text });
      return new Response("", { status: chat.status });
    },
  });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const [who, id, email] of [["buyer", BUYER, "mua@x.vn"], ["seller", SELLER, "ban@x.vn"], ["seller2", SELLER2, "ban2@x.vn"]] as const) {
    // Người bán đăng nhập Google: user_metadata có provider_id (ID Google, dùng để tag trong Google Chat).
    const meta = who === "seller" ? { provider_id: SELLER_GID, full_name: "Người Bán" } : undefined;
    H[who] = { "Content-Type": "application/json", Authorization: "Bearer " + await signer.token(id, email, meta) };
  }
});
afterAll(async () => { server.close(); await db.drop(); });
beforeEach(async () => {
  m = await seedMarket(db.sql); invalidateStockCache(); notices.length = 0; chat.sent.length = 0; chat.status = 200;
  await saveSettings(db.sql, { sellerWebhooks: true, marketWebhook: null }, null);
});

const call = (method: string, path: string, who: Who, body?: unknown) =>
  fetch(base + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });

describe("webhook Google Chat của sạp", () => {
  it("lưu / đọc / xóa; chỉ nhận link Google Chat; mỗi sạp một link", async () => {
    expect(await (await call("GET", "/api/seller/notify", "seller")).json()).toEqual({ webhook: null, allowed: true, shared: false });
    expect((await call("PUT", "/api/seller/notify", "seller", { webhook: "http://127.0.0.1:2567/x" })).status).toBe(400);
    expect(await (await call("PUT", "/api/seller/notify", "seller", { webhook: ` ${HOOK} ` })).json()).toEqual({ webhook: HOOK });
    expect((await (await call("GET", "/api/seller/notify", "seller")).json()).webhook).toBe(HOOK);
    expect((await (await call("GET", "/api/seller/notify", "seller2")).json()).webhook).toBe(null);
    expect((await call("GET", "/api/seller/notify", "buyer")).status).toBe(403);
    expect(await (await call("PUT", "/api/seller/notify", "seller", { webhook: null })).json()).toEqual({ webhook: null });
  });

  it("gửi thử: link trong body hoặc link đã lưu; lỗi từ Google Chat → 400", async () => {
    expect((await call("POST", "/api/seller/notify/test", "seller", {})).status).toBe(400);
    expect((await call("POST", "/api/seller/notify/test", "seller", { webhook: HOOK })).status).toBe(204);
    expect(chat.sent[0].text).toMatch(/^✅ \*(CHỢ 3D|CHỢ NOEL)\*: webhook cho sạp của bạn/);
    expect(chat.sent[0].text).toContain(`<users/${SELLER_GID}>`); // tag chính người bấm gửi thử
    await call("PUT", "/api/seller/notify", "seller", { webhook: HOOK });
    expect((await call("POST", "/api/seller/notify/test", "seller", {})).status).toBe(204);
    expect(chat.sent.map((x) => x.url)).toEqual([HOOK, HOOK]);
    chat.status = 403;
    const r = await call("POST", "/api/seller/notify/test", "seller", {});
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/403/);
  });
});

describe("thông báo khi có đơn", () => {
  it("đặt đơn → notice 'new'; báo đã chuyển khoản → notice 'claimed' + đúng một tin Google Chat", async () => {
    await call("PUT", "/api/seller/notify", "seller", { webhook: HOOK });
    await saveSettings(db.sql, { gateTitle: "CHỢ NOEL" }, null);
    const o = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 2 }], note: "ít *đá*" })).json();
    expect(notices).toEqual([{ kind: "new", orderId: o.id, code: o.code, stallId: m.stall1, total: 60000, buyer: "Người Mua", qty: 2 }]);
    expect(chat.sent).toEqual([]); // đơn mới chưa gửi Google Chat (chưa có tiền để kiểm tra)

    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(200);
    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(409); // bấm lại: không báo lần nữa
    expect(notices.map((n) => n.kind)).toEqual(["new", "claimed"]);
    await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
    const t = chat.sent[0].text;
    expect(t).toContain(o.code);
    expect(t.startsWith("🧾 *CHỢ NOEL* · ")).toBe(true); // tên chợ admin đặt, không phải "Chợ 3D" cố định
    expect(t).toContain("60.000 đ");
    expect(t).toContain("Trà sữa × 2");
    expect(t).toContain("Ghi chú: ít đá"); // ký tự định dạng của Google Chat bị bỏ
    expect(t).toMatch(/<http:\/\/127\.0\.0\.1:\d+\/seller\/\|Quản lý sạp>/);
    expect(t).toContain(`👤 Chủ sạp: <users/${SELLER_GID}>`); // ID Google lưu lúc người bán đăng nhập
  });

  it("sạp chưa khai webhook: vẫn báo popup, không gửi Google Chat; Google Chat lỗi không làm hỏng thao tác", async () => {
    const o = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] })).json();
    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(200);
    expect(notices.map((n) => n.kind)).toEqual(["new", "claimed"]);

    await call("PUT", "/api/seller/notify", "seller", { webhook: HOOK });
    chat.status = 500;
    const o2 = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.bread, qty: 1 }] })).json();
    const r = await call("POST", `/api/orders/${o2.id}/claim`, "buyer");
    expect(r.status).toBe(200);
    expect((await r.json()).status).toBe("claimed");
    await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
  });
});

describe("admin tắt cho người bán tự khai webhook", () => {
  it("người bán chỉ xem; đơn của mọi sạp gửi vào webhook chung và tag chủ sạp", async () => {
    await call("PUT", "/api/seller/notify", "seller", { webhook: HOOK }); // khai lúc còn được phép
    await call("PUT", "/api/seller/notify", "seller2", { webhook: HOOK });
    await saveSettings(db.sql, { sellerWebhooks: false, marketWebhook: SHARED }, null);

    expect(await (await call("GET", "/api/seller/notify", "seller")).json()).toEqual({ webhook: HOOK, allowed: false, shared: true });
    expect((await call("PUT", "/api/seller/notify", "seller", { webhook: null })).status).toBe(403);
    expect((await call("POST", "/api/seller/notify/test", "seller", { webhook: HOOK })).status).toBe(403);

    // sạp 1: chủ sạp có ID Google → tag; sạp 2 (seller2 không có ID Google) → không tag
    const o1 = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] })).json();
    await call("POST", `/api/orders/${o1.id}/claim`, "buyer");
    await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
    await db.sql`update stalls set pay_bank = '970436', pay_account = '0011009999999', pay_name = 'NGUYEN VAN HAI' where id = ${m.stall2}`;
    const o2 = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall2, items: [{ productId: m.coffee, qty: 1 }] })).json();
    await call("POST", `/api/orders/${o2.id}/claim`, "buyer");
    await vi.waitFor(() => expect(chat.sent).toHaveLength(2));
    expect(chat.sent.map((x) => x.url)).toEqual([SHARED, SHARED]);
    expect(chat.sent[0].text).toContain(`<users/${SELLER_GID}>`);
    expect(chat.sent[1].text).not.toContain("<users/");
  });

  it("tắt nhưng chưa khai webhook chung: không gửi", async () => {
    await call("PUT", "/api/seller/notify", "seller", { webhook: HOOK });
    await saveSettings(db.sql, { sellerWebhooks: false }, null);
    const o = await (await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] })).json();
    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(chat.sent).toEqual([]);
  });
});
