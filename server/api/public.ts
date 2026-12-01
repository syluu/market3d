import express, { type Application, type NextFunction, type Request, type Response } from "express";
import type { AppConfig } from "../../shared/catalog.ts";
import { toMeView, type Auth, type AuthedRequest } from "../auth.ts";
import { etagOf, loadStallDetail, type CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { updateMe } from "../me.ts";
import { ConflictError } from "../admin/errors.ts";
import { parseMePatch, ValidationError } from "../validate.ts";

export interface PublicDeps {
  /** null khi chưa cấu hình Supabase/DB → /api/me trả 503 */
  auth: Auth | null;
  catalog: CatalogStore;
  sql: Sql | null;
  config: AppConfig;
  /** Người dùng vừa đổi tên hiển thị: room đổi tên nhân vật đang trong chợ (world.renamed). */
  onRenamed?: (userId: string, name: string) => void;
}

/** So khớp yếu (weak) theo RFC 9110: chấp nhận danh sách và tiền tố W/. Bỏ qua Cache-Control của request
 *  (req.fresh của Express coi "no-cache" là stale, mà fetch/trình duyệt hay gửi khi tải lại). */
function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const norm = (t: string) => t.trim().replace(/^W\//, "");
  return header.trim() === "*" || header.split(",").some((t) => norm(t) === norm(etag));
}

function sendWithEtag(req: Request, res: Response, etag: string, body: unknown) {
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "no-cache"); // luôn hỏi lại, nhưng 304 thì không tải lại
  if (matchesEtag(req.get("if-none-match"), etag)) { res.status(304).end(); return; }
  res.json(body);
}

export function publicRoutes(app: Application, d: PublicDeps) {
  app.get("/api/config", (_req, res) => { res.json(d.config); });

  app.get("/api/stalls", (req, res) => {
    // Server vừa khởi động, DB chưa tải xong: đừng trả catalog rỗng (client sẽ xóa chợ đang đúng
    // và ghi đè bản lưu dự phòng). 503 → client dùng bản lưu localStorage.
    if (!d.catalog.ready) { res.setHeader("Retry-After", "5"); res.status(503).json({ error: "Đang tải danh sách sạp" }); return; }
    const { catalog, etag } = d.catalog.current;
    sendWithEtag(req, res, etag, catalog);
  });

  app.get("/api/stalls/:id", async (req, res, next) => {
    const raw = String(req.params.id);
    const id = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
    if (id <= 0) { res.status(400).json({ error: "id không hợp lệ" }); return; }
    if (!d.sql) { res.status(404).json({ error: "Không có sạp" }); return; }
    try {
      const detail = await loadStallDetail(d.sql, d.config.imageBaseUrl, id);
      if (!detail) { res.status(404).json({ error: "Không có sạp" }); return; }
      sendWithEtag(req, res, etagOf(detail), detail);
    } catch (e) { next(e); }
  });

  if (d.auth && d.sql) {
    const sql = d.sql;
    app.get("/api/me", d.auth.required, (req, res) => { res.json(toMeView((req as AuthedRequest).user)); });
    // Người dùng tự đổi tên hiển thị / trang phục; { confirmName: true } = giữ tên Google, không hỏi lại.
    app.patch("/api/me", d.auth.required, express.json({ limit: "4kb" }), async (req, res, next) => {
      try {
        const u = (req as AuthedRequest).user;
        const { user, nameChanged } = await updateMe(sql, u, parseMePatch(req.body));
        // Tên người bán hiện trong catalog → nạp lại để mọi người thấy tên mới.
        if (nameChanged && user.stallId !== null) await d.catalog.reload();
        // Nhân vật đang trong chợ đổi tên ngay (mọi người đang thấy họ nhận tên mới ở bản cập nhật kế tiếp).
        if (nameChanged) d.onRenamed?.(user.id, user.displayName);
        res.json(toMeView(user));
      } catch (e) {
        if (e instanceof ValidationError) { res.status(400).json({ error: e.message }); return; }
        if (e instanceof ConflictError) { res.status(409).json({ error: e.message }); return; }
        next(e);
      }
    });
  } else {
    app.use("/api/me", (_req, res) => { res.status(503).json({ error: "Đăng nhập chưa được cấu hình" }); });
  }
}

/** Đăng ký SAU CÙNG: /api không khớp → 404 JSON; lỗi bất ngờ → 500 JSON thay vì trang HTML của Express. */
export function apiFallbacks(app: Application) {
  app.use("/api", (_req: Request, res: Response) => { res.status(404).json({ error: "Không tìm thấy" }); });
  app.use("/api", (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    const e = err as { type?: string };
    if (e.type === "entity.parse.failed") { res.status(400).json({ error: "JSON không hợp lệ" }); return; }
    if (e.type === "entity.too.large") { res.status(413).json({ error: "Dữ liệu quá lớn" }); return; }
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: "Yêu cầu không hợp lệ" });
      return;
    }
    console.error("[api] lỗi:", err);
    res.status(500).json({ error: "Lỗi máy chủ" });
  });
}
