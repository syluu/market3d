import express, { type Application, type NextFunction, type Request, type Response } from "express";
import type { AoiStatus } from "../../shared/admin.ts";
import { requireRole, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "../aoiSettings.ts";
import { createStall, deleteStall, listStalls, updateStall } from "../admin/stalls.ts";
import { listUsers, updateUser } from "../admin/users.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { parseId, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "../validate.ts";

export interface AdminDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** Số người online và số người mỗi người thấy trung bình (từ room) */
  stats: () => Promise<{ online: number; visibleAvg: number }>;
}

type Handler = (req: Request, res: Response) => Promise<void>;

/** Bọc handler: lỗi nghiệp vụ → 400/404/409, còn lại → apiFallbacks (500). */
const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof ValidationError) res.status(400).json({ error: e.message });
    else if (e instanceof NotFoundError) res.status(404).json({ error: e.message });
    else if (e instanceof ConflictError) res.status(409).json({ error: e.message });
    else next(e);
  }
};

export function adminApiRoutes(app: Application, d: AdminDeps) {
  const r = express.Router();
  r.use(d.auth.required, requireRole("admin"), express.json({ limit: "16kb" }));

  /** Ghi xong thì nạp lại catalog trước khi trả lời → client tải /api/stalls thấy ngay. */
  const changed = () => d.catalog.reload();

  const aoiStatus = async (): Promise<AoiStatus> => {
    const s = await d.stats();
    return { settings: { ...aoiSettings }, limits: AOI_LIMITS, online: s.online, visibleAvg: Math.round(s.visibleAvg * 10) / 10 };
  };

  r.get("/stalls", handle(async (_req, res) => { res.json({ stalls: await listStalls(d.sql) }); }));
  r.post("/stalls", handle(async (req, res) => {
    const input = parseStallInput(req.body, "create");
    const s = await createStall(d.sql, { ...input, name: input.name! });
    await changed();
    res.status(201).json(s);
  }));
  r.patch("/stalls/:id", handle(async (req, res) => {
    const s = await updateStall(d.sql, parseId(String(req.params.id)), parseStallInput(req.body, "update"));
    await changed();
    res.json(s);
  }));
  r.delete("/stalls/:id", handle(async (req, res) => {
    await deleteStall(d.sql, parseId(String(req.params.id)));
    await changed();
    res.status(204).end();
  }));

  r.get("/users", handle(async (req, res) => {
    res.json({ users: await listUsers(d.sql, String(req.query.q ?? "").slice(0, 100)) });
  }));
  r.patch("/users/:id", handle(async (req, res) => {
    const actor = (req as AuthedRequest).user.id;
    res.json(await updateUser(d.sql, actor, parseUuid(String(req.params.id)), parseUserPatch(req.body)));
  }));

  r.get("/aoi", handle(async (_req, res) => { res.json(await aoiStatus()); }));
  r.post("/aoi", handle(async (req, res) => {
    const result = updateAoiSettings(req.body);
    if (!result.ok) throw new ValidationError(result.error);
    console.log(`[admin] AOI → ${JSON.stringify(result.settings)}`);
    res.json(await aoiStatus());
  }));

  app.use("/api/admin", r);
}
