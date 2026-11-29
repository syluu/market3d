import type { Sql } from "../db/index.ts";
import { EMPTY_AUCTION, type AuctionEvent, type AuctionMessage, type AuctionPublic } from "../../shared/auction.ts";
import { loadSettings } from "../settings.ts";
import { auctionChanged } from "../world.ts";
import { auctionTick, type TickConfig } from "./scheduler.ts";
import { loadAuctionPublic } from "./state.ts";

/** Kiểm tra lại DB ít nhất chừng này một lần kể cả khi không có gì đang chờ (phòng khi DB bị sửa tay). */
const SAFETY_MS = 30_000;

export interface HubDeps {
  sql: Sql;
  now?: () => number;
  /** Mặc định: auctionChanged (mọi room broadcast). Test truyền hàm ghi lại. */
  publish?: (msg: AuctionMessage) => void;
  /** Mặc định: đọc market_settings. */
  config?: () => Promise<TickConfig>;
}

/**
 * Trung tâm đấu giá của server: giữ trạng thái công khai (memo tới lần đổi sau), chạy bộ lập lịch mỗi giây (chỉ đọc DB khi
 * tới giờ cần chạy: món live hết giờ / món kế tiếp tới giờ mở / mỗi 30 giây), và phát tin "auction" khi có đổi.
 * Mọi chỗ ghi đấu giá (trả giá, admin sửa) gọi changed() sau khi ghi.
 */
export class AuctionHub {
  private cache: { p: Promise<AuctionPublic>; until: number } | null = null;
  private nextAt = 0;
  private lastRun = 0;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly publish: (msg: AuctionMessage) => void;
  private readonly config: () => Promise<TickConfig>;

  constructor(private d: HubDeps) {
    this.now = d.now ?? Date.now;
    this.publish = d.publish ?? auctionChanged;
    this.config = d.config ?? (async () => {
      const s = await loadSettings(d.sql);
      return { resultSec: s.auctionResultSec, chain: s.auctionChain };
    });
  }

  /** Trạng thái công khai hiện tại (memo; hết hạn khi có đổi hoặc khi hết khoảng hiện kết quả). */
  state(): Promise<AuctionPublic> {
    const t = this.now();
    if (this.cache && t < this.cache.until) return this.cache.p;
    const p = this.config()
      .then((c) => loadAuctionPublic(this.d.sql, c.resultSec, t))
      .then((s) => {
        if (this.cache?.p === p && s.resultUntil) this.cache.until = Date.parse(s.resultUntil);
        return s;
      });
    this.cache = { p, until: Infinity };
    p.catch(() => { if (this.cache?.p === p) this.cache = null; });
    return p;
  }

  /** Vừa ghi đấu giá: bỏ memo, xét lại lịch ngay ở nhịp sau, phát trạng thái mới cho mọi room. */
  async changed(event: AuctionEvent = { type: "update" }): Promise<AuctionPublic> {
    this.cache = null;
    this.nextAt = 0;
    const state = await this.state().catch((e) => { console.warn("[auction] Không đọc được trạng thái:", (e as Error).message); return EMPTY_AUCTION; });
    this.publish({ state, event });
    return state;
  }

  /** Một nhịp lập lịch (bỏ qua nếu chưa tới giờ hoặc nhịp trước chưa xong). Trả true nếu có món vừa mở / chốt. */
  async tick(): Promise<boolean> {
    const t = this.now();
    if (this.running || (t < this.nextAt && t - this.lastRun < SAFETY_MS)) return false;
    this.running = true;
    try {
      const r = await auctionTick(this.d.sql, await this.config(), t);
      this.lastRun = t;
      this.nextAt = r.nextAt ?? Infinity;
      for (const c of r.closed) await this.changed({ type: "end", lotId: c.id });
      for (const s of r.started) await this.changed({ type: "start", lotId: s.id, title: s.title });
      if (r.closed.length || r.started.length) this.nextAt = 0; // vừa chốt → xét ngay món kế tiếp ở nhịp sau
      return r.closed.length + r.started.length > 0;
    } finally {
      this.running = false;
    }
  }

  /** Chạy bộ lập lịch mỗi giây. ready() = false (vd. chưa migrate xong) thì bỏ qua nhịp đó. */
  start(ready: () => boolean = () => true): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (!ready()) return;
      this.tick().catch((e) => { console.warn("[auction] Lỗi bộ lập lịch:", (e as Error).message); });
    }, 1000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
