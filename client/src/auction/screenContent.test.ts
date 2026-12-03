import { describe, expect, it } from "vitest";
import { AuctionScreenContent, SOON_MS } from "./screenContent.ts";
import { SlideshowContent } from "../stageScreen.ts";
import { EMPTY_AUCTION, type AuctionPublic, type LotPublic } from "../../../shared/auction.ts";

const NOW = Date.now(); // showingResult so với giờ thật (serverNow)
const lot = (x: Partial<LotPublic> = {}): LotPublic => ({
  id: 1, title: "Loa", description: "", images: ["auction/a.webp"], startPrice: 100_000, step: 10_000, durationSec: 300,
  extendWindowSec: 60, extendSec: 60, status: "live", startsAt: null, endsAt: new Date(NOW + 125_000).toISOString(), endedAt: null,
  currentPrice: null, bidCount: 0, leader: null, reserveMet: null, recentBids: [], result: null, cancelReason: null,
  winner: null, finalPrice: null, ...x,
});
const slides = new SlideshowContent([{ image: "", title: "Slide", caption: "" }], 8, "", "CHỢ");
const make = (s: AuctionPublic) => new AuctionScreenContent(slides, () => s, "https://img/");

describe("màn hình sân khấu ở chế độ đấu giá", () => {
  it("không có gì đấu giá → slide như cũ", () => {
    expect(make(EMPTY_AUCTION).frameAt(NOW)).toMatchObject({ title: "Slide" });
    expect(make(EMPTY_AUCTION).frameAt(NOW).auction).toBeUndefined();
  });

  it("đang đấu: ảnh + giá + đồng hồ; đổi giá / sang giây mới chỉ vẽ lại (key giữ nguyên), đổi món thì chuyển cảnh", () => {
    const c = make({ ...EMPTY_AUCTION, live: lot() });
    const f = c.frameAt(NOW);
    expect(f).toMatchObject({ key: "live|1", imageUrl: "https://img/auction/a.webp", badge: "ĐANG ĐẤU GIÁ" });
    expect(f.auction).toMatchObject({ mode: "live", priceLabel: "Giá khởi điểm", clock: "2:05", hot: false, lastBid: null });
    const later = c.frameAt(NOW + 1000);
    expect(later.key).toBe(f.key);
    expect(later.redraw).not.toBe(f.redraw);
    const bid = lot({
      currentPrice: 120_000, bidCount: 2, leader: { id: "u", name: "An" },
      recentBids: [{ name: "An", amount: 120_000, at: "" }, { name: "Bình", amount: 110_000, at: "" }],
    });
    const b = make({ ...EMPTY_AUCTION, live: bid }).frameAt(NOW);
    expect(b.key).toBe(f.key);
    expect(b.auction).toMatchObject({ priceLabel: "Giá hiện tại", lastBid: { name: "An" }, prevBids: [expect.stringContaining("Bình")] });
    expect(make({ ...EMPTY_AUCTION, live: lot({ id: 2 }) }).frameAt(NOW).key).not.toBe(f.key);
  });

  it("≤ 60 giây: đồng hồ đỏ; ≤ 10 giây: nhấp nháy", () => {
    const c = make({ ...EMPTY_AUCTION, live: lot({ endsAt: new Date(NOW + 9000).toISOString() }) });
    const phases = [0, 500].map((d) => c.frameAt(Math.floor(NOW / 1000) * 1000 + d).auction as { hot: boolean; blinkOff: boolean });
    expect(phases.every((p) => p.hot)).toBe(true);
    expect(new Set(phases.map((p) => p.blinkOff)).size).toBe(2);
  });

  it("vừa chốt: người thắng + món tiếp theo kèm giờ", () => {
    const won = lot({ status: "ended", result: "sold", winner: { id: "u", name: "An" }, finalPrice: 260_000 });
    const next = lot({ id: 2, title: "Đồng hồ", status: "scheduled", startsAt: new Date(NOW + 60_000).toISOString() });
    const f = make({ live: null, upcoming: [next], lastResult: won, resultUntil: new Date(NOW + 15_000).toISOString() }).frameAt(NOW);
    expect(f).toMatchObject({ key: "result|1", badge: "KẾT QUẢ ĐẤU GIÁ" });
    expect(f.auction).toMatchObject({ mode: "result", headline: "An thắng!", detail: expect.stringContaining("260.000") });
    expect((f.auction as { next: string }).next).toMatch(/^Đồng hồ · sau 1:0\d$/);
  });

  it("hết khoảng hiện kết quả: 5 phút trước giờ mở món kế tiếp thì hiện 'Sắp đấu giá', xa hơn thì slide", () => {
    // Server giấu giá món chưa mở (startPrice null) → màn hình hiện "xxxx đ".
    const next = lot({ id: 3, status: "scheduled", startPrice: null, step: null, startsAt: new Date(NOW + SOON_MS - 1000).toISOString() });
    const soon = make({ ...EMPTY_AUCTION, upcoming: [next] }).frameAt(NOW);
    expect(soon).toMatchObject({ key: "soon|3", badge: "SẮP ĐẤU GIÁ", auction: { mode: "soon", startPrice: "Giá khởi điểm xxxx đ" } });
    const far = lot({ id: 3, status: "scheduled", startsAt: new Date(NOW + SOON_MS + 60_000).toISOString() });
    expect(make({ ...EMPTY_AUCTION, upcoming: [far] }).frameAt(NOW)).toMatchObject({ title: "Slide" });
  });

  it("tải trước ảnh món đang đấu và món kế tiếp", () => {
    const next = lot({ id: 2, images: ["auction/b.webp"], status: "scheduled", startsAt: new Date(NOW + 1e6).toISOString() });
    expect(make({ ...EMPTY_AUCTION, live: lot(), upcoming: [next] }).prefetch(NOW)).toEqual(["https://img/auction/a.webp", "https://img/auction/b.webp"]);
  });
});
