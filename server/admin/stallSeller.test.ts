import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, SELLER, seedMarket, type Market } from "../test/orders.ts";
import { createOrder, transition } from "../orders/orders.ts";
import { listOrders, sellerStats } from "../orders/reports.ts";
import { parseListQuery } from "../orders/validate.ts";
import { deleteStall, listStalls, openOrderCount, updateStall } from "./stalls.ts";
import { ConflictError, ForbiddenError } from "./errors.ts";
import { vnToday } from "../../shared/orders.ts";

/** Đổi người bán / gỡ sạp khi sạp có đơn: tiền đi vào tài khoản của người bán → không được đổi khi còn đơn chưa xong. */
let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  m = await seedMarket(db.sql);
  await db.sql`update stalls set notify_webhook = 'https://chat.googleapis.com/v1/spaces/X/messages?key=k&token=t' where id = ${m.stall1}`;
});

const order = () => createOrder(db.sql, BUYER, { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }], note: "" });
const stallRow = async () => (await db.sql<{ pay_bank: string | null; pay_account: string | null; notify_webhook: string | null; seller_since: Date | null }[]>`
  select pay_bank, pay_account, notify_webhook, seller_since from stalls where id = ${m.stall1}`)[0];

describe("đổi người bán", () => {
  it("còn đơn chờ chuyển khoản / chờ xác nhận / đã trả tiền chưa giao → 409, không đổi gì", async () => {
    const o = await order();
    for (const step of [null, "claim", "confirm"] as const) {
      if (step === "claim") await transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER });
      if (step === "confirm") await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
      expect(await openOrderCount(db.sql, m.stall1)).toBe(1);
      await expect(updateStall(db.sql, m.stall1, { sellerEmail: "moi@x.vn" })).rejects.toBeInstanceOf(ConflictError);
      await expect(updateStall(db.sql, m.stall1, { sellerEmail: null })).rejects.toThrow(/1 đơn chưa xong/);
    }
    expect((await listStalls(db.sql)).find((s) => s.id === m.stall1)).toMatchObject({ sellerEmail: "ban@x.vn", openOrders: 1 });
    expect((await stallRow()).pay_account).toBe("0011001234567");
    // Đổi tên vẫn được, gán lại đúng người bán hiện tại cũng được.
    await updateStall(db.sql, m.stall1, { name: "TÊN MỚI", sellerEmail: "ban@x.vn" });
  });

  it("đơn chờ chuyển khoản để lâu vẫn tính (không tự hết hạn); người bán từ chối thì hết", async () => {
    const o = await order();
    await db.sql`update orders set created_at = now() - interval '30 days' where id = ${o.id}`;
    expect(await openOrderCount(db.sql, m.stall1)).toBe(1);
    await transition(db.sql, { stallId: m.stall1 }, o.id, "reject", { actorId: SELLER, reason: "Đơn treo" });
    expect(await openOrderCount(db.sql, m.stall1)).toBe(0);
  });

  it("hết đơn chưa xong → đổi được: xóa tài khoản nhận tiền, webhook; người bán mới chỉ thấy đơn từ lúc nhận sạp", async () => {
    const o = await order();
    await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
    await transition(db.sql, { stallId: m.stall1 }, o.id, "complete", { actorId: SELLER });
    const seen: unknown[] = [];
    await updateStall(db.sql, m.stall1, { sellerEmail: "mua2@x.vn" }, { onSellerChanged: (c) => seen.push(c) });
    expect(seen).toEqual([{ from: "ban@x.vn", to: "mua2@x.vn" }]);
    const row = await stallRow();
    expect(row).toMatchObject({ pay_bank: null, pay_account: null, notify_webhook: null });
    expect(row.seller_since).toBeInstanceOf(Date);

    // Người bán mới (trang người bán) không thấy đơn / doanh thu cũ; admin vẫn thấy.
    const sellerQ = { ...parseListQuery({ status: "all" }, false), stallId: m.stall1 };
    expect(await listOrders(db.sql, sellerQ)).toEqual([]);
    expect((await listOrders(db.sql, { ...parseListQuery({ status: "all" }, true), stallId: m.stall1 })).map((x) => x.id)).toEqual([o.id]);
    const today = vnToday();
    const st = await sellerStats(db.sql, m.stall1, { from: today, to: today });
    expect(st.totals.orders).toBe(0);
    expect(st.byProduct.find((p) => p.productId === m.tea)?.qty).toBe(0);

    // Sạp chưa có tài khoản → người mua chưa đặt được (không chuyển nhầm vào tài khoản người cũ).
    await expect(order()).rejects.toThrow(/chưa nhận thanh toán/);
  });

  it("cộng tác viên (allowSellerChange: false) → ForbiddenError; sửa tên vẫn được", async () => {
    await expect(updateStall(db.sql, m.stall1, { sellerEmail: "moi@x.vn" }, { allowSellerChange: false }))
      .rejects.toBeInstanceOf(ForbiddenError);
    const s = await updateStall(db.sql, m.stall1, { name: "CTV SỬA", sellerEmail: "ban@x.vn" }, { allowSellerChange: false });
    expect(s).toMatchObject({ name: "CTV SỬA", sellerEmail: "ban@x.vn" });
  });
});

describe("gỡ sạp", () => {
  it("còn đơn chưa xong → 409 kèm số đơn; force → gỡ được, đơn vẫn còn", async () => {
    const o = await order();
    await expect(deleteStall(db.sql, m.stall1)).rejects.toThrow(/1 đơn chưa xong/);
    expect((await listStalls(db.sql)).some((s) => s.id === m.stall1)).toBe(true);
    await deleteStall(db.sql, m.stall1, { force: true });
    expect((await listStalls(db.sql)).some((s) => s.id === m.stall1)).toBe(false);
    expect((await listOrders(db.sql, { statuses: null })).map((x) => x.id)).toEqual([o.id]);
  });

  it("không có đơn chưa xong → gỡ luôn", async () => {
    await deleteStall(db.sql, m.stall2);
    expect((await listStalls(db.sql)).map((s) => s.id)).toEqual([m.stall1]);
  });
});
