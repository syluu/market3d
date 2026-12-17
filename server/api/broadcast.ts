import { randomUUID } from "node:crypto";
import type { Router } from "express";
import { SHOUT_GAP_MS, type ShoutMsg } from "../../shared/shout.ts";
import { setAudit } from "../admin/audit.ts";
import type { RateLimiter } from "../rateLimit.ts";
import { parseShoutInput } from "../validate.ts";
import { handle } from "./handle.ts";

/** POST /api/admin/broadcast: admin / cộng tác viên phát một thông báo tức thì cho mọi người đang mở chợ. */
export function adminBroadcastRoutes(r: Router, d: {
  onShout?: (m: ShoutMsg) => void;
  limiter: RateLimiter;
  stats: () => Promise<{ online: number }>;
  /** Số người đang mở trang /auction (luồng SSE); không truyền → 0. */
  auctionViewers?: () => number;
  now?: () => number;
}) {
  const now = d.now ?? Date.now;
  r.post("/broadcast", handle(async (req, res) => {
    if (!d.onShout) { res.status(503).json({ error: "Server chưa bật phát thông báo" }); return; }
    // Kiểm dữ liệu trước: lỗi 400 không tính vào giới hạn.
    const input = parseShoutInput(req.body);
    if (!d.limiter.take("all")) {
      res.setHeader("Retry-After", String(Math.ceil(SHOUT_GAP_MS / 1000)));
      res.status(429).json({ error: "Vừa gửi một thông báo, đợi 10 giây rồi gửi tiếp" });
      return;
    }
    const shout: ShoutMsg = { id: randomUUID(), at: now(), ...input };
    d.onShout(shout);
    setAudit(res, { action: "broadcast.send", target: input.title, detail: { body: input.body, url: input.url } });
    // Tin đã phát đi rồi: lỗi đếm người không được làm admin thấy 500 (rồi gửi lại bị 429).
    const { online } = await d.stats().catch(() => ({ online: 0 }));
    res.json({ shout, online, auction: d.auctionViewers?.() ?? 0 });
  }));
}
