import type { Request, RequestHandler, Response } from "express";
import type { AuctionMessage, AuctionPublic } from "../../shared/auction.ts";
import { clientIp } from "../rateLimit.ts";

export interface AuctionStreamOptions {
  state: () => Promise<AuctionPublic>;
  subscribe: (fn: (m: AuctionMessage) => void) => () => void;
  /** Mặc định 300: cả văn phòng có thể chung một IP công cộng. */
  maxPerIp?: number;
  maxTotal?: number;
  /** Chu kỳ gửi dòng ping giữ kết nối (ms). */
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
    this.pingMs = o.pingMs ?? 25_000;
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
      let timer: NodeJS.Timeout | undefined;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        if (timer) clearInterval(timer);
        this.total--;
        const n = (this.perIp.get(ip) ?? 1) - 1;
        if (n <= 0) this.perIp.delete(ip); else this.perIp.set(ip, n);
        if (!res.writableEnded) res.end();
      };
      req.on("close", close);
      res.on("close", close);
      res.on("error", close);

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      });
      res.flushHeaders();

      this.o.state().then((state) => {
        if (closed) return;
        res.write(`data: ${JSON.stringify({ state, seq: state.seq })}\n\n`);
        // Đăng ký sau khung đầu: tin đến trong lúc chờ state() đã nằm trong state đó (client lọc theo seq).
        unsubscribe = this.o.subscribe((m) => { if (!closed) res.write(`data: ${JSON.stringify(m)}\n\n`); });
        timer = setInterval(() => { if (!closed) res.write(": ping\n\n"); }, this.pingMs);
      }).catch(() => close());
    };
  }
}
