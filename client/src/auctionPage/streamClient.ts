import type { AuctionMessage, AuctionPublic } from "../../../shared/auction.ts";

export interface StreamOptions {
  url?: string;
  onMessage: (m: AuctionMessage) => void;
  /** Nối lại thành công (từ lần mở thứ hai): tải lại trạng thái đầy đủ (GET) phòng khi lỡ tin. */
  onResync: () => void;
  /** Chu kỳ hỏi lại khi không dùng được SSE (ms). */
  pollMs?: number;
  /** null = coi như trình duyệt không hỗ trợ. Mặc định: EventSource của trình duyệt. */
  EventSourceImpl?: typeof EventSource | null;
  /** Hỏi trạng thái khi ở chế độ poll (mặc định gọi onResync). */
  fetchState?: () => Promise<void>;
}

/**
 * Luồng cập nhật đấu giá cho trang /auction: SSE (`GET /api/auctions/stream`); không mở được (503 quá giới hạn, server
 * không có DB, trình duyệt không hỗ trợ) → hỏi lại mỗi `pollMs`. Tin đầu của mỗi lần nối chỉ có `state` → đổi thành tin
 * "update" để `applyAuctionMessage` xử lý (seq trùng thì bị bỏ). EventSource tự nối lại khi rớt mạng.
 */
export function connectAuctionStream(o: StreamOptions): { close(): void; mode(): "sse" | "poll" } {
  const pollMs = o.pollMs ?? 3000;
  const ES = o.EventSourceImpl === undefined ? globalThis.EventSource : o.EventSourceImpl;
  const poll = o.fetchState ?? (async () => o.onResync());
  let mode: "sse" | "poll" = "sse";
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let opens = 0;

  const startPoll = () => {
    if (closed || mode === "poll") return;
    mode = "poll";
    es?.close(); es = null;
    timer = setInterval(() => { void poll().catch(() => {}); }, pollMs);
  };

  if (!ES) startPoll();
  else {
    es = new ES(o.url ?? "/api/auctions/stream");
    es.onopen = () => { if (++opens > 1) o.onResync(); };
    es.onmessage = (ev) => {
      let m: (Partial<AuctionMessage> & { state?: AuctionPublic }) | null;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (!m || !m.state) return;
      o.onMessage(m.event ? (m as AuctionMessage) : { state: m.state, event: { type: "update" }, seq: m.seq });
    };
    // Chưa từng mở được, hoặc trình duyệt bỏ cuộc (CLOSED, vd. 503 khi nối lại) → poll. Còn lại EventSource tự nối lại.
    es.onerror = () => { if (opens === 0 || es?.readyState === 2) startPoll(); };
  }

  return {
    close() { closed = true; es?.close(); es = null; clearInterval(timer); },
    mode: () => mode,
  };
}
