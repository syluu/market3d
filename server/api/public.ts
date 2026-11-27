import type { Application, Request, Response } from "express";
import type { AppConfig } from "../../shared/catalog.ts";
import { toMeView, type Auth, type AuthedRequest } from "../auth.ts";
import { etagOf, loadStallDetail, type CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";

export interface PublicDeps {
  /** null khi chưa cấu hình Supabase/DB → /api/me trả 503 */
  auth: Auth | null;
  catalog: CatalogStore;
  sql: Sql | null;
  config: AppConfig;
}

function sendWithEtag(req: Request, res: Response, etag: string, body: unknown) {
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "no-cache"); // luôn hỏi lại, nhưng 304 thì không tải lại
  if (req.get("if-none-match") === etag) { res.status(304).end(); return; }
  res.json(body);
}

export function publicRoutes(app: Application, d: PublicDeps) {
  app.get("/api/config", (_req, res) => { res.json(d.config); });

  app.get("/api/stalls", (req, res) => {
    const { catalog, etag } = d.catalog.current;
    sendWithEtag(req, res, etag, catalog);
  });

  app.get("/api/stalls/:id", async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "id không hợp lệ" }); return; }
    if (!d.sql) { res.status(404).json({ error: "Không có sạp" }); return; }
    try {
      const detail = await loadStallDetail(d.sql, d.config.imageBaseUrl, id);
      if (!detail) { res.status(404).json({ error: "Không có sạp" }); return; }
      sendWithEtag(req, res, etagOf(detail), detail);
    } catch (e) { next(e); }
  });

  if (d.auth) {
    app.get("/api/me", d.auth.required, (req, res) => { res.json(toMeView((req as AuthedRequest).user)); });
  } else {
    app.get("/api/me", (_req, res) => { res.status(503).json({ error: "Đăng nhập chưa được cấu hình" }); });
  }
}
