import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, BUYER2, SELLER, seedMarket, type Market } from "../test/orders.ts";
import { createOrder, transition } from "./orders.ts";
import { adminStats, listOrders, ordersCsv, sellerStats } from "./reports.ts";
import type { OrderView } from "../../shared/orders.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

const order = (buyer: string, productId: number, qty: number) =>
  createOrder(db.sql, buyer, { stallId: m.stall1, items: [{ productId, qty }], note: "" });
/** Xác nhận rồi đặt paid_at cố định để kiểm tra chia ngày theo giờ VN. */
async function paidAt(o: OrderView, at: string) {
  await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
  await db.sql`update orders set paid_at = ${at} where id = ${o.id}`;
}

describe("listOrders", () => {
  it("lọc theo trạng thái, sạp, từ khóa; đơn đang mở lên đầu", async () => {
    const a = await order(BUYER, m.tea, 1);
    const b = await order(BUYER2, m.tea, 1);
    await transition(db.sql, { stallId: m.stall1 }, a.id, "confirm", { actorId: SELLER });
    expect((await listOrders(db.sql, { statuses: ["pending", "claimed"] })).map((o) => o.id)).toEqual([b.id]);
    expect((await listOrders(db.sql, { statuses: null })).map((o) => o.id)).toEqual([b.id, a.id]);
    expect(await listOrders(db.sql, { statuses: null, stallId: m.stall2 })).toEqual([]);
    expect((await listOrders(db.sql, { statuses: null, q: a.code.slice(2).toLowerCase() })).map((o) => o.id)).toEqual([a.id]);
    expect((await listOrders(db.sql, { statuses: null, q: "mua2@" })).map((o) => o.id)).toEqual([b.id]);
    expect(await listOrders(db.sql, { statuses: null, q: "%" })).toEqual([]);
  });

  it("lọc theo ngày đặt (giờ VN)", async () => {
    const a = await order(BUYER, m.tea, 1);
    await db.sql`update orders set created_at = '2026-11-20T17:30:00Z' where id = ${a.id}`; // 21/11 00:30 VN
    expect(await listOrders(db.sql, { statuses: null, range: { from: "2026-11-20", to: "2026-11-20" } })).toEqual([]);
    expect((await listOrders(db.sql, { statuses: null, range: { from: "2026-11-21", to: "2026-11-21" } })).map((o) => o.id)).toEqual([a.id]);
  });
});

describe("số liệu", () => {
  it("doanh thu theo paid_at giờ VN, đã bán, đang chờ, theo sản phẩm và theo sạp", async () => {
    const o1 = await order(BUYER, m.tea, 2);    // 60.000
    const o2 = await order(BUYER2, m.bread, 1); // 20.000
    await order(BUYER, m.tea, 1);               // đang chờ 30.000
    await paidAt(o1, "2026-11-20T17:30:00Z");   // 21/11 00:30 VN
    await paidAt(o2, "2026-11-21T16:59:00Z");   // 21/11 23:59 VN
    const range = { from: "2026-11-21", to: "2026-11-21" };

    const s = await sellerStats(db.sql, m.stall1, range);
    expect(s.totals).toEqual({ revenue: 80000, orders: 2, itemsSold: 3, openOrders: 1, openAmount: 30000 });
    expect(s.byDay).toEqual([{ day: "2026-11-21", revenue: 80000, orders: 2 }]);
    expect(s.byProduct).toEqual([
      { productId: m.tea, name: "Trà sữa", qty: 2, revenue: 60000, stock: 2 },
      { productId: m.bread, name: "Bánh mì", qty: 1, revenue: 20000, stock: 0 },
    ]);

    expect((await sellerStats(db.sql, m.stall1, { from: "2026-11-20", to: "2026-11-20" })).totals.revenue).toBe(0);

    const a = await adminStats(db.sql, range);
    expect(a.totals.revenue).toBe(80000);
    expect(a.byStall).toEqual([
      { stallId: m.stall1, code: "A01", name: "SẠP MỘT", revenue: 80000, orders: 2, itemsSold: 3, openOrders: 1 },
      { stallId: m.stall2, code: "B01", name: "SẠP HAI", revenue: 0, orders: 0, itemsSold: 0, openOrders: 0 },
    ]);
  });

  it("sản phẩm đã xóa nhưng từng bán vẫn có trong byProduct (stock = null)", async () => {
    const o = await order(BUYER, m.bread, 1);
    await paidAt(o, "2026-11-21T03:00:00Z");
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    const s = await sellerStats(db.sql, m.stall1, { from: "2026-11-21", to: "2026-11-21" });
    expect(s.byProduct).toContainEqual({ productId: m.bread, name: "Bánh mì", qty: 1, revenue: 20000, stock: null });
  });
});

describe("ordersCsv", () => {
  it("BOM, escape dấu phẩy/ngoặc kép, chống chèn công thức", () => {
    const o: OrderView = {
      id: 1, code: "M3DAAAAAA", status: "paid",
      stall: { id: 1, code: "A01", name: "SẠP, MỘT" },
      buyer: { id: "x", name: '=HYPERLINK("x")', email: "a@x.vn" }, seller: null,
      items: [{ productId: 1, name: "Trà", price: 30000, qty: 2 }],
      total: 60000, note: "", payment: { bank: "970436", account: "1", name: "A" },
      createdAt: "2026-11-20T17:30:00.000Z", expiresAt: "2026-11-20T17:45:00.000Z",
      claimedAt: null, paidAt: "2026-11-20T17:35:00.000Z", completedAt: null, cancelledAt: null, cancelReason: null,
    };
    const csv = ordersCsv([o]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [head, row] = csv.slice(1).split("\r\n");
    expect(head.startsWith("Mã đơn,Sạp,Tên sạp")).toBe(true);
    expect(row).toBe(`M3DAAAAAA,A01,"SẠP, MỘT","'=HYPERLINK(""x"")",a@x.vn,Trà x2,60000,Đã thanh toán,2026-11-21 00:30:00,2026-11-21 00:35:00,,`);
  });

  it("chặn công thức bắt đầu bằng tab/CR", () => {
    const o: OrderView = {
      id: 1, code: "M3DAAAAAA", status: "paid",
      stall: { id: 1, code: "A01", name: "S" },
      buyer: { id: "x", name: "\t=1+1", email: "a@x.vn" }, seller: null,
      items: [{ productId: 1, name: "Trà", price: 30000, qty: 2 }],
      total: 60000, note: "", payment: { bank: "970436", account: "1", name: "A" },
      createdAt: "2026-11-20T17:30:00.000Z", expiresAt: "2026-11-20T17:45:00.000Z",
      claimedAt: null, paidAt: null, completedAt: null, cancelledAt: null, cancelReason: null,
    };
    expect(ordersCsv([o])).toContain(",'\t=1+1,a@x.vn,");
    expect(ordersCsv([{ ...o, buyer: { ...o.buyer, name: "\r=1+1" } }])).toContain(',"\'\r=1+1",a@x.vn,');
  });
});
