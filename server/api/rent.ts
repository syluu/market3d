import express, { type Application, type Router } from "express";
import type { Auth, AuthedRequest, AuthUser } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { parseId } from "../validate.ts";
import { handle } from "./handle.ts";
import {
  approveRentRequest, cancelRentRequest, createRentRequest, listRentRequests, parseRentInput, parseRentSlot, rejectRentRequest,
  rentSlotInfo,
} from "../rent/requests.ts";

export interface RentDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** Mặc định 10 lần gửi / hủy đăng ký mỗi phút mỗi người. */
  writes?: RateLimiter;
}

/**
 * Đăng ký thuê sạp (người dùng):
 *  GET  /api/rent/:slot      tình trạng ô (số người đang chờ; đăng ký của mình nếu gửi kèm token)
 *  POST /api/rent            { slot, stallName, note } — email lấy từ tài khoản, không nhận từ client
 *  POST /api/rent/:id/cancel hủy đăng ký đang chờ của mình
 */
export function rentRoutes(app: Application, d: RentDeps) {
  const r = express.Router();
  const writes = rateLimit(d.writes ?? new RateLimiter(10));
  const rows = () => d.catalog.current.catalog.rows;

  /** Token không bắt buộc: có thì kèm đăng ký của mình; token hỏng thì coi như khách. */
  const optionalUser = async (req: express.Request): Promise<AuthUser | null> => {
    const m = /^Bearer\s+(.+)$/i.exec(req.get("authorization") ?? "");
    if (!m) return null;
    try { const u = await d.auth.userFromToken(m[1]); return u.disabled ? null : u; } catch { return null; }
  };

  r.get("/:slot", handle(async (req, res) => {
    const slot = parseRentSlot(String(req.params.slot), rows());
    const u = await optionalUser(req);
    res.setHeader("Cache-Control", "no-store");
    res.json(await rentSlotInfo(d.sql, slot, u?.id ?? null));
  }));
  r.post("/", d.auth.required, writes, express.json({ limit: "4kb" }), handle(async (req, res) => {
    const u = (req as AuthedRequest).user;
    const input = parseRentInput(req.body, rows());
    const created = await createRentRequest(d.sql, u, input);
    console.log(`[rent] ${u.email} đăng ký thuê ô ${created.code}: "${created.stallName}"`);
    res.status(201).json(created);
  }));
  r.post("/:id/cancel", d.auth.required, writes, handle(async (req, res) => {
    await cancelRentRequest(d.sql, (req as AuthedRequest).user.id, parseId(String(req.params.id)));
    res.status(204).end();
  }));
  app.use("/api/rent", r);
}

/**
 * Tab admin "Thuê sạp" (gắn vào router /api/admin — đã có auth + requireStaff + express.json; cộng tác viên dùng được):
 *  GET  /api/admin/rent-requests
 *  POST /api/admin/rent-requests/:id/approve → tạo sạp cho người đăng ký, nạp lại catalog
 *  POST /api/admin/rent-requests/:id/reject  { reason? }
 */
export function adminRentRoutes(r: Router, d: { sql: Sql; changed: () => Promise<void> }) {
  r.get("/rent-requests", handle(async (_req, res) => { res.json({ requests: await listRentRequests(d.sql) }); }));
  r.post("/rent-requests/:id/approve", handle(async (req, res) => {
    const u = (req as AuthedRequest).user;
    const stallId = await approveRentRequest(d.sql, parseId(String(req.params.id)), u.id);
    await d.changed();
    console.log(`[rent] ${u.email} duyệt đăng ký ${req.params.id} → sạp ${stallId}`);
    res.json({ stallId });
  }));
  r.post("/rent-requests/:id/reject", handle(async (req, res) => {
    const u = (req as AuthedRequest).user;
    await rejectRentRequest(d.sql, parseId(String(req.params.id)), u.id, (req.body as { reason?: unknown } | undefined)?.reason);
    res.status(204).end();
  }));
}
