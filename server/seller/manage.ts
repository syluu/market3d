import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Sql } from "../db/index.ts";
import type { AuthUser, AuthedRequest } from "../auth.ts";
import { slotPosition } from "../../shared/catalog.ts";
import { auditAction, auditMiddleware } from "../admin/audit.ts";

/**
 * Admin / cộng tác viên quản lý hộ sạp: trang /seller/?stall=<id> gửi header này với mọi request /api/seller/* và
 * /api/uploads/*. Không có header → như cũ (người bán dùng sạp của mình).
 */
export const MANAGE_STALL_HEADER = "x-manage-stall";

/** Người bán mà thao tác được tính cho: quản lý hộ → chủ sạp hiện tại (banner kiểm người bán chưa đổi bằng seller_id). */
export function actingSellerId(u: AuthUser): string {
  return u.managing ? u.managing.sellerId ?? "" : u.id;
}

/**
 * Đặt sau `auth.required`, trước `requireStall`. Có header: chỉ staff (admin / cộng tác viên) được qua, sạp phải còn;
 * request được xử lý như của sạp đó (`req.user` là bản sao với `stallId` của sạp và `managing`).
 */
export function manageStall(sql: Sql): RequestHandler {
  const audit = auditMiddleware(sql);
  return async (req: Request, res: Response, next: NextFunction) => {
    const raw = req.get(MANAGE_STALL_HEADER);
    if (raw === undefined) { next(); return; }
    const user = (req as AuthedRequest).user;
    if (!user?.staff) { res.status(403).json({ error: "Không có quyền quản lý hộ sạp" }); return; }
    if (!/^[1-9]\d{0,9}$/.test(raw.trim())) { res.status(400).json({ error: "Mã sạp không hợp lệ" }); return; }
    try {
      const [s] = await sql<{ id: number; slot: number; seller_id: string | null }[]>`
        select id, slot, seller_id from stalls where id = ${Number(raw.trim())} and deleted_at is null`;
      if (!s) { res.status(404).json({ error: "Không tìm thấy sạp" }); return; }
      const code = slotPosition(s.slot).code;
      (req as AuthedRequest).user = { ...user, stallId: s.id, managing: { stallId: s.id, code, sellerId: s.seller_id } };
      const path = auditPath(req);
      if (path === null) { next(); return; }
      // Body JSON được đọc sau middleware này → chi tiết tính lúc auditMiddleware ghi (khi trả lời).
      Object.defineProperty(res.locals, "audit", {
        configurable: true, enumerable: true,
        get: () => ({ action: "seller." + auditAction(req.method, path), target: code, detail: { method: req.method, path: req.baseUrl + req.path, ...bodyOf(req) } }),
      });
      audit(req, res, next);
    } catch (e) {
      next(e);
    }
  };
}

/** Không ghi: đọc, ping presence, xin vé upload (chưa đổi gì), gửi thử webhook. */
const SKIP = new Set(["/presence", "/uploads", "/notify/test"]);

/** "/api/seller/products/12" → "/products"; null = không ghi nhật ký. */
function auditPath(req: Request): string | null {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return null;
  const p = (req.baseUrl + req.path).replace(/^\/api(\/seller)?/, "").split("/").filter((x) => x && !/^\d+$/.test(x));
  const path = "/" + p.join("/");
  return SKIP.has(path) ? null : path;
}

/** Body đã đọc, che link webhook (chứa token). */
function bodyOf(req: Request): { body?: Record<string, unknown> } {
  const b = req.body as Record<string, unknown> | undefined;
  if (!b || typeof b !== "object" || Object.keys(b).length === 0) return {};
  return { body: "webhook" in b ? { ...b, webhook: b.webhook ? "***" : b.webhook } : b };
}
