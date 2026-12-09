import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, BUYER2, SELLER, seedMarket, type Market } from "../test/orders.ts";
import { createOrder, expireOrders, getOrder, listBuyerOrders, transition } from "./orders.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { MAX_OPEN_ORDERS } from "../../shared/orders.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

const stockOf = async (id: number) => (await db.sql<{ stock: number }[]>`select stock from products where id = ${id}`)[0].stock;
const order = (buyer: string, items: [number, number][], stallId = m.stall1) =>
  createOrder(db.sql, buyer, { stallId, items: items.map(([productId, qty]) => ({ productId, qty })), note: "" });
const expireNow = (id: number) => db.sql`update orders set expires_at = now() - interval '1 second' where id = ${id}`;

describe("createOrder", () => {
  it("trừ kho, tính tổng theo giá trong DB, chép tài khoản nhận tiền", async () => {
    const o = await order(BUYER, [[m.tea, 2], [m.bread, 1]]);
    expect(o).toMatchObject({
      status: "pending", total: 80000,
      stall: { id: m.stall1, code: "A01", name: "SẠP MỘT" },
      buyer: { id: BUYER, name: "Người Mua", email: "mua@x.vn" },
      seller: { name: "Người Bán", email: "ban@x.vn" },
      payment: { bank: "970436", account: "0011001234567", name: "NGUYEN VAN BAN" },
    });
    expect(o.code).toMatch(/^M3D[A-HJ-NP-Z2-9]{6}$/);
    expect(o.items).toEqual([
      { productId: m.tea, name: "Trà sữa", price: 30000, qty: 2 },
      { productId: m.bread, name: "Bánh mì", price: 20000, qty: 1 },
    ]);
    expect(Date.parse(o.expiresAt) - Date.parse(o.createdAt)).toBe(15 * 60_000);
    expect(await stockOf(m.tea)).toBe(3);
    expect(await stockOf(m.bread)).toBe(0);
  });

  it("không đủ hàng → ConflictError, kho không đổi", async () => {
    await expect(order(BUYER, [[m.tea, 1], [m.bread, 2]])).rejects.toThrow(/chỉ còn 1/);
    expect(await stockOf(m.tea)).toBe(5);
    expect(await stockOf(m.bread)).toBe(1);
  });

  it("hai người tranh món cuối cùng → đúng một người mua được", async () => {
    const r = await Promise.allSettled([order(BUYER, [[m.bread, 1]]), order(BUYER2, [[m.bread, 1]])]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
    expect(await stockOf(m.bread)).toBe(0);
  });

  /** Đủ hàng cho MAX_OPEN_ORDERS + 1 đơn một món (seed chỉ có 5). */
  const plentyOfTea = () => db.sql`update products set stock = 50 where id = ${m.tea}`;

  it("tối đa MAX_OPEN_ORDERS đơn chờ thanh toán; hủy bớt thì đặt tiếp được", async () => {
    await plentyOfTea();
    const first = await order(BUYER, [[m.tea, 1]]);
    for (let i = 1; i < MAX_OPEN_ORDERS; i++) await order(BUYER, [[m.tea, 1]]);
    await expect(order(BUYER, [[m.tea, 1]])).rejects.toBeInstanceOf(ConflictError);
    await transition(db.sql, { buyerId: BUYER }, first.id, "cancel", { actorId: BUYER, reason: "Người mua hủy" });
    await expect(order(BUYER, [[m.tea, 1]])).resolves.toMatchObject({ status: "pending" });
  });

  it("đơn đã báo chuyển khoản (claimed) vẫn tính vào giới hạn", async () => {
    await plentyOfTea();
    for (let i = 0; i < MAX_OPEN_ORDERS; i++) {
      const o = await order(BUYER, [[m.tea, 1]]);
      await transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER });
    }
    await expect(order(BUYER, [[m.tea, 1]])).rejects.toThrow(new RegExp(`${MAX_OPEN_ORDERS} đơn chưa xong`));
    expect(await stockOf(m.tea)).toBe(50 - MAX_OPEN_ORDERS);
  });

  it("hai đơn song song cùng người mua khi chỉ còn một chỗ → đúng một đơn thành công", async () => {
    await plentyOfTea();
    for (let i = 1; i < MAX_OPEN_ORDERS; i++) await order(BUYER, [[m.tea, 1]]);
    const r = await Promise.allSettled([order(BUYER, [[m.tea, 1]]), order(BUYER, [[m.tea, 1]])]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
    expect(await stockOf(m.tea)).toBe(50 - MAX_OPEN_ORDERS);
  });

  it("món của sạp khác → 404; sạp chưa có tài khoản → 409; chủ sạp tự mua → 400", async () => {
    await expect(order(BUYER, [[m.coffee, 1]])).rejects.toBeInstanceOf(NotFoundError);
    await expect(order(BUYER, [[m.coffee, 1]], m.stall2)).rejects.toBeInstanceOf(ConflictError);
    await expect(order(SELLER, [[m.tea, 1]])).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("transition", () => {
  it("claim → confirm → complete, lưu người xác nhận", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    const c = await transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER });
    expect(c.status).toBe("claimed");
    expect(c.claimedAt).not.toBeNull();
    const p = await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
    expect(p.status).toBe("paid");
    expect(p.paidAt).not.toBeNull();
    const [{ confirmed_by }] = await db.sql<{ confirmed_by: string }[]>`select confirmed_by from orders where id = ${o.id}`;
    expect(confirmed_by).toBe(SELLER);
    expect((await transition(db.sql, { stallId: m.stall1 }, o.id, "complete", { actorId: SELLER })).status).toBe("completed");
    expect(await stockOf(m.tea)).toBe(4);
  });

  it("người mua khác hoặc sạp khác → 404", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { buyerId: BUYER2 }, o.id, "claim", { actorId: BUYER2 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(transition(db.sql, { stallId: m.stall2 }, o.id, "confirm", { actorId: SELLER })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("chuyển sai trạng thái → 409 kèm trạng thái hiện tại", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { admin: true }, o.id, "complete", { actorId: SELLER })).rejects.toThrow(/Chờ chuyển khoản/);
  });

  it("báo đã chuyển sau khi hết hạn → 409 'hết hạn'", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expireNow(o.id);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER })).rejects.toThrow(/hết hạn/);
  });

  it("người mua hủy → trả kho; hủy lần hai → 409", async () => {
    const o = await order(BUYER, [[m.tea, 2]]);
    const c = await transition(db.sql, { buyerId: BUYER }, o.id, "cancel", { actorId: BUYER, reason: "Người mua hủy" });
    expect(c).toMatchObject({ status: "cancelled", cancelReason: "Người mua hủy" });
    expect(await stockOf(m.tea)).toBe(5);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "cancel", { actorId: BUYER })).rejects.toBeInstanceOf(ConflictError);
    expect(await stockOf(m.tea)).toBe(5);
  });

  it("người bán hủy đơn đã thanh toán (đã hoàn tiền) → trả kho", async () => {
    const o = await order(BUYER, [[m.bread, 1]]);
    await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
    const r = await transition(db.sql, { stallId: m.stall1 }, o.id, "reject", { actorId: SELLER, reason: "Đã hoàn tiền" });
    expect(r.status).toBe("cancelled");
    expect(await stockOf(m.bread)).toBe(1);
  });

  it("người bán từ chối đơn pending và claimed → trả kho", async () => {
    const a = await order(BUYER, [[m.tea, 2]]);
    const r1 = await transition(db.sql, { stallId: m.stall1 }, a.id, "reject", { actorId: SELLER, reason: "Hết hàng" });
    expect(r1.status).toBe("cancelled");
    expect(await stockOf(m.tea)).toBe(5);
    const b = await order(BUYER, [[m.tea, 3]]);
    await transition(db.sql, { buyerId: BUYER }, b.id, "claim", { actorId: BUYER });
    expect(await stockOf(m.tea)).toBe(2);
    const r2 = await transition(db.sql, { stallId: m.stall1 }, b.id, "reject", { actorId: SELLER, reason: "Không thấy tiền" });
    expect(r2.status).toBe("cancelled");
    expect(await stockOf(m.tea)).toBe(5);
  });

  it("reject không có lý do → lỗi lập trình", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { stallId: m.stall1 }, o.id, "reject", { actorId: SELLER })).rejects.toThrow(/cần lý do/);
    expect(await stockOf(m.tea)).toBe(4);
  });

  it("xác nhận đơn đã hết hạn (sau expireOrders) → ConflictError, kho không đổi", async () => {
    const o = await order(BUYER, [[m.tea, 2]]);
    await expireNow(o.id);
    expect(await expireOrders(db.sql)).toBe(1);
    expect(await stockOf(m.tea)).toBe(5);
    await expect(transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER })).rejects.toBeInstanceOf(ConflictError);
    expect(await stockOf(m.tea)).toBe(5);
  });

  it("claim tranh với expireOrders trên đơn đã quá hạn → expired, trả kho đúng một lần", async () => {
    const o = await order(BUYER, [[m.tea, 2]]);
    await expireNow(o.id);
    const [c] = await Promise.allSettled([
      transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER }),
      expireOrders(db.sql),
    ]);
    expect(c.status).toBe("rejected");
    expect((c as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect((await getOrder(db.sql, { buyerId: BUYER }, o.id)).status).toBe("expired");
    expect(await stockOf(m.tea)).toBe(5);
  });

  it("người mua không được tự xác nhận (lỗi lập trình)", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "confirm", { actorId: BUYER })).rejects.toThrow(/không được/);
  });
});

describe("expireOrders", () => {
  it("pending quá hạn → expired + trả kho; claimed không bị đụng", async () => {
    const a = await order(BUYER, [[m.tea, 2]]);
    const b = await order(BUYER, [[m.tea, 1]]);
    await transition(db.sql, { buyerId: BUYER }, b.id, "claim", { actorId: BUYER });
    await expireNow(a.id);
    await expireNow(b.id);
    expect(await expireOrders(db.sql)).toBe(1);
    expect((await getOrder(db.sql, { buyerId: BUYER }, a.id)).status).toBe("expired");
    expect((await getOrder(db.sql, { buyerId: BUYER }, b.id)).status).toBe("claimed");
    expect(await stockOf(m.tea)).toBe(4);
    expect(await expireOrders(db.sql)).toBe(0);
  });
});

describe("đọc đơn", () => {
  it("listBuyerOrders chỉ đơn của mình, mới nhất trước; getOrder người khác → 404", async () => {
    const a = await order(BUYER, [[m.tea, 1]]);
    const b = await order(BUYER, [[m.bread, 1]]);
    await order(BUYER2, [[m.tea, 1]]);
    expect((await listBuyerOrders(db.sql, BUYER)).map((o) => o.id)).toEqual([b.id, a.id]);
    await expect(getOrder(db.sql, { buyerId: BUYER2 }, a.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
