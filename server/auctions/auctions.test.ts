import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { placeBid } from "./bids.ts";
import { auctionTick, type TickConfig } from "./scheduler.ts";
import { loadAuctionCatalog, loadAuctionPublic, loadLotPublic } from "./state.ts";
import {
  approveSubmission, cancelLot, createLot, deleteLot, listAdminLots, listLotBids, offerRunnerUp, parseRejectReason, parseVoidReason, rejectSubmission,
  relistLot, reorderLots, scheduleLot, setOwnerPaid, setPayStatus, unscheduleLot, updateLot, voidResult,
} from "./admin.ts";
import { claimLot, listWon } from "./buyer.ts";
import { AuctionHub } from "./hub.ts";
import { BID_GRACE_MS, type AuctionMessage, type LotInput } from "../../shared/auction.ts";
import { lotWonText, notifyLotClosed, notifyLotStarted } from "./notify.ts";
import { saveSettings } from "../settings.ts";
import { pendingCounts } from "../admin/pending.ts";
import { listMine } from "./submissions.ts";

const ADMIN = "00000000-0000-0000-0000-00000000a0c1";
const AN = "00000000-0000-0000-0000-00000000a0c2";
const BINH = "00000000-0000-0000-0000-00000000a0c3";
const T0 = Date.parse("2026-12-01T13:00:00Z");
const S = 1000;
const CFG: TickConfig = { resultSec: 20, chain: { enabled: false, gapSec: 30 } };
const PAY = { bank: "970436", account: "0011001234567", name: "CONG TY A" };

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from auction_lots`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role) values
    (${ADMIN}, 'boss@x.vn', 'Sếp', 'admin'), (${AN}, 'an@x.vn', 'An', 'user'), (${BINH}, 'binh@x.vn', 'Bình', 'user')`;
});

const input = (x: Partial<LotInput> = {}): LotInput => ({
  title: "Tai nghe", description: "", images: [], startPrice: 100_000, step: 10_000, reservePrice: null,
  durationSec: 300, extendWindowSec: 60, extendSec: 60, ...x,
});
/** Tạo món, lên lịch lúc `at`, chạy một nhịp lúc `at` → món live. */
async function liveLot(x: Partial<LotInput> = {}, at = T0) {
  const lot = await createLot(db.sql, input(x), ADMIN);
  await scheduleLot(db.sql, lot.id, new Date(at), at);
  const r = await auctionTick(db.sql, CFG, at);
  expect(r.started.map((s) => s.id)).toEqual([lot.id]);
  return lot.id;
}

describe("trả giá", () => {
  it("lần đầu ≥ khởi điểm, sau đó ≥ giá + bước; người đang dẫn được trả đè lên giá của mình", async () => {
    const id = await liveLot();
    await expect(placeBid(db.sql, id, AN, 90_000, T0 + S)).rejects.toThrow(/thấp nhất/);
    await placeBid(db.sql, id, AN, 100_000, T0 + S);
    await expect(placeBid(db.sql, id, BINH, 105_000, T0 + 2 * S)).rejects.toThrow(/110\.000/);
    await placeBid(db.sql, id, AN, 110_000, T0 + 3 * S); // tự trả đè
    const pub = (await loadLotPublic(db.sql, id))!;
    expect(pub).toMatchObject({ currentPrice: 110_000, bidCount: 2, leader: { id: AN, name: "An" } });
    expect(pub.recentBids.map((b) => b.amount)).toEqual([110_000, 100_000]);
  });

  it("hai người trả cùng giá cùng lúc: chỉ một người được, người kia nhận 409 (khóa dòng)", async () => {
    const id = await liveLot();
    const rs = await Promise.allSettled([
      placeBid(db.sql, id, AN, 100_000, T0 + S), placeBid(db.sql, id, BINH, 100_000, T0 + S),
    ]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((rs.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/thấp nhất/);
    const [{ n }] = await db.sql<{ n: number }[]>`select count(*)::int as n from auction_bids where lot_id = ${id}`;
    expect(n).toBe(1);
  });

  it("trả trong phút cuối thì cộng thêm 1 phút (cộng dồn); ngoài phút cuối thì không", async () => {
    const id = await liveLot(); // kết thúc lúc T0 + 300 s
    const early = await placeBid(db.sql, id, AN, 100_000, T0 + 100 * S);
    expect(early).toMatchObject({ extended: false, endsAt: new Date(T0 + 300 * S).toISOString() });
    const late = await placeBid(db.sql, id, BINH, 110_000, T0 + 260 * S); // còn 40 s
    expect(late).toMatchObject({ extended: true, endsAt: new Date(T0 + 360 * S).toISOString() });
  });

  it("từ chối món chưa bắt đầu, đã hết giờ (kể cả khi bộ lập lịch chưa kịp chốt), nháp, số tiền quá lớn", async () => {
    const draft = await createLot(db.sql, input(), ADMIN);
    await expect(placeBid(db.sql, draft.id, AN, 100_000, T0)).rejects.toThrow(/Không có/);
    await scheduleLot(db.sql, draft.id, new Date(T0 + 3600 * S), T0);
    await expect(placeBid(db.sql, draft.id, AN, 100_000, T0)).rejects.toThrow(/chưa bắt đầu/);
    const id = await liveLot({}, T0);
    await expect(placeBid(db.sql, id, AN, 100_000 + 10_000 * 101, T0 + S)).rejects.toThrow(/tối đa/);
    await expect(placeBid(db.sql, id, AN, 100_000, T0 + 300 * S)).rejects.toThrow(/kết thúc/);
  });

  it("lượt trả NHẬN trước giờ kết thúc vẫn hợp lệ dù xử lý muộn: bộ lập lịch chờ thêm BID_GRACE_MS mới chốt", async () => {
    const id = await liveLot({ extendWindowSec: 0, extendSec: 0 }); // kết thúc lúc T0 + 300 s, không cộng giờ
    // Bộ lập lịch chạy lúc T0 + 301 s (trong khoảng chờ): chưa chốt.
    expect((await auctionTick(db.sql, CFG, T0 + 301 * S, BID_GRACE_MS)).closed).toEqual([]);
    // Lượt bấm lúc T0 + 299,5 s, server xử lý xong sau giờ kết thúc → vẫn được.
    await placeBid(db.sql, id, AN, 100_000, T0 + 299_500);
    // Nhận sau giờ kết thúc → từ chối (kể cả khi món chưa chốt).
    await expect(placeBid(db.sql, id, BINH, 110_000, T0 + 300_500)).rejects.toThrow(/kết thúc/);
    const r = await auctionTick(db.sql, CFG, T0 + 300 * S + BID_GRACE_MS, BID_GRACE_MS);
    expect(r.closed).toEqual([{ id, result: "sold", winnerId: AN }]);
    const [lot] = (await listAdminLots(db.sql)).filter((l) => l.id === id);
    expect(lot.endedAt).toBe(new Date(T0 + 300 * S).toISOString()); // giờ chốt vẫn là giờ kết thúc
  });
});

describe("bộ lập lịch", () => {
  it("chốt khi hết giờ: người dẫn thắng, có mã chuyển khoản, chưa thanh toán", async () => {
    const id = await liveLot();
    await placeBid(db.sql, id, AN, 100_000, T0 + S);
    await placeBid(db.sql, id, BINH, 120_000, T0 + 2 * S);
    expect((await auctionTick(db.sql, CFG, T0 + 299 * S)).closed).toEqual([]);
    const r = await auctionTick(db.sql, CFG, T0 + 300 * S);
    expect(r.closed).toEqual([{ id, result: "sold", winnerId: BINH }]);
    const [lot] = (await listAdminLots(db.sql)).filter((l) => l.id === id);
    expect(lot).toMatchObject({ status: "ended", result: "sold", winner: { id: BINH }, finalPrice: 120_000, payStatus: "unpaid", payCode: `DG${id}` });
  });

  it("không ai trả → no_bids; chưa đạt giá sàn → reserve_not_met (không có người thắng)", async () => {
    const a = await liveLot();
    await auctionTick(db.sql, CFG, T0 + 300 * S);
    const b = await liveLot({ reservePrice: 500_000 }, T0 + 400 * S);
    await placeBid(db.sql, b, AN, 100_000, T0 + 401 * S);
    await auctionTick(db.sql, CFG, T0 + 700 * S);
    const lots = await listAdminLots(db.sql);
    expect(lots.find((l) => l.id === a)).toMatchObject({ result: "no_bids", winner: null, payStatus: null });
    expect(lots.find((l) => l.id === b)).toMatchObject({ result: "reserve_not_met", winner: null, payStatus: null });
  });

  it("mỗi lúc một món; món tới giờ khi món trước còn đấu thì chờ, rồi mở sau khoảng hiện kết quả", async () => {
    const a = await liveLot();
    const b = await createLot(db.sql, input({ title: "Món B" }), ADMIN);
    await scheduleLot(db.sql, b.id, new Date(T0 + 60 * S), T0);
    expect((await auctionTick(db.sql, CFG, T0 + 60 * S)).started).toEqual([]);
    const r = await auctionTick(db.sql, CFG, T0 + 300 * S); // A chốt
    expect(r.closed.map((c) => c.id)).toEqual([a]);
    expect(r.started).toEqual([]);
    expect(r.nextAt).toBe(T0 + 320 * S); // chờ 20 s hiện kết quả
    expect((await auctionTick(db.sql, CFG, T0 + 319 * S)).started).toEqual([]);
    expect((await auctionTick(db.sql, CFG, T0 + 320 * S)).started).toEqual([{ id: b.id, title: "Món B" }]);
  });

  it("nối tiếp tự động: món chốt xong thì món kế tiếp mở sau khoảng nghỉ, không chờ giờ hẹn muộn", async () => {
    const chain: TickConfig = { resultSec: 20, chain: { enabled: true, gapSec: 30 } };
    await liveLot();
    const b = await createLot(db.sql, input({ title: "B" }), ADMIN);
    await scheduleLot(db.sql, b.id, new Date(T0 + 7200 * S), T0);
    await auctionTick(db.sql, chain, T0 + 300 * S);
    expect((await auctionTick(db.sql, chain, T0 + 329 * S)).started).toEqual([]);
    expect((await auctionTick(db.sql, chain, T0 + 330 * S)).started.map((s) => s.id)).toEqual([b.id]);
  });

  it("chạy lại sau khi server tắt lâu: chốt món quá giờ (giờ chốt = giờ kết thúc) rồi mở món kế tiếp", async () => {
    const a = await liveLot();
    const b = await createLot(db.sql, input({ title: "B" }), ADMIN);
    await scheduleLot(db.sql, b.id, new Date(T0 + 400 * S), T0);
    const r = await auctionTick(db.sql, CFG, T0 + 3600 * S);
    expect(r.closed.map((c) => c.id)).toEqual([a]);
    expect(r.started.map((s) => s.id)).toEqual([b.id]);
  });

  it("DB không cho hai món cùng live", async () => {
    await liveLot();
    const b = await createLot(db.sql, input(), ADMIN);
    await expect(db.sql`update auction_lots set status = 'live', started_at = now(), ends_at = now() where id = ${b.id}`)
      .rejects.toThrow(/auction_one_live/);
  });
});

describe("trạng thái công khai", () => {
  it("không bao giờ lộ giá sàn; có món đang đấu, sắp đấu, kết quả vừa chốt + lúc hết hiện kết quả", async () => {
    const a = await liveLot({ reservePrice: 150_000 });
    await placeBid(db.sql, a, AN, 160_000, T0 + S);
    const up = await createLot(db.sql, input({ title: "Sau" }), ADMIN);
    await scheduleLot(db.sql, up.id, new Date(T0 + 3600 * S), T0);
    await createLot(db.sql, input({ title: "Nháp" }), ADMIN);
    let s = await loadAuctionPublic(db.sql, 20, T0 + 2 * S);
    expect(JSON.stringify(s)).not.toMatch(/reserve(Price|_price)/);
    expect(s.live).toMatchObject({ id: a, reserveMet: true, currentPrice: 160_000, startPrice: 100_000, step: 10_000 });
    expect(s.upcoming.map((l) => l.title)).toEqual(["Sau"]);
    // Món chưa mở: giấu giá khởi điểm / bước giá (công khai) nhưng admin vẫn thấy.
    expect(s.upcoming[0]).toMatchObject({ startPrice: null, step: null });
    expect(JSON.stringify(s.upcoming)).not.toContain("100000");
    expect(await loadLotPublic(db.sql, up.id)).toMatchObject({ startPrice: null, step: null });
    expect((await listAdminLots(db.sql)).find((l) => l.id === up.id)).toMatchObject({ startPrice: 100_000, step: 10_000 });
    expect(s.upcomingTotal).toBe(1);
    await auctionTick(db.sql, CFG, T0 + 300 * S);
    s = await loadAuctionPublic(db.sql, 20, T0 + 305 * S);
    expect(s.live).toBeNull();
    expect(s.lastResult).toMatchObject({ id: a, result: "sold", winner: { name: "An" }, finalPrice: 160_000 });
    expect(s.resultUntil).toBe(new Date(T0 + 320 * S).toISOString());
    expect((await loadAuctionPublic(db.sql, 20, T0 + 321 * S)).resultUntil).toBeNull();
    expect(await loadLotPublic(db.sql, (await listAdminLots(db.sql)).find((l) => l.title === "Nháp")!.id)).toBeNull();
  });

  it("danh sách đầy đủ: mọi món sắp đấu (quá UPCOMING_MAX) theo giờ hẹn, món đã xong mới nhất trước; không có nháp, món hủy trước khi mở, giá sàn", async () => {
    const a = await liveLot({ title: "Xong 1", reservePrice: 150_000 });
    await placeBid(db.sql, a, AN, 160_000, T0 + S);
    await auctionTick(db.sql, CFG, T0 + 300 * S);
    const b = await liveLot({ title: "Xong 2" }, T0 + 400 * S);
    await cancelLot(db.sql, b, "Hỏng", T0 + 410 * S);
    for (let i = 12; i >= 1; i--) {
      const l = await createLot(db.sql, input({ title: `Sắp ${i}` }), ADMIN);
      await scheduleLot(db.sql, l.id, new Date(T0 + (3600 + i) * S), T0);
    }
    const gone = await createLot(db.sql, input({ title: "Hủy sớm" }), ADMIN);
    await scheduleLot(db.sql, gone.id, new Date(T0 + 9000 * S), T0);
    await cancelLot(db.sql, gone.id, "", T0 + 500 * S);
    await createLot(db.sql, input({ title: "Nháp" }), ADMIN);

    const c = await loadAuctionCatalog(db.sql);
    expect(c.upcoming.map((l) => l.title)).toEqual(Array.from({ length: 12 }, (_, i) => `Sắp ${i + 1}`));
    expect(c.past.map((l) => [l.title, l.status])).toEqual([["Xong 2", "cancelled"], ["Xong 1", "ended"]]);
    expect(c.past[1]).toMatchObject({ result: "sold", winner: { name: "An" }, finalPrice: 160_000, startPrice: 100_000 });
    expect(c.upcoming.every((l) => l.startPrice === null && l.step === null)).toBe(true);
    expect(await loadLotPublic(db.sql, gone.id)).toMatchObject({ status: "cancelled", startPrice: null, step: null });
    expect(JSON.stringify(c)).not.toMatch(/reserve(Price|_price)/);
    const s = await loadAuctionPublic(db.sql, 20, T0 + 600 * S);
    expect([s.upcoming.length, s.upcomingTotal]).toEqual([10, 12]);
  });
});

describe("admin", () => {
  it("sửa / xóa chỉ khi chưa bắt đầu; giá sàn ≥ giá khởi điểm", async () => {
    const lot = await createLot(db.sql, input(), ADMIN);
    await expect(createLot(db.sql, input({ reservePrice: 50_000 }), ADMIN)).rejects.toThrow(/Giá sàn/);
    await expect(updateLot(db.sql, lot.id, { startPrice: 900_000, reservePrice: 800_000 })).rejects.toThrow(/Giá sàn/);
    expect(await updateLot(db.sql, lot.id, { title: "Mới", reservePrice: 300_000 })).toMatchObject({ title: "Mới", reservePrice: 300_000 });
    const id = await liveLot();
    await expect(updateLot(db.sql, id, { title: "x" })).rejects.toThrow(/chưa bắt đầu/);
    await expect(deleteLot(db.sql, id)).rejects.toThrow();
    await deleteLot(db.sql, lot.id);
  });

  it("Bắt đầu ngay = giờ bắt đầu là bây giờ (giờ quá khứ cũng thành bây giờ); về nháp", async () => {
    const lot = await createLot(db.sql, input(), ADMIN);
    expect((await scheduleLot(db.sql, lot.id, new Date(T0 - 999 * S), T0)).startsAt).toBe(new Date(T0).toISOString());
    expect((await unscheduleLot(db.sql, lot.id, T0)).status).toBe("draft");
    await expect(unscheduleLot(db.sql, lot.id, T0)).rejects.toThrow();
  });

  it("hủy món đang đấu: không có người thắng, giữ lượt trả; đấu lại tạo bản sao nháp", async () => {
    const id = await liveLot();
    await placeBid(db.sql, id, AN, 100_000, T0 + S);
    const c = await cancelLot(db.sql, id, "Nhầm giá", T0 + 10 * S);
    expect(c).toMatchObject({ wasLive: true, lot: { status: "cancelled", cancelReason: "Nhầm giá", winner: null } });
    expect(await listLotBids(db.sql, id)).toHaveLength(1);
    const copy = await relistLot(db.sql, id, ADMIN);
    expect(copy).toMatchObject({ status: "draft", title: "Tai nghe", bidCount: 0 });
    await expect(relistLot(db.sql, copy.id, ADMIN)).rejects.toThrow();
  });

  it("xếp thứ tự", async () => {
    const a = await createLot(db.sql, input({ title: "A" }), ADMIN);
    const b = await createLot(db.sql, input({ title: "B" }), ADMIN);
    await reorderLots(db.sql, [b.id, a.id]);
    expect((await listAdminLots(db.sql)).map((l) => l.title)).toEqual(["B", "A"]);
    await expect(reorderLots(db.sql, [a.id, a.id])).rejects.toThrow();
    await expect(reorderLots(db.sql, [999_999])).rejects.toThrow();
  });
});

describe("thanh toán", () => {
  async function wonBy(user: string) {
    const id = await liveLot();
    await placeBid(db.sql, id, user, 100_000, T0 + S);
    await auctionTick(db.sql, CFG, T0 + 300 * S);
    return id;
  }

  it("người thắng thấy món, báo đã chuyển khoản; người khác không báo được", async () => {
    const id = await wonBy(AN);
    expect(await listWon(db.sql, BINH, PAY)).toEqual([]);
    const [w] = await listWon(db.sql, AN, PAY);
    expect(w).toMatchObject({ payStatus: "unpaid", payCode: `DG${id}`, payment: PAY, lot: { finalPrice: 100_000 } });
    await expect(claimLot(db.sql, id, BINH, PAY)).rejects.toThrow(/không thắng/);
    await expect(claimLot(db.sql, id, AN, null)).rejects.toThrow(/tài khoản/);
    expect((await claimLot(db.sql, id, AN, PAY, T0 + 400 * S)).payStatus).toBe("claimed");
    expect((await claimLot(db.sql, id, AN, PAY, T0 + 500 * S)).payStatus).toBe("claimed");
  });

  it("hủy kết quả (người thắng không thanh toán): bắt buộc lý do, món rời giỏ người thắng, đấu lại được", async () => {
    const id = await wonBy(AN);
    expect(() => parseVoidReason({ reason: "  " })).toThrow(/lý do/);
    expect(() => parseVoidReason({})).toThrow(/lý do/);
    expect(parseVoidReason({ reason: " Quá  hạn " })).toBe("Quá hạn");
    const v = await voidResult(db.sql, id, "Không chuyển khoản sau 3 ngày", ADMIN, T0 + 400 * S);
    expect(v.userId).toBe(AN);
    expect(v.lot).toMatchObject({
      status: "ended", result: "void", winner: null, payStatus: null, payCode: null, finalPrice: null,
      voidReason: "Không chuyển khoản sau 3 ngày", voidCount: 1,
    });
    expect(await listWon(db.sql, AN, PAY)).toEqual([]);
    await expect(claimLot(db.sql, id, AN, PAY)).rejects.toThrow(/không thắng/);
    await expect(voidResult(db.sql, id, "x", ADMIN)).rejects.toThrow(/người thắng/); // hủy lần nữa
    expect((await loadLotPublic(db.sql, id))).toMatchObject({ result: "void", winner: null });
    const copy = await relistLot(db.sql, id, ADMIN);
    expect(copy).toMatchObject({ status: "draft", title: "Tai nghe" });
  });

  it("đã thanh toán thì không hủy kết quả được; món không bán được cũng không", async () => {
    const id = await wonBy(AN);
    await setPayStatus(db.sql, id, "paid", ADMIN);
    await expect(voidResult(db.sql, id, "x", ADMIN)).rejects.toThrow(/đã thanh toán/);
    await setPayStatus(db.sql, id, "claimed", ADMIN); // báo đã chuyển nhưng tiền không về → vẫn hủy được
    expect((await voidResult(db.sql, id, "Không thấy tiền", ADMIN)).lot.result).toBe("void");
    const b = await liveLot({}, T0 + 1000 * S);
    await auctionTick(db.sql, CFG, T0 + 1300 * S); // không ai trả
    await expect(voidResult(db.sql, b, "x", ADMIN)).rejects.toThrow(/người thắng/);
  });

  it("mời người giá cao kế tiếp: thành người thắng với giá cao nhất họ đã trả; hết người thì báo", async () => {
    const id = await liveLot();
    await placeBid(db.sql, id, BINH, 100_000, T0 + S);
    await placeBid(db.sql, id, AN, 110_000, T0 + 2 * S);
    await placeBid(db.sql, id, BINH, 120_000, T0 + 3 * S);
    await placeBid(db.sql, id, AN, 130_000, T0 + 4 * S);
    await auctionTick(db.sql, CFG, T0 + 300 * S);
    await expect(offerRunnerUp(db.sql, id, ADMIN)).rejects.toThrow(/hủy kết quả/); // chưa hủy
    await voidResult(db.sql, id, "An không trả tiền", ADMIN);
    const o = await offerRunnerUp(db.sql, id, ADMIN, T0 + 500 * S);
    expect(o.userId).toBe(BINH);
    expect(o.lot).toMatchObject({ result: "sold", winner: { id: BINH }, finalPrice: 120_000, payStatus: "unpaid", payCode: `DG${id}` });
    expect((await listWon(db.sql, BINH, PAY)).map((w) => w.lot.id)).toEqual([id]);
    // Bình cũng không trả → hủy lần hai, không còn ai (An đã bị hủy trước đó).
    expect((await voidResult(db.sql, id, "Bình cũng không trả", ADMIN)).lot.voidCount).toBe(2);
    await expect(offerRunnerUp(db.sql, id, ADMIN)).rejects.toThrow(/Không còn/);
  });

  it("admin đổi trạng thái tới / lùi: mốc thời gian theo đúng bước", async () => {
    const id = await wonBy(AN);
    const paid = await setPayStatus(db.sql, id, "paid", ADMIN, T0 + 400 * S);
    expect(paid).toMatchObject({ payStatus: "paid", claimedAt: expect.any(String), paidAt: expect.any(String), deliveredAt: null });
    const back = await setPayStatus(db.sql, id, "unpaid", ADMIN, T0 + 500 * S);
    expect(back).toMatchObject({ payStatus: "unpaid", claimedAt: null, paidAt: null });
    const noWinner = await createLot(db.sql, input(), ADMIN);
    await expect(setPayStatus(db.sql, noWinner.id, "paid", ADMIN)).rejects.toThrow(/không có người thắng/);
  });
});

describe("tin đấu giá công khai (Space chung)", () => {
  const HOOK = "https://chat.googleapis.com/v1/spaces/PUB/messages?key=k&token=t";
  let sent: string[] = [];
  const fake = async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)).text); return new Response("{}"); };
  beforeEach(async () => {
    sent = [];
    await saveSettings(db.sql, { auctionPublicWebhook: null, auctionPublicNotify: false, gateTitle: "Chợ Tết" }, null);
  });

  it("chỉ gửi khi bật công tắc VÀ có link", async () => {
    const id = await liveLot();
    await saveSettings(db.sql, { auctionPublicWebhook: HOOK }, null);
    await notifyLotStarted(db.sql, id, fake);
    expect(sent).toEqual([]); // có link, công tắc tắt
    await saveSettings(db.sql, { auctionPublicWebhook: null, auctionPublicNotify: true }, null);
    await notifyLotStarted(db.sql, id, fake);
    expect(sent).toEqual([]); // bật, chưa có link
    await saveSettings(db.sql, { auctionPublicWebhook: HOOK }, null);
    await notifyLotStarted(db.sql, id, fake);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("*Chợ Tết*");
    expect(sent[0]).toContain("Tai nghe");
  });

  it("món chốt có người thắng: tag Google ID, không lộ email / mã chuyển khoản; không ai trả → không có người thắng", async () => {
    await saveSettings(db.sql, { auctionPublicWebhook: HOOK, auctionPublicNotify: true }, null);
    await db.sql`update users set google_id = '987654' where id = ${AN}`;
    const id = await liveLot();
    await placeBid(db.sql, id, AN, 100_000, T0 + S);
    await auctionTick(db.sql, CFG, T0 + 400 * S);
    await notifyLotClosed(db.sql, id, fake);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("<users/987654>");
    expect(sent[0]).not.toContain("an@x.vn");
    expect(sent[0]).not.toMatch(/chuyển khoản|nội dung/i); // mã DG… là mã món công khai, nhưng không kèm hướng dẫn chuyển khoản

    const none = await liveLot({}, T0 + 500 * S);
    await auctionTick(db.sql, CFG, T0 + 900 * S);
    await notifyLotClosed(db.sql, none, fake);
    expect(sent[1]).toContain("không có người thắng");
  });
});

describe("hub", () => {
  it("tin Space chung tới Google Chat đúng thứ tự: chốt món A (có người thắng) trước, mở món B sau", async () => {
    const HOOK = "https://chat.googleapis.com/v1/spaces/PUB/messages?key=k&token=t";
    await saveSettings(db.sql, { auctionPublicWebhook: HOOK, auctionPublicNotify: true }, null);
    await db.sql`update users set google_id = '987654' where id = ${AN}`;
    const sent: string[] = [];
    // Tin chốt gửi chậm hơn (Google Chat phản hồi chậm) → nếu gửi song song thì tin mở tới trước.
    const fake = async (_u: string, init: RequestInit) => {
      const text = JSON.parse(String(init.body)).text as string;
      if (text.includes("đã chốt")) await new Promise((r) => setTimeout(r, 30));
      sent.push(text);
      return new Response("{}");
    };
    const hub = new AuctionHub({ sql: db.sql, now: () => T0 + 400 * S, publish: () => {}, config: async () => CFG, onWon: () => {}, fetch: fake, coalesceMs: 0 });
    const a = await liveLot();
    await placeBid(db.sql, a, AN, 100_000, T0 + S);
    const b = await createLot(db.sql, input({ title: "B" }), ADMIN);
    await scheduleLot(db.sql, b.id, new Date(T0 + 10 * S), T0);
    await hub.tick();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toContain(`DG${a} đã chốt`);
    expect(sent[1]).toContain(`DG${b.id} bắt đầu`);
    await saveSettings(db.sql, { auctionPublicWebhook: null, auctionPublicNotify: false }, null);
  });

  it("một nhịp vừa chốt món A vừa mở món B → onClosed(A) trước onStarted(B); món không ai trả cũng báo chốt", async () => {
    const calls: string[] = [];
    const hub = new AuctionHub({
      sql: db.sql, now: () => T0 + 400 * S, publish: () => {}, config: async () => CFG, onWon: () => {},
      onStarted: (id) => calls.push(`start:${id}`), onClosed: (id) => calls.push(`end:${id}`), coalesceMs: 0,
    });
    const a = await liveLot();
    const b = await createLot(db.sql, input({ title: "B" }), ADMIN);
    await scheduleLot(db.sql, b.id, new Date(T0 + 10 * S), T0);
    await hub.tick();
    expect(calls).toEqual([`end:${a}`, `start:${b.id}`]);
  });

  it("nhịp lập lịch mở / chốt món và phát tin start / end; trả giá phát trạng thái mới; chốt có người thắng → báo admin", async () => {
    let t = T0;
    const msgs: AuctionMessage[] = [];
    const won: number[] = [];
    const hub = new AuctionHub({ sql: db.sql, now: () => t, publish: (m) => msgs.push(m), config: async () => CFG, onWon: (id) => won.push(id) });
    const lot = await createLot(db.sql, input(), ADMIN);
    await scheduleLot(db.sql, lot.id, new Date(T0), T0);
    expect(await hub.tick()).toBe(true);
    expect(msgs.at(-1)).toMatchObject({ event: { type: "start", lotId: lot.id }, state: { live: { id: lot.id } } });
    expect(await hub.tick()).toBe(false); // vừa mở → nhịp sau xét lại nhưng chưa tới giờ chốt
    await placeBid(db.sql, lot.id, AN, 100_000, T0 + S);
    await hub.changed({ type: "bid", lotId: lot.id, name: "An", amount: 100_000, extended: false });
    expect((await hub.state()).live?.currentPrice).toBe(100_000);
    t = T0 + 300 * S;
    expect(await hub.tick()).toBe(false); // đúng giờ kết thúc: còn chờ BID_GRACE_MS
    t = T0 + 300 * S + BID_GRACE_MS;
    expect(await hub.tick()).toBe(true);
    expect(msgs.at(-1)).toMatchObject({ event: { type: "end", lotId: lot.id }, state: { live: null, lastResult: { winner: { id: AN } } } });
    expect(won).toEqual([lot.id]);
    // seq tăng dần, trạng thái và tin cùng seq
    const seqs = msgs.map((m) => m.seq!);
    expect(seqs.every((x, i) => i === 0 || x > seqs[i - 1])).toBe(true);
    expect(msgs.every((m) => m.state.seq === m.seq)).toBe(true);
  });

  it("nhiều lần đổi sát nhau → một lần đọc DB, một tin (đủ các việc theo thứ tự); GET trả bản cùng seq", async () => {
    let reads = 0;
    const msgs: AuctionMessage[] = [];
    const hub = new AuctionHub({
      sql: db.sql, now: () => T0, publish: (m) => msgs.push(m), onWon: () => {},
      config: async () => { reads++; return CFG; },
    });
    const id = await liveLot();
    const a = hub.changed({ type: "bid", lotId: id, name: "An", amount: 100_000, extended: false });
    const b = hub.changed({ type: "bid", lotId: id, name: "Bình", amount: 110_000, extended: false });
    expect(a).toBe(b);
    await a;
    expect(reads).toBe(1);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].events?.map((e) => (e as { name: string }).name)).toEqual(["An", "Bình"]);
    expect(msgs[0].event).toMatchObject({ name: "Bình" });
    expect((await hub.state()).seq).toBe(msgs[0].seq);
    // Đổi trong lúc đang đọc → đúng một lần đọc thêm sau đó, seq lớn hơn.
    const c = hub.changed();
    await new Promise((r) => setTimeout(r, 150)); // c đang đọc
    const d1 = hub.changed({ type: "update" });
    const d2 = hub.changed({ type: "update" });
    expect(d1).toBe(d2);
    await Promise.all([c, d1]);
    await hub.idle();
    expect(msgs).toHaveLength(3);
    expect(msgs[2].seq!).toBeGreaterThan(msgs[1].seq!);
  });

  it("đọc DB lỗi: không phát trạng thái rỗng, giữ việc chờ và gửi lại ở nhịp sau", async () => {
    let fail = false;
    const msgs: AuctionMessage[] = [];
    const hub = new AuctionHub({
      sql: db.sql, now: () => T0, publish: (m) => msgs.push(m), onWon: () => {}, coalesceMs: 0,
      config: async () => { if (fail) throw new Error("DB chậm"); return CFG; },
    });
    const id = await liveLot();
    await hub.changed({ type: "update" });
    expect(msgs).toHaveLength(1);
    fail = true;
    const kept = await hub.changed({ type: "end", lotId: id });
    expect(kept).toBe(msgs[0].state); // trạng thái tốt gần nhất, không phát
    expect(msgs).toHaveLength(1);
    fail = false;
    await hub.tick();
    await hub.idle();
    expect(msgs).toHaveLength(2);
    expect(msgs[1].events).toEqual([{ type: "end", lotId: id }]);
    expect(msgs[1].state.live?.id).toBe(id);
  });

  it("tin Google Chat khi chốt có người thắng: mã, giá, người thắng; không có PUBLIC_URL thì không kèm link", () => {
    const text = lotWonText({ id: 7, title: "Loa *xịn*", code: "DG7", amount: 1_200_000, winner: "An", email: "an@x.vn" }, "", "Chợ");
    expect(text).toContain("DG7");
    expect(text).toContain("1.200.000 đ");
    expect(text).toContain("An");
    expect(text).not.toContain("*xịn*");
    expect(text).not.toContain("<");
  });
});

/** Chèn thẳng một dòng do người dùng AN gửi. */
async function submitted(status: "pending" | "rejected" | "draft" = "pending") {
  const [r] = await db.sql<{ id: number }[]>`
    insert into auction_lots (title, start_price, step, duration_sec, status, submitted_by, owner_payout, submitted_at, reject_reason)
    values ('Món của An', 100000, 10000, 300, ${status}, ${AN}, ${db.sql.json(PAY)}, now(),
      ${status === "rejected" ? "Ảnh mờ" : null}) returning id`;
  return r.id;
}

describe("món người dùng đăng ký không công khai", () => {
  it("pending / rejected không có trong trạng thái, catalog, chi tiết; không trả giá được", async () => {
    const p = await submitted("pending"), r = await submitted("rejected");
    const pub = await loadAuctionPublic(db.sql, 20, T0);
    const cat = await loadAuctionCatalog(db.sql);
    const ids = [pub.live, ...pub.upcoming, pub.lastResult, ...cat.upcoming, ...cat.past].map((l) => l?.id);
    expect(ids).not.toContain(p); expect(ids).not.toContain(r);
    expect(await loadLotPublic(db.sql, p)).toBeNull();
    expect(await loadLotPublic(db.sql, r)).toBeNull();
    await expect(placeBid(db.sql, p, BINH, 100_000, T0)).rejects.toThrow(/Không có món/);
    await expect(placeBid(db.sql, r, BINH, 100_000, T0)).rejects.toThrow(/Không có món/);
  });
  it("LotPublic không bao giờ có danh tính chủ món / tài khoản nhận tiền", async () => {
    const id = await submitted("pending");
    await db.sql`update auction_lots set status = 'scheduled', starts_at = ${new Date(T0)} where id = ${id}`;
    await auctionTick(db.sql, CFG, T0);
    await placeBid(db.sql, id, BINH, 100_000, T0 + S);
    const lot = await loadLotPublic(db.sql, id);
    expect(lot?.status).toBe("live");
    expect(JSON.stringify(lot)).not.toMatch(/owner|submitted|0011001234567|an@x\.vn/);
  });
  it("admin thấy món chờ duyệt kèm người gửi", async () => {
    const p = await submitted("pending");
    expect((await listAdminLots(db.sql)).find((l) => l.id === p))
      .toMatchObject({ status: "pending", submittedBy: { id: AN, name: "An", email: "an@x.vn" }, ownerPayout: PAY });
  });
  it("đấu lại giữ chủ món và tài khoản nhận tiền", async () => {
    const id = await submitted("pending");
    await db.sql`update auction_lots set status = 'cancelled' where id = ${id}`;
    const copy = await relistLot(db.sql, id, ADMIN);
    expect(copy.submittedBy?.id).toBe(AN);
    expect(copy.ownerPayout).toEqual(PAY);
  });
  it("pendingCounts.auctions cộng món chờ duyệt", async () => {
    await submitted("pending");
    expect((await pendingCounts(db.sql)).auctions).toBe(1);
  });
  it("từ chối bắt buộc có lý do", async () => {
    await expect(db.sql`insert into auction_lots (title, start_price, step, duration_sec, status)
      values ('x', 1, 1000, 300, 'rejected')`).rejects.toThrow();
  });
});

describe("duyệt / từ chối / đã trả chủ món", () => {
  it("duyệt → nháp, lên lịch được; duyệt lần hai → lỗi", async () => {
    const id = await submitted("pending");
    const lot = await approveSubmission(db.sql, id, ADMIN, T0);
    expect(lot.status).toBe("draft");
    expect(lot.sort).toBeGreaterThan(0);
    const [row] = await db.sql<{ reviewed_by: string; reviewed_at: Date }[]>`select reviewed_by, reviewed_at from auction_lots where id = ${id}`;
    expect(row.reviewed_by).toBe(ADMIN);
    expect(row.reviewed_at.getTime()).toBe(T0);
    expect((await scheduleLot(db.sql, id, new Date(T0 + 60 * S), T0)).status).toBe("scheduled");
    await expect(approveSubmission(db.sql, id, ADMIN, T0)).rejects.toThrow(/chờ duyệt/);
    await expect(approveSubmission(db.sql, 999999, ADMIN, T0)).rejects.toThrow(/Không có món/);
  });
  it("scheduleLot không lên lịch được món chưa duyệt; updateLot sửa được món chờ duyệt", async () => {
    const id = await submitted("pending");
    await expect(scheduleLot(db.sql, id, new Date(T0), T0)).rejects.toThrow(/nháp/);
    expect((await updateLot(db.sql, id, { title: "Sửa bởi admin" }, T0)).title).toBe("Sửa bởi admin");
  });
  it("từ chối: bắt buộc lý do ≤ 200 ký tự; chủ món thấy lý do; từ chối lần hai → lỗi", async () => {
    expect(() => parseRejectReason({})).toThrow(/lý do/);
    expect(() => parseRejectReason({ reason: "  " })).toThrow(/lý do/);
    expect(() => parseRejectReason({ reason: "x".repeat(201) })).toThrow(/200/);
    expect(parseRejectReason({ reason: "  Ảnh   mờ " })).toBe("Ảnh mờ");
    const id = await submitted("pending");
    const lot = await rejectSubmission(db.sql, id, "Ảnh mờ", ADMIN, T0);
    expect(lot).toMatchObject({ status: "rejected", rejectReason: "Ảnh mờ" });
    expect((await listMine(db.sql, AN)).find((m) => m.id === id)).toMatchObject({ status: "rejected", rejectReason: "Ảnh mờ" });
    await expect(rejectSubmission(db.sql, id, "x", ADMIN, T0)).rejects.toThrow(/chờ duyệt/);
    await expect(approveSubmission(db.sql, id, ADMIN, T0)).rejects.toThrow(/chờ duyệt/);
    await deleteLot(db.sql, id);
  });
  it("đã trả chủ món: chỉ khi người thắng đã thanh toán; bỏ đánh dấu xóa mốc", async () => {
    const id = await submitted("draft");
    await scheduleLot(db.sql, id, new Date(T0), T0);
    await auctionTick(db.sql, CFG, T0);
    await placeBid(db.sql, id, BINH, 100_000, T0 + S);
    await auctionTick(db.sql, CFG, T0 + 301 * S);
    await expect(setOwnerPaid(db.sql, id, true, ADMIN, T0)).rejects.toThrow(/đã thanh toán/); // chưa claim: pay_status null
    await setPayStatus(db.sql, id, "unpaid", ADMIN, T0 + 303 * S);
    await expect(setOwnerPaid(db.sql, id, true, ADMIN, T0)).rejects.toThrow("Chỉ đánh dấu được khi người thắng đã thanh toán");
    await setPayStatus(db.sql, id, "paid", ADMIN, T0 + 304 * S);
    const on = await setOwnerPaid(db.sql, id, true, ADMIN, T0 + 305 * S);
    expect(on.ownerPaidAt).toBe(new Date(T0 + 305 * S).toISOString());
    // không hồi quy: đã thanh toán thì vẫn không hủy kết quả được
    await expect(voidResult(db.sql, id, "x", ADMIN, T0 + 306 * S)).rejects.toThrow(/đã thanh toán/);
    const off = await setOwnerPaid(db.sql, id, false, ADMIN, T0 + 307 * S);
    expect(off.ownerPaidAt).toBeNull();
    const [row] = await db.sql<{ owner_paid_by: string | null }[]>`select owner_paid_by from auction_lots where id = ${id}`;
    expect(row.owner_paid_by).toBeNull();
  });
  it("món admin tự tạo (không chủ) không đánh dấu được", async () => {
    const id = await liveLot();
    await placeBid(db.sql, id, BINH, 100_000, T0 + S);
    await auctionTick(db.sql, CFG, T0 + 301 * S);
    await setPayStatus(db.sql, id, "paid", ADMIN, T0 + 302 * S);
    await expect(setOwnerPaid(db.sql, id, true, ADMIN, T0 + 303 * S)).rejects.toThrow(/đã thanh toán/);
  });
});
