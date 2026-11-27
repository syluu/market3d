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

/** Middleware (sau `auth.required`): quá giới hạn → 429 JSON. */
export function rateLimit(l: RateLimiter) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = (req as Partial<AuthedRequest>).user?.id ?? req.ip ?? "?";
    if (l.take(key)) { next(); return; }
    res.setHeader("Retry-After", "60");
    res.status(429).json({ error: "Bạn thao tác quá nhanh, đợi một phút rồi thử lại" });
  };
}
