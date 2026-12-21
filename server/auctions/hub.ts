import type { Sql } from "../db/index.ts";
import { BID_GRACE_MS, EMPTY_AUCTION, type AuctionEvent, type AuctionMessage, type AuctionPublic } from "../../shared/auction.ts";
import { loadSettings } from "../settings.ts";
import { auctionChanged } from "../world.ts";
import type { FetchFn } from "../notify/chat.ts";
import { auctionTick, type TickConfig } from "./scheduler.ts";
import { loadAuctionPublic } from "./state.ts";
import { notifyLotClosed, notifyLotStarted, notifyLotWon } from "./notify.ts";

/** Kiểm tra lại DB ít nhất chừng này một lần kể cả khi không có gì đang chờ (phòng khi DB bị sửa tay). */
const SAFETY_MS = 30_000;
/** Gộp các lần changed() sát nhau (nhiều lượt trả cùng lúc) thành một lần đọc DB + một tin. */
export const COALESCE_MS = 120;
/** Đọc DB lỗi mà vẫn chưa gửi được: giữ tối đa chừng này việc (event) chờ gửi lại ở nhịp sau. */
const MAX_QUEUED_EVENTS = 20;

export interface HubDeps {
  sql: Sql;
  now?: () => number;
  /** Mặc định: auctionChanged (mọi room broadcast). Test truyền hàm ghi lại. */
  publish?: (msg: AuctionMessage) => void;
  /** Mặc định: đọc market_settings. */
  config?: () => Promise<TickConfig>;
  /** Mặc định BID_GRACE_MS: chỉ chốt món khi đã quá giờ kết thúc chừng này (lượt trả nhận trước giờ vẫn kịp ghi). */
  graceMs?: number;
  /** Món chốt có người thắng → Google Chat cho admin. Mặc định notifyLotWon (webhook đấu giá); test thay. */
  onWon?: (lotId: number) => void;
  /** Món vừa mở / vừa chốt (mọi kết quả) → tin vào Space chung. Mặc định notifyLotStarted / notifyLotClosed; test thay. */
  onStarted?: (lotId: number) => unknown;
  onClosed?: (lotId: number) => unknown;
  /** Test thay fetch của Google Chat (khi dùng onWon mặc định). */
  fetch?: FetchFn;
  /** Mặc định COALESCE_MS; test đặt 0. */
  coalesceMs?: number;
}

/**
 * Trung tâm đấu giá của server: giữ trạng thái công khai (memo tới lần đổi sau), chạy bộ lập lịch mỗi giây (chỉ đọc DB khi
 * tới giờ cần chạy: món live hết giờ / món kế tiếp tới giờ mở / mỗi 30 giây), và phát tin "auction" khi có đổi.
 * Mọi chỗ ghi đấu giá (trả giá, admin sửa) gọi changed() sau khi ghi.
 *
 * Thứ tự tin: các lần changed() trong COALESCE_MS được gộp; mỗi lúc chỉ một lần đọc DB, lần đổi đến trong lúc đang đọc thì
 * đọc thêm đúng một lần sau đó (đọc tuần tự → trạng thái phát ra không bao giờ cũ hơn tin trước). Mỗi tin có seq tăng dần,
 * client bỏ tin seq ≤ tin đã áp dụng. Đọc DB lỗi (DB chậm / mất kết nối): KHÔNG phát gì (giữ trạng thái cũ ở client), thử lại
 * ở nhịp lập lịch sau.
 */
export class AuctionHub {
  private cache: { p: Promise<AuctionPublic>; until: number } | null = null;
  private nextAt = 0;
  private lastRun = 0;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Bắt đầu từ giờ khởi động (ms): server khởi động lại vẫn phát seq lớn hơn mọi tin trước đó. */
  private seq = Date.now();
  /** Việc chờ gửi kèm lần đọc tới. */
  private queue: AuctionEvent[] = [];
  /** Lần gửi đã hẹn nhưng chưa bắt đầu đọc DB (các changed() mới gộp vào đây). */
  private scheduled: Promise<AuctionPublic> | null = null;
  /** Lần đọc DB đang chạy. */
  private inflight: Promise<unknown> | null = null;
  /** Lần đọc trước lỗi: nhịp lập lịch sau thử gửi lại. */
  private retry = false;
  private last: AuctionPublic = EMPTY_AUCTION;
  private gen = 0;
  private readonly now: () => number;
  private readonly publish: (msg: AuctionMessage) => void;
  private readonly config: () => Promise<TickConfig>;
  private readonly graceMs: number;
  private readonly coalesceMs: number;
  private readonly onWon: (lotId: number) => void;
  private readonly onStarted: (lotId: number) => unknown;
  private readonly onClosed: (lotId: number) => unknown;
  /** Tin Space chung gửi lần lượt (tin chốt món trước tới Google Chat trước tin mở món sau). */
  private chatQueue: Promise<unknown> = Promise.resolve();

  constructor(private d: HubDeps) {
    this.now = d.now ?? Date.now;
    this.publish = d.publish ?? auctionChanged;
    this.config = d.config ?? (async () => {
      const s = await loadSettings(d.sql);
      return { resultSec: s.auctionResultSec, chain: s.auctionChain };
    });
    this.graceMs = d.graceMs ?? BID_GRACE_MS;
    this.coalesceMs = d.coalesceMs ?? COALESCE_MS;
    this.onWon = d.onWon ?? ((id) => { void notifyLotWon(d.sql, id, d.fetch); });
    this.onStarted = d.onStarted ?? ((id) => notifyLotStarted(d.sql, id, d.fetch));
    this.onClosed = d.onClosed ?? ((id) => notifyLotClosed(d.sql, id, d.fetch));
  }

  /** Tăng ngay mỗi lần changed(): memo dữ liệu công khai khác (danh sách đầy đủ, chi tiết món — api/auctions.ts) so số này để bỏ bản cũ. */
  get generation(): number { return this.gen; }

  /** Trạng thái công khai hiện tại (memo; hết hạn khi có đổi hoặc khi hết khoảng hiện kết quả). Có seq của tin gần nhất. */
  state(): Promise<AuctionPublic> {
    const t = this.now();
    if (this.cache && t < this.cache.until) return this.cache.p;
    // seq chụp trước khi đọc DB: tin phát trong lúc đọc luôn có seq lớn hơn, người nhận không bỏ sót.
    const seq = this.seq;
    const p = this.config()
      .then((c) => loadAuctionPublic(this.d.sql, c.resultSec, t))
      .then((s) => {
        if (this.cache?.p === p && s.resultUntil) this.cache.until = Date.parse(s.resultUntil);
        s.seq = seq;
        return s;
      });
    this.cache = { p, until: Infinity };
    p.catch(() => { if (this.cache?.p === p) this.cache = null; });
    return p;
  }

  /**
   * Vừa ghi đấu giá: bỏ memo, xét lại lịch ngay ở nhịp sau, và (gộp với các lần gọi sát nhau) phát trạng thái mới cho mọi room.
   * Trả về trạng thái đã phát (đọc lỗi → trạng thái tốt gần nhất, không phát). Không bao giờ reject.
   */
  changed(event: AuctionEvent = { type: "update" }): Promise<AuctionPublic> {
    this.gen++;
    this.cache = null;
    this.nextAt = 0;
    this.queue.push(event);
    if (this.queue.length > MAX_QUEUED_EVENTS) this.queue.splice(0, this.queue.length - MAX_QUEUED_EVENTS);
    if (!this.scheduled) {
      const prev = this.inflight;
      this.scheduled = (async () => {
        // Luôn nhường ít nhất một nhịp: this.scheduled phải được gán xong trước khi dòng "this.scheduled = null" dưới đây chạy.
        await (this.coalesceMs > 0 ? new Promise((r) => setTimeout(r, this.coalesceMs)) : Promise.resolve());
        if (prev) await prev.catch(() => {});
        // Từ đây changed() mới hẹn lần đọc kế tiếp (chạy sau lần này): đúng một lần đọc thêm.
        this.scheduled = null;
        const p = this.flush();
        this.inflight = p;
        try { return await p; } finally { if (this.inflight === p) this.inflight = null; }
      })();
    }
    return this.scheduled;
  }

  /** Chờ mọi lần gửi đã hẹn / đang chạy xong (test, tắt server). */
  async idle(): Promise<void> {
    while (this.scheduled || this.inflight) await (this.scheduled ?? this.inflight)!.catch(() => {});
  }

  private async flush(): Promise<AuctionPublic> {
    const events = this.queue.splice(0);
    this.cache = null;
    let state: AuctionPublic;
    const p = this.state();
    try {
      state = await p;
    } catch (e) {
      console.warn("[auction] Không đọc được trạng thái, thử lại ở nhịp sau:", (e as Error).message);
      this.queue.unshift(...events);
      if (this.queue.length > MAX_QUEUED_EVENTS) this.queue.splice(0, this.queue.length - MAX_QUEUED_EVENTS);
      this.retry = true;
      return this.last;
    }
    this.retry = false;
    const seq = ++this.seq;
    state = { ...state, seq };
    // GET /api/auctions sau đó trả đúng bản vừa phát (cùng seq).
    const cache = this.cache as { p: Promise<AuctionPublic>; until: number } | null; // đổi trong lúc await
    if (cache?.p === p) this.cache = { p: Promise.resolve(state), until: cache.until };
    this.last = state;
    try { this.publish({ state, event: events.at(-1) ?? { type: "update" }, events, seq }); }
    catch (e) { console.warn("[auction] Không phát được trạng thái:", (e as Error).message); }
    return state;
  }

  /** Một nhịp lập lịch (bỏ qua nếu chưa tới giờ hoặc nhịp trước chưa xong). Trả true nếu có món vừa mở / chốt. */
  async tick(): Promise<boolean> {
    const t = this.now();
    // Lần gửi trước đọc DB lỗi: gửi lại (kèm các việc còn chờ) khi không có lần nào đang hẹn.
    if (this.retry && !this.scheduled && !this.inflight && this.queue.length) {
      this.retry = false;
      void this.changed(this.queue.pop());
    }
    if (this.running || (t < this.nextAt && t - this.lastRun < SAFETY_MS)) return false;
    this.running = true;
    try {
      const r = await auctionTick(this.d.sql, await this.config(), t, this.graceMs);
      this.lastRun = t;
      this.nextAt = r.nextAt ?? Infinity;
      const sent: Promise<AuctionPublic>[] = [];
      for (const c of r.closed) {
        sent.push(this.changed({ type: "end", lotId: c.id }));
        if (c.result === "sold") this.onWon(c.id);
        this.queueChat(() => this.onClosed(c.id));
      }
      for (const s of r.started) {
        sent.push(this.changed({ type: "start", lotId: s.id, title: s.title }));
        this.queueChat(() => this.onStarted(s.id));
      }
      await Promise.all(sent);
      if (r.closed.length || r.started.length) this.nextAt = 0; // vừa chốt → xét ngay món kế tiếp ở nhịp sau
      return r.closed.length + r.started.length > 0;
    } finally {
      this.running = false;
    }
  }

  private queueChat(fn: () => unknown): void {
    this.chatQueue = this.chatQueue.then(fn).catch((e) => console.warn("[auction] Lỗi gửi tin Space chung:", (e as Error).message));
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
