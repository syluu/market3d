import { describe, expect, it } from "vitest";
import { acceptSeq, applyAuctionMessage, auctionState, onAuctionEvent } from "./store.ts";
import { confirmBidText } from "./lotModal.ts";
import { EMPTY_AUCTION, type AuctionEvent, type AuctionPublic, type LotPublic } from "../../../shared/auction.ts";

const lot = (x: Partial<LotPublic> = {}): LotPublic => ({
  id: 1, title: "Loa", description: "", images: [], startPrice: 100_000, step: 10_000, durationSec: 300,
  extendWindowSec: 60, extendSec: 60, status: "live", startsAt: null, endsAt: null, endedAt: null,
  currentPrice: 120_000, bidCount: 2, leader: { id: "me", name: "Tôi" }, reserveMet: null, recentBids: [], result: null,
  cancelReason: null, winner: null, finalPrice: null, ...x,
});
const st = (seq: number, price: number): AuctionPublic => ({ ...EMPTY_AUCTION, live: lot({ currentPrice: price }), seq });

describe("store: thứ tự tin auction", () => {
  it("bỏ tin seq ≤ tin đã áp dụng (đọc DB trước đến muộn); tin gộp báo từng việc theo thứ tự", () => {
    const seen: AuctionEvent[] = [];
    const off = onAuctionEvent((e) => seen.push(e));
    const b1: AuctionEvent = { type: "bid", lotId: 1, name: "An", amount: 120_000, extended: false };
    const b2: AuctionEvent = { type: "bid", lotId: 1, name: "Bình", amount: 130_000, extended: false };
    applyAuctionMessage({ state: st(1000, 130_000), event: b2, events: [b1, b2], seq: 1000 });
    expect(auctionState().live?.currentPrice).toBe(130_000);
    expect(seen).toEqual([b1, b2]);
    applyAuctionMessage({ state: st(999, 120_000), event: b1, seq: 999 }); // đến muộn
    applyAuctionMessage({ state: st(1000, 120_000), event: b1, seq: 1000 }); // trùng
    expect(auctionState().live?.currentPrice).toBe(130_000);
    expect(seen).toHaveLength(2);
    applyAuctionMessage({ state: st(1001, 140_000), event: { type: "update" }, seq: 1001 });
    expect(auctionState().live?.currentPrice).toBe(140_000);
    // GET (vào lại phòng) cùng seq vẫn áp dụng được, cũ hơn thì không; server cũ (không có seq) luôn áp dụng.
    expect(acceptSeq(1001, false)).toBe(true);
    expect(acceptSeq(1000, false)).toBe(false);
    expect(acceptSeq(undefined, true)).toBe(true);
    off();
  });
});

describe("hỏi lại trước khi trả giá", () => {
  it("mình đang dẫn → nhắc đang tự nâng giá của mình; người khác dẫn → câu thường", () => {
    const v = (n: number) => n.toLocaleString("vi-VN") + " đ";
    expect(confirmBidText(lot(), 130_000, "me")).toBe(`Bạn đang dẫn với ${v(120_000)}. Vẫn nâng lên ${v(130_000)}?`);
    expect(confirmBidText(lot(), 130_000, "other")).toBe(`Trả ${v(130_000)} cho "Loa"?`);
    expect(confirmBidText(lot(), 130_000, null)).toBe(`Trả ${v(130_000)} cho "Loa"?`);
  });
});
