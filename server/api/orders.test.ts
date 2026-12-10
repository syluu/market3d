import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { invalidateAllUsers } from "../userCache.ts";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { orderApiRoutes } from "./orders.ts";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { invalidateStockCache } from "../orders/payment.ts";
import { ADMIN, BUYER, SELLER, SELLER2, seedMarket, type Market } from "../test/orders.ts";
import { onUserNotice } from "../world.ts";
import type { UserNotice } from "../../shared/userNotice.ts";

type Who = "buyer" | "seller" | "seller2" | "admin";
let db: TestDb, server: Server, base = "", catalog: CatalogStore, m: Market;
const H = {} as Record<Who, Record<string, string>>;
/** Tin riêng room gửi cho người mua (world.userNotice). */
const notices: { userId: string; m: UserNotice }[] = [];
onUserNotice((userId, n) => { notices.push({ userId, m: n }); });

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  orderApiRoutes(app, { auth, sql: db.sql, onPaymentChanged: () => catalog.reload() });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const users: [Who, string, string][] = [
    ["buyer", BUYER, "mua@x.vn"], ["seller", SELLER, "ban@x.vn"], ["seller2", SELLER2, "ban2@x.vn"], ["admin", ADMIN, "boss@x.vn"],
  ];
  for (const [who, id, email] of users) {
    H[who] = { "Content-Type": "application/json", Authorization: "Bearer " + await signer.token(id, email) };
  }
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });
// seedMarket ghi thẳng DB (ngoài API) → xóa memo tồn kho để test không thấy số của test trước.
beforeEach(async () => { m = await seedMarket(db.sql); invalidateStockCache(); notices.length = 0; });

const call = (method: string, path: string, who?: Who, body?: unknown) =>
  fetch(base + path, { method, headers: who ? H[who] : {}, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (method: string, path: string, who?: Who, body?: unknown) => (await call(method, path, who, body)).json();
const buyTea = (qty = 1) => json("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty }] });

describe("quyền", () => {
  it("khách 401; user thường gọi /api/seller và /api/admin → 403", async () => {
    expect((await call("GET", "/api/orders")).status).toBe(401);
    expect((await call("GET", "/api/seller/orders", "buyer")).status).toBe(403);
    expect((await call("GET", "/api/admin/orders", "buyer")).status).toBe(403);
  });

  it("khách 401 trên /api/seller và /api/admin; người bán gọi /api/admin → 403", async () => {
    expect((await call("GET", "/api/seller/orders")).status).toBe(401);
    expect((await call("GET", "/api/admin/orders")).status).toBe(401);
    expect((await call("GET", "/api/admin/orders", "seller")).status).toBe(403);
  });

  it("người mua không đọc được đơn của người mua khác → 404", async () => {
    const r = await call("POST", "/api/orders", "seller2", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] });
    expect(r.status).toBe(201);
    const o = await r.json();
    expect((await call("GET", `/api/orders/${o.id}`, "buyer")).status).toBe(404);
    expect((await call("GET", `/api/orders/${o.id}`, "seller2")).status).toBe(200);
  });

  it("sạp bị xóa → người bán mất quyền /api/seller", async () => {
    expect((await call("GET", "/api/seller/orders", "seller")).status).toBe(200);
    await db.sql`update stalls set deleted_at = now() where id = ${m.stall1}`;
    invalidateAllUsers(); // sửa thẳng DB thay cho deleteStall (tự xóa bộ đệm đăng nhập)
    expect((await call("GET", "/api/seller/orders", "seller")).status).toBe(403);
  });

  it("tồn kho công khai, không cache", async () => {
    const r = await call("GET", `/api/stalls/${m.stall1}/stock`);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect((await r.json()).stock).toEqual({ [m.tea]: 5, [m.bread]: 1 });
  });
});

describe("memo tồn kho", () => {
  it("đọc lại trong 2 giây trả số đã memo; ghi qua API thì xóa memo", async () => {
    const stock = async () => (await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea];
    expect(await stock()).toBe(5);
    await db.sql`update products set stock = 9 where id = ${m.tea}`; // ghi ngoài API
    expect(await stock()).toBe(5);
    expect(await stock()).toBe(5);
    await buyTea(1); // đặt đơn → xóa memo, đọc lại từ DB: 9 - 1
    expect(await stock()).toBe(8);
    await db.sql`update products set stock = 20 where id = ${m.tea}`;
    expect(await stock()).toBe(8);
    await json("PUT", `/api/seller/products/${m.tea}/stock`, "seller", { stock: 7 });
    expect(await stock()).toBe(7);
  });
});

describe("luồng mua hàng", () => {
  it("đặt → báo đã chuyển → người bán xác nhận → giao; số liệu và CSV", async () => {
    const r = await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 2 }], note: "  ít đá " });
    expect(r.status).toBe(201);
    const o = await r.json();
    expect(o).toMatchObject({ status: "pending", total: 60000, note: "ít đá" });
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(3);
    expect((await json("GET", `/api/orders/${o.id}`, "buyer")).code).toBe(o.code);
    expect((await json("GET", "/api/orders", "buyer")).orders).toHaveLength(1);

    expect((await json("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe("claimed");
    expect((await json("GET", "/api/seller/orders", "seller")).orders.map((x: { id: number }) => x.id)).toEqual([o.id]);
    expect((await json("GET", "/api/seller/orders", "seller2")).orders).toEqual([]);
    expect((await call("POST", `/api/seller/orders/${o.id}/confirm`, "seller2")).status).toBe(404);
    expect((await json("POST", `/api/seller/orders/${o.id}/confirm`, "seller")).status).toBe("paid");
    expect((await json("POST", `/api/seller/orders/${o.id}/complete`, "seller")).status).toBe("completed");
    // Người mua được báo mỗi lần người bán đổi trạng thái (popup trong chợ).
    expect(notices.map((n) => [n.userId, n.m.kind, (n.m as { status: string }).status])).toEqual([
      [BUYER, "order", "paid"], [BUYER, "order", "completed"],
    ]);
    expect(notices[0].m).toMatchObject({ orderId: o.id, code: o.code, stall: expect.any(String), reason: null });

    const s = await json("GET", "/api/seller/stats", "seller");
    expect(s.totals).toMatchObject({ revenue: 60000, orders: 1, itemsSold: 2, openOrders: 0 });
    const a = await json("GET", "/api/admin/stats", "admin");
    expect(a.byStall.find((x: { stallId: number }) => x.stallId === m.stall1)).toMatchObject({ revenue: 60000, itemsSold: 2 });

    const csv = await call("GET", "/api/admin/orders.csv?status=all", "admin");
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
    const bytes = new Uint8Array(await csv.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM (Response.text() sẽ bỏ BOM nên đọc byte)
    expect(new TextDecoder().decode(bytes)).toContain(o.code);
  });

  it("người mua hủy được đơn của mình; người khác thì 404", async () => {
    const o = await buyTea();
    expect((await call("POST", `/api/orders/${o.id}/cancel`, "seller")).status).toBe(404);
    expect((await json("POST", `/api/orders/${o.id}/cancel`, "buyer")).status).toBe("cancelled");
    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(409);
  });

  it("hủy phía người bán cần lý do; hủy trả kho", async () => {
    const o = await buyTea(2);
    expect((await call("POST", `/api/seller/orders/${o.id}/reject`, "seller", {})).status).toBe(400);
    const r = await json("POST", `/api/seller/orders/${o.id}/reject`, "seller", { reason: "Không thấy tiền" });
    expect(r).toMatchObject({ status: "cancelled", cancelReason: "Không thấy tiền" });
    expect(notices).toEqual([{ userId: BUYER, m: expect.objectContaining({ kind: "order", orderId: o.id, status: "cancelled", reason: "Không thấy tiền" }) }]);
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(5);
  });

  it("chủ sạp tự mua → 400; sạp chưa có tài khoản → 409; khai tài khoản xong thì mua được", async () => {
    expect((await call("POST", "/api/orders", "seller", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] })).status).toBe(400);
    const coffee = { stallId: m.stall2, items: [{ productId: m.coffee, qty: 1 }] };
    expect((await call("POST", "/api/orders", "buyer", coffee)).status).toBe(409);
    expect((await json("GET", "/api/seller/payment", "seller2")).payment).toBeNull();
    const p = await json("PUT", "/api/seller/payment", "seller2", { bank: "970422", account: "123456789", name: "trần thị hai" });
    expect(p.payment).toEqual({ bank: "970422", account: "123456789", name: "TRAN THI HAI" });
    expect((await call("POST", "/api/orders", "buyer", coffee)).status).toBe(201);
  });

  it("catalog công khai báo sạp nào nhận đặt hàng; người bán khai / xóa tài khoản → catalog nạp lại ngay", async () => {
    await catalog.reload();
    const flag = (id: number) => catalog.current.catalog.stalls.find((s) => s.id === id)?.acceptsOrders;
    expect(flag(m.stall1)).toBe(true);
    expect(flag(m.stall2)).toBe(false); // cùng luật với lúc đặt đơn (409 "Sạp này chưa nhận thanh toán")
    await json("PUT", "/api/seller/payment", "seller2", { bank: "970422", account: "123456789", name: "tran thi hai" });
    expect(flag(m.stall2)).toBe(true);
    await json("PUT", "/api/seller/payment", "seller2", { bank: null });
    expect(flag(m.stall2)).toBe(false);
  });

  it("người bán sửa tồn kho sản phẩm của mình; sạp khác → 404; số âm → 400", async () => {
    expect(await json("PUT", `/api/seller/products/${m.tea}/stock`, "seller", { stock: 42 })).toEqual({ productId: m.tea, stock: 42 });
    expect((await call("PUT", `/api/seller/products/${m.tea}/stock`, "seller2", { stock: 1 })).status).toBe(404);
    expect((await call("PUT", `/api/seller/products/${m.tea}/stock`, "seller", { stock: -1 })).status).toBe(400);
  });

  it("admin xóa hẳn đơn (mọi trạng thái): đơn còn giữ hàng thì trả kho, đơn đã giao thì không; người mua không thấy nữa; người bán 403", async () => {
    const open = await buyTea(2);
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(3);
    expect((await call("DELETE", `/api/admin/orders/${open.id}`, "seller")).status).toBe(403);
    expect((await call("DELETE", `/api/admin/orders/${open.id}`, "admin")).status).toBe(204);
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(5);
    expect((await call("DELETE", `/api/admin/orders/${open.id}`, "admin")).status).toBe(404);

    const done = await buyTea(1);
    await call("POST", `/api/admin/orders/${done.id}/confirm`, "admin");
    await call("POST", `/api/admin/orders/${done.id}/complete`, "admin");
    expect((await call("DELETE", `/api/admin/orders/${done.id}`, "admin")).status).toBe(204);
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(4); // đã giao: hàng đã đi, không cộng lại
    expect((await json("GET", "/api/orders", "buyer")).orders).toEqual([]);
    expect((await json("GET", "/api/admin/orders?status=all", "admin")).orders).toEqual([]);
    const [log] = await db.sql`select action, target from admin_audit where action = 'order.remove' order by id desc limit 1`;
    expect(log).toEqual({ action: "order.remove", target: done.code });
  });

  it("admin lọc theo sạp, xác nhận thay người bán", async () => {
    const o = await buyTea();
    expect((await json("GET", `/api/admin/orders?stallId=${m.stall2}`, "admin")).orders).toEqual([]);
    expect((await json("GET", `/api/admin/orders?stallId=${m.stall1}`, "admin")).orders).toHaveLength(1);
    expect((await json("POST", `/api/admin/orders/${o.id}/confirm`, "admin")).status).toBe("paid");
    expect(notices.at(-1)).toMatchObject({ userId: BUYER, m: { kind: "order", orderId: o.id, status: "paid" } });
    expect((await call("GET", "/api/admin/orders?status=xyz", "admin")).status).toBe(400);
  });
});
