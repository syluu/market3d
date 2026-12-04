import type { NextFunction, Request, Response } from "express";
import type { AuthedRequest } from "./auth.ts";

/** Đếm theo cửa sổ cố định (mặc định 1 phút) cho mỗi khóa (user id). Chỉ trong RAM: server khởi động lại thì đếm lại. */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();

  constructor(readonly limit: number, private windowMs = 60_000, private now: () => number = Date.now) {}

  /** true = cho qua; false = đã quá giới hạn trong cửa sổ hiện tại. */
  take(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (h && t - h.start < this.windowMs) return ++h.n <= this.limit;
    if (this.hits.size >= 10_000) this.sweep(t);
    this.hits.set(key, { start: t, n: 1 });
    return this.limit >= 1;
  }

  /** Bỏ các khóa đã hết cửa sổ để Map không phình mãi. */
  private sweep(t: number) {
    for (const [k, h] of this.hits) if (t - h.start >= this.windowMs) this.hits.delete(k);
  }
}

/** Middleware (sau `auth.required`): quá giới hạn → 429 JSON. Khóa: user id (chưa đăng nhập thì req.ip). */
export function rateLimit(l: RateLimiter, keyOf: (req: Request) => string = (req) => (req as Partial<AuthedRequest>).user?.id ?? req.ip ?? "?") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (l.take(keyOf(req))) { next(); return; }
    res.setHeader("Retry-After", "60");
    res.status(429).json({ error: "Bạn thao tác quá nhanh, đợi một phút rồi thử lại" });
  };
}

/** Số proxy đứng trước app, mỗi proxy tự thêm địa chỉ nó thấy vào cuối X-Forwarded-For (env TRUST_PROXY_HOPS, mặc định 1). */
export function proxyHops(e: NodeJS.ProcessEnv = process.env): number {
  const raw = e.TRUST_PROXY_HOPS?.trim();
  const n = raw ? Number(raw) : 1;
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

/**
 * IP người gọi (cho giới hạn theo IP ở route công khai). Sau proxy, địa chỉ socket là của proxy → đọc X-Forwarded-For từ
 * phải sang: `hops` phần tử cuối do các proxy của mình ghi (người gọi không giả được), phần tử thứ `hops` tính từ cuối là
 * IP thật. hops = 1: một proxy (nginx trong compose / proxy của Render); có thêm proxy HTTPS của công ty phía trước nginx
 * → 2 (deploy/docker-compose.yml đặt sẵn). 0 = không tin header, dùng địa chỉ socket.
 */
export function clientIp(req: Request, hops = proxyHops()): string {
  const socket = req.socket?.remoteAddress ?? req.ip ?? "?";
  if (hops <= 0) return socket;
  const chain = String(req.headers["x-forwarded-for"] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return chain[chain.length - hops] ?? chain[0] ?? socket;
}

/** Như rateLimit nhưng đếm theo IP (route công khai, không cần đăng nhập). */
export function rateLimitByIp(l: RateLimiter, hops?: number) {
  return rateLimit(l, (req) => "ip:" + clientIp(req, hops));
}
