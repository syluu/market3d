import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createSubmission, deleteSubmission, listMine, updateSubmission } from "./submissions.ts";
import { NotFoundError } from "../admin/errors.ts";
import { suggestStep, type SubmissionInput } from "../../shared/auction.ts";

const AN = "00000000-0000-0000-0000-00000000a0e1";
const BINH = "00000000-0000-0000-0000-00000000a0e2";
const T0 = Date.parse("2026-12-01T13:00:00Z");
const IMG = "auction/11111111-1111-4111-8111-111111111111.webp";
const PAY = { bank: "970436", account: "0011001234567", name: "NGUYEN VAN AN" };

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from auction_lots`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role) values
    (${AN}, 'an@x.vn', 'An', 'user'), (${BINH}, 'binh@x.vn', 'Bình', 'user')`;
});

const input = (x: Partial<SubmissionInput> = {}): SubmissionInput => ({
  title: "Tai nghe", description: "Cũ", images: [IMG], startPrice: 100_000, payout: null, ...x,
});

describe("đăng ký món", () => {
  it("tạo món chờ duyệt với bước giá gợi ý, chưa khai tài khoản thì payout null", async () => {
    const m = await createSubmission(db.sql, AN, input(), T0);
    expect(m).toMatchObject({ status: "pending", payout: null, startPrice: 100_000, rejectReason: null, submittedAt: new Date(T0).toISOString() });
    const [row] = await db.sql`select step, reserve_price, submitted_by, created_by from auction_lots where id = ${m.id}`;
    expect(row).toMatchObject({ step: suggestStep(100_000), reserve_price: null, submitted_by: AN, created_by: AN });
  });

  it("lưu tài khoản nhận tiền; món thứ 11 chờ duyệt bị từ chối, người khác vẫn gửi được", async () => {
    const first = await createSubmission(db.sql, AN, input({ payout: PAY }), T0);
    expect(first.payout).toEqual(PAY);
    for (let i = 1; i < 10; i++) await createSubmission(db.sql, AN, input({ title: `Món ${i}` }), T0 + i);
    await expect(createSubmission(db.sql, AN, input(), T0)).rejects.toThrow(/10 món/);
    await createSubmission(db.sql, BINH, input(), T0);
    expect(await listMine(db.sql, AN)).toHaveLength(10);
  });

  it("listMine: chỉ món của mình, mới nhất trước, mọi trạng thái", async () => {
    const a = await createSubmission(db.sql, AN, input({ title: "Một" }), T0);
    const b = await createSubmission(db.sql, AN, input({ title: "Hai" }), T0 + 1000);
    await createSubmission(db.sql, BINH, input({ title: "Của Bình" }), T0);
    await db.sql`update auction_lots set status = 'rejected', reject_reason = 'Ảnh mờ' where id = ${a.id}`;
    const mine = await listMine(db.sql, AN);
    expect(mine.map((m) => m.id)).toEqual([b.id, a.id]);
    expect(mine[1]).toMatchObject({ status: "rejected", rejectReason: "Ảnh mờ" });
  });

  it("sửa món của mình (đổi giá thì tính lại bước); món của người khác → NotFoundError", async () => {
    const m = await createSubmission(db.sql, AN, input(), T0);
    const u = await updateSubmission(db.sql, AN, m.id, { title: "Tai nghe mới", startPrice: 5_000_000, payout: PAY }, T0);
    expect(u).toMatchObject({ title: "Tai nghe mới", startPrice: 5_000_000, payout: PAY });
    const [row] = await db.sql`select step from auction_lots where id = ${m.id}`;
    expect(row.step).toBe(suggestStep(5_000_000));
    expect((await updateSubmission(db.sql, AN, m.id, { payout: null }, T0)).payout).toBeNull();
    await expect(updateSubmission(db.sql, BINH, m.id, { title: "x" }, T0)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("món đã được admin chuyển khỏi chờ duyệt thì không sửa, không rút được", async () => {
    const m = await createSubmission(db.sql, AN, input(), T0);
    await db.sql`update auction_lots set status = 'draft' where id = ${m.id}`;
    await expect(updateSubmission(db.sql, AN, m.id, { title: "x" }, T0)).rejects.toThrow(/không sửa được/);
    await expect(deleteSubmission(db.sql, AN, m.id)).rejects.toThrow(/không rút được/);
    expect(await listMine(db.sql, AN)).toHaveLength(1);
  });

  it("rút món chờ duyệt / xóa món bị từ chối → biến mất; của người khác → NotFoundError", async () => {
    const a = await createSubmission(db.sql, AN, input(), T0);
    const b = await createSubmission(db.sql, AN, input({ title: "B" }), T0);
    await db.sql`update auction_lots set status = 'rejected', reject_reason = 'x' where id = ${b.id}`;
    await expect(deleteSubmission(db.sql, BINH, a.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteSubmission(db.sql, AN, a.id);
    await deleteSubmission(db.sql, AN, b.id);
    expect(await listMine(db.sql, AN)).toEqual([]);
  });
});
