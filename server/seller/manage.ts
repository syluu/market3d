import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Sql } from "../db/index.ts";
import type { AuthedRequest } from "../auth.ts";
import { slotPosition } from "../../shared/catalog.ts";

/**
 * Admin / cộng tác viên quản lý hộ sạp: trang /seller/?stall=<id> gửi header này với mọi request /api/seller/* và
 * /api/uploads/*. Không có header → như cũ (người bán dùng sạp của mình).
 */
export const MANAGE_STALL_HEADER = "x-manage-stall";

/**
 * Đặt sau `auth.required`, trước `requireStall`. Có header: chỉ staff (admin / cộng tác viên) được qua, sạp phải còn;
 * request được xử lý như của sạp đó (`req.user` là bản sao với `stallId` của sạp và `managing`).
 */
export function manageStall(sql: Sql): RequestHandler {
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
      (req as AuthedRequest).user = {
        ...user, stallId: s.id, managing: { stallId: s.id, code: slotPosition(s.slot).code, sellerId: s.seller_id },
      };
      next();
    } catch (e) {
      next(e);
    }
  };
}
