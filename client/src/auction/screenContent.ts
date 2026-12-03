import type { ScreenContent, ScreenFrame } from "../stageScreen.ts";
import type { AuctionPublic, LotPublic } from "../../../shared/auction.ts";
import { clock, HIDDEN_PRICE, nextLot, price, showingResult, startLabel, vnd } from "./store.ts";

/** Trước giờ mở món kế tiếp chừng này thì màn hình chuyển sang "Sắp đấu giá". */
export const SOON_MS = 5 * 60_000;

/**
 * Màn hình sân khấu: chế độ đấu giá khi có món đang đấu, trong khoảng hiện kết quả, và 5 phút trước giờ mở món kế tiếp;
 * ngoài ra là slide như cũ. Giá / đồng hồ đổi → "redraw" (vẽ lại không chuyển cảnh); đổi món / chế độ → "key" (mờ dần).
 */
export class AuctionScreenContent implements ScreenContent {
  constructor(
    private slides: ScreenContent,
    private readonly state: () => AuctionPublic,
    private readonly imageBase: string,
  ) {}

  setSlides(c: ScreenContent) { this.slides = c; }

  private image(l: LotPublic | null) { return l?.images[0] ? this.imageBase + l.images[0] : null; }

  frameAt(nowMs: number): ScreenFrame {
    const s = this.state();
    const base = { caption: "", index: 0, count: 0 };
    if (s.live) {
      const l = s.live;
      const left = Date.parse(l.endsAt!) - nowMs;
      const secs = Math.max(0, Math.ceil(left / 1000));
      const blinkOff = left <= 10_000 && Math.floor(nowMs / 500) % 2 === 1;
      const [last, ...prev] = l.recentBids;
      return {
        ...base, key: `live|${l.id}`, title: l.title, imageUrl: this.image(l), badge: "ĐANG ĐẤU GIÁ",
        redraw: `${l.currentPrice}|${l.bidCount}|${secs}|${blinkOff}|${l.reserveMet}`,
        auction: {
          mode: "live",
          price: price(l.currentPrice ?? l.startPrice),
          priceLabel: l.currentPrice === null ? "Giá khởi điểm" : "Giá hiện tại",
          clock: clock(left), hot: left <= 60_000, blinkOff,
          lastBid: last ? { name: last.name, amount: vnd(last.amount) } : null,
          prevBids: prev.slice(0, 2).map((b) => `${b.name} ${vnd(b.amount)}`),
          reserve: l.reserveMet === null ? "" : l.reserveMet ? "✓ Đã đạt giá sàn" : "Chưa đạt giá sàn",
        },
      };
    }
    const next = nextLot(s);
    if (showingResult(s) && s.lastResult) {
      const r = s.lastResult;
      const headline = r.status === "cancelled" ? "Đã hủy phiên"
        : r.result === "sold" ? `${r.winner?.name ?? "?"} thắng!` : r.result === "reserve_not_met" ? "Chưa đạt giá sàn"
        : r.result === "void" ? "Kết quả đã hủy" : "Không có người trả giá";
      const detail = r.result === "sold" ? `${r.title} · ${vnd(r.finalPrice ?? 0)}` : r.title;
      const nextText = next ? `${next.title} · ${startLabel(next.startsAt)}` : "";
      return {
        ...base, key: `result|${r.id}`, title: r.title, imageUrl: null, badge: "KẾT QUẢ ĐẤU GIÁ",
        redraw: nextText, auction: { mode: "result", headline, detail, next: nextText },
      };
    }
    if (next?.startsAt) {
      const left = Date.parse(next.startsAt) - nowMs;
      if (left <= SOON_MS) {
        return {
          ...base, key: `soon|${next.id}`, title: next.title, imageUrl: this.image(next), badge: "SẮP ĐẤU GIÁ",
          redraw: String(Math.max(0, Math.ceil(left / 1000))),
          auction: { mode: "soon", clock: left > 0 ? clock(left) : "Sắp bắt đầu", startPrice: `Giá khởi điểm ${next.startPrice === null ? HIDDEN_PRICE : vnd(next.startPrice)}` },
        };
      }
    }
    return this.slides.frameAt(nowMs);
  }

  prefetch(nowMs: number): string[] {
    const s = this.state();
    const urls = [this.image(s.live), this.image(nextLot(s))].filter((u): u is string => !!u);
    return s.live ? urls : [...urls, ...this.slides.prefetch(nowMs)];
  }
}
