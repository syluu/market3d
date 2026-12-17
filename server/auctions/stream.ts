import type { Request, RequestHandler, Response } from "express";
import type { AuctionMessage, AuctionPublic } from "../../shared/auction.ts";
import type { ShoutMsg } from "../../shared/shout.ts";
import { clientIp } from "../rateLimit.ts";

export interface AuctionStreamOptions {
  state: () => Promise<AuctionPublic>;
  subscribe: (fn: (m: AuctionMessage) => void) => () => void;
  /** Tin phát cho cả chợ (shout): gửi dạng `{ shout }` sau khung state đầu; tin đến trước đó thì bỏ. */
  shouts?: (fn: (m: ShoutMsg) => void) => () => void;
  /** Mặc định 300: cả văn phòng có thể chung một IP công cộng. */
  maxPerIp?: number;
  maxTotal?: number;
  /** Chu kỳ gửi tin ping giữ kết nối (ms). Là tin `data` (không phải dòng chú thích) để client thấy luồng còn chạy. */
  pingMs?: number;
}

/** Luồng Server-Sent Events cho trang /auction: cùng nguồn tin với room (onAuctionChanged), không cần vào room 3D. */
export class AuctionStream {
  private perIp = new Map<string, number>();
  private total = 0;
  private maxPerIp: number;
  private maxTotal: number;
  private pingMs: number;

  constructor(private o: AuctionStreamOptions) {
    this.maxPerIp = o.maxPerIp ?? 300;
    this.maxTotal = o.maxTotal ?? 2000;
    this.pingMs = o.pingMs ?? 15_000;
  }

  get size(): number { return this.total; }

  handler(proxyHops?: number): RequestHandler {
    return (req: Request, res: Response) => {
      const ip = clientIp(req, proxyHops);
      if (this.total >= this.maxTotal || (this.perIp.get(ip) ?? 0) >= this.maxPerIp) {
        res.status(503).json({ error: "Quá nhiều kết nối theo dõi đấu giá, thử lại sau" });
        return;
      }
      this.total++;
      this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);

      let unsubscribe: (() => void) | undefined;
      let unsubscribeShout: (() => void) | undefined;
      let timer: NodeJS.Timeout | undefined;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        unsubscribeShout?.();
        if (timer) clearInterval(timer);
        this.total--;
        const n = (this.perIp.get(ip) ?? 1) - 1;
        if (n <= 0) this.perIp.delete(ip); else this.perIp.set(ip, n);
        if (!res.writableEnded) res.end();
      };
      res.on("close", close);
      res.on("error", close);

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      });
      res.flushHeaders();
      // Proxy phía trước (Cloudflare, oauth2-proxy…) có thể giữ phản hồi tới khi đủ vài KB: đẩy một dòng chú thích dài
      // để khung đầu đi qua ngay.
      res.write(`:${" ".repeat(2048)}\n\n`);

      // Đăng ký trước khi chờ state(): tin phát trong lúc đọc được giữ lại, gửi sau khung đầu nếu seq mới hơn state.
      const buffered: AuctionMessage[] = [];
      let ready = false;
      const send = (m: AuctionMessage) => { if (!closed) res.write(`data: ${JSON.stringify(m)}\n\n`); };
      unsubscribe = this.o.subscribe((m) => { if (ready) send(m); else buffered.push(m); });
      // Tin shout cũ không phát lại: trước khi gửi khung state đầu (ready=false) thì bỏ.
      unsubscribeShout = this.o.shouts?.((shout) => { if (ready && !closed) res.write(`data: ${JSON.stringify({ shout })}\n\n`); });

      this.o.state().then((state) => {
        if (closed) return;
        res.write(`data: ${JSON.stringify({ state, seq: state.seq })}\n\n`);
        ready = true;
        for (const m of buffered) if (m.seq === undefined || state.seq === undefined || m.seq > state.seq) send(m);
        buffered.length = 0;
        timer = setInterval(() => { if (!closed) res.write(`data: {"ping":1}\n\n`); }, this.pingMs);
      }).catch((e) => {
        console.warn("[auction] SSE: không đọc được trạng thái, đóng kết nối:", (e as Error).message);
        close();
      });
    };
  }
}
