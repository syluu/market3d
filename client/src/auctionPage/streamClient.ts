import type { ShoutMsg } from "../../../shared/shout.ts";
import type { AuctionEvent, AuctionMessage, AuctionPublic } from "../../../shared/auction.ts";

export interface StreamOptions {
  url?: string;
  onMessage: (m: AuctionMessage) => void;
  /** Nối lại thành công (từ lần mở thứ hai): tải lại trạng thái đầy đủ (GET) phòng khi lỡ tin. */
  onResync: () => void;
  /** Chu kỳ hỏi lại khi không dùng được SSE (ms). */
  pollMs?: number;
  /** null = coi như trình duyệt không hỗ trợ. Mặc định: EventSource của trình duyệt. */
  EventSourceImpl?: typeof EventSource | null;
  /** Hỏi trạng thái khi ở chế độ poll (mặc định gọi onResync). Trả về trạng thái mới để phát tin giả (onEvent). */
  fetchState?: () => Promise<AuctionPublic | null | void>;
  /** Chu kỳ thử mở lại SSE khi đang poll (ms). */
  retryMs?: number;
  /** Mở được kết nối mà chừng này ms chưa nhận được tin đầu → coi như proxy giữ luồng lại, chuyển sang poll. */
  firstMs?: number;
  /** Đang SSE mà chừng này ms không có tin nào (server ping mỗi 15 giây) → coi như luồng bị kẹt, chuyển sang poll. */
  stallMs?: number;
  /** Tin giả khi đang poll (poll không có tin room): "update" khi trạng thái đổi, "end" khi món đang đấu vừa chốt / hủy. */
  onEvent?: (e: AuctionEvent, s: AuctionPublic) => void;
  /** Tin báo của Ban quản lý (khung `{ shout }`, không có state). Chỉ nhận khi đang SSE. */
  onShout?: (m: ShoutMsg) => void;
}

/**
 * Luồng cập nhật đấu giá cho trang /auction: SSE (`GET /api/auctions/stream`); không mở được (503 quá giới hạn, server
 * không có DB, trình duyệt không hỗ trợ) → hỏi lại mỗi `pollMs`. Tin đầu của mỗi lần nối chỉ có `state` → đổi thành tin
 * "update" để `applyAuctionMessage` xử lý (seq trùng thì bị bỏ). EventSource tự nối lại khi rớt mạng. Khi đang poll vẫn thử
 * mở lại SSE mỗi `retryMs`, khi tab hiện lại và khi có mạng lại; nhận được tin đầu thì ngừng poll và đồng bộ lại.
 * Kết nối "mở" nhưng không có tin nào tới (proxy đệm cả luồng, vd. Cloudflare / oauth2-proxy): sau `firstMs` (chưa có tin đầu)
 * hoặc `stallMs` (không có tin / ping nào) thì đóng và poll — không thì trang đứng yên (món bắt đầu, giá mới không hiện).
 */
export function connectAuctionStream(o: StreamOptions): { close(): void; mode(): "sse" | "poll" } {
  const pollMs = o.pollMs ?? 3000;
  const retryMs = o.retryMs ?? 30_000;
  const firstMs = o.firstMs ?? 10_000;
  const stallMs = o.stallMs ?? 40_000;
  const ES = o.EventSourceImpl === undefined ? globalThis.EventSource : o.EventSourceImpl;
  const poll = o.fetchState ?? (async () => o.onResync());
  let mode: "sse" | "poll" = "sse";
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let opens = 0;
  /** Trạng thái đã thấy gần nhất (từ SSE hoặc poll), để nhận ra thay đổi khi poll. */
  let prev: AuctionPublic | null = null;

  const pollOnce = async () => {
    const s = await poll();
    if (!s || closed || mode !== "poll") return;
    const before = prev;
    prev = s;
    if (!before || before.seq === s.seq) return;
    const l = s.lastResult;
    const ended = before.live && l && l.id === before.live.id && (l.status === "ended" || l.status === "cancelled");
    o.onEvent?.(ended ? { type: "end", lotId: l.id } : { type: "update" }, s);
  };

  const startPoll = () => {
    if (closed || mode === "poll") return;
    mode = "poll";
    clearTimeout(watchdog);
    es?.close(); es = null;
    timer = setInterval(() => { void pollOnce().catch(() => {}); }, pollMs);
    retryTimer = setInterval(openStream, retryMs);
  };

  /** Luồng im quá lâu: đóng; đang SSE thì chuyển sang poll, đang poll (lần thử mở lại) thì đợi lần thử sau. */
  const arm = (e: EventSource, ms: number) => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (es !== e || closed) return;
      console.warn("[auction] Luồng cập nhật không có tin, chuyển sang hỏi định kỳ");
      e.close(); es = null;
      startPoll();
    }, ms);
  };

  function openStream() {
    if (closed || !ES || es) return;
    const e = new ES(o.url ?? "/api/auctions/stream");
    es = e;
    e.onopen = () => {
      if (es !== e) return;
      const first = opens++ === 0;
      arm(e, firstMs);
      // Đang poll: chỉ thôi poll khi tin đầu tới thật (onmessage), mở được kết nối chưa đủ.
      if (mode === "sse" && !first) o.onResync();
    };
    e.onmessage = (ev) => {
      if (es !== e) return;
      arm(e, stallMs);
      if (mode === "poll") {
        mode = "sse"; clearInterval(timer); clearInterval(retryTimer);
        o.onResync();
      }
      let m: (Partial<AuctionMessage> & { state?: AuctionPublic; shout?: ShoutMsg }) | null;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m?.shout) { o.onShout?.(m.shout); return; }
      if (!m || !m.state) return;
      prev = m.state;
      o.onMessage(m.event ? (m as AuctionMessage) : { state: m.state, event: { type: "update" }, seq: m.seq });
    };
    e.onerror = () => {
      if (es !== e) return;
      clearTimeout(watchdog);
      // Đang poll mà thử mở lại không được: bỏ, đợi lần thử sau. Ngược lại: chưa từng mở được, hoặc trình duyệt bỏ cuộc
      // (CLOSED, vd. 502/503 khi nối lại) → poll. Còn lại EventSource tự nối lại.
      if (mode === "poll") { e.close(); es = null; } else if (opens === 0 || e.readyState === 2) startPoll();
    };
  }

  const retryNow = () => { if (mode === "poll") openStream(); };
  const onVisible = () => { if (document.visibilityState === "visible") retryNow(); };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
  if (typeof window !== "undefined") window.addEventListener("online", retryNow);

  if (!ES) startPoll(); else openStream();

  return {
    close() {
      closed = true; es?.close(); es = null; clearInterval(timer); clearInterval(retryTimer); clearTimeout(watchdog);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
      if (typeof window !== "undefined") window.removeEventListener("online", retryNow);
    },
    mode: () => mode,
  };
}
