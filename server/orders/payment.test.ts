import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, seedMarket, type Market } from "../test/orders.ts";
import { getPayment, setPayment, setStock, stallStock } from "./payment.ts";
import { createOrder } from "./orders.ts";
import { NotFoundError } from "../admin/errors.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

describe("tài khoản nhận tiền", () => {
  it("đọc, đặt, xóa; đặt xong thì sạp nhận đơn được", async () => {
    expect(await getPayment(db.sql, m.stall1)).toEqual({ bank: "970436", account: "0011001234567", name: "NGUYEN VAN BAN" });
    expect(await getPayment(db.sql, m.stall2)).toBeNull();
    const p = { bank: "970422", account: "123456789", name: "TRAN THI HAI" };
    expect(await setPayment(db.sql, m.stall2, p)).toEqual(p);
    const o = await createOrder(db.sql, BUYER, { stallId: m.stall2, items: [{ productId: m.coffee, qty: 1 }], note: "" });
    expect(o.payment).toEqual(p);
    await setPayment(db.sql, m.stall2, null);
    expect(await getPayment(db.sql, m.stall2)).toBeNull();
    // Đơn đã tạo giữ nguyên thông tin cũ
    const [{ pay_account }] = await db.sql<{ pay_account: string }[]>`select pay_account from orders where id = ${o.id}`;
    expect(pay_account).toBe("123456789");
  });

  it("sạp đã gỡ → 404", async () => {
    await db.sql`update stalls set deleted_at = now() where id = ${m.stall2}`;
    await expect(getPayment(db.sql, m.stall2)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setPayment(db.sql, m.stall2, null)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("tồn kho", () => {
  it("người bán sửa kho sản phẩm của mình; sạp khác hoặc đã xóa → 404", async () => {
    expect(await setStock(db.sql, m.stall1, m.tea, 42)).toEqual({ productId: m.tea, stock: 42 });
    await expect(setStock(db.sql, m.stall2, m.tea, 1)).rejects.toBeInstanceOf(NotFoundError);
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    await expect(setStock(db.sql, m.stall1, m.bread, 1)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("stallStock: chỉ sản phẩm còn bán", async () => {
    expect(await stallStock(db.sql, m.stall1)).toEqual({ [m.tea]: 5, [m.bread]: 1 });
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    expect(await stallStock(db.sql, m.stall1)).toEqual({ [m.tea]: 5 });
    expect(await stallStock(db.sql, 999999)).toEqual({});
  });
});
