import type { NextFunction, Request, Response } from "express";
import type { Sql } from "../db/index.ts";
import type { AuthedRequest } from "../auth.ts";
import type { AuditEntry } from "../../shared/admin.ts";

/** Ai làm (null = hệ thống). */
export interface AuditActor { id: string; email: string }

/** Ghi đè dòng nhật ký mà middleware tự ghi cho request này; false = không ghi (route tự gọi logAudit). */
export type AuditOverride = { action?: string; target?: string; detail?: Record<string, unknown> } | false;

const DETAIL_MAX = 4000;

/** Chi tiết quá dài (vd. cả danh sách slide) → chỉ giữ tên các khóa. */
function clampDetail(detail: Record<string, unknown>): Record<string, unknown> {
  const s = JSON.stringify(detail ?? {});
  if (s.length <= DETAIL_MAX) return detail ?? {};
  return { truncated: true, keys: Object.keys(detail) };
}

/**
 * Ghi một dòng nhật ký quản trị. Không bao giờ throw (lỗi chỉ ghi log): nhật ký hỏng không làm hỏng thao tác.
 * action dạng "stall.update", "order.confirm"…; target là đối tượng dễ đọc (mã ô, mã đơn, email…).
 */
export async function logAudit(
  sql: Sql, actor: AuditActor | null, action: string, target: string, detail: Record<string, unknown> = {},
): Promise<void> {
  try {
    await sql`insert into admin_audit (actor_id, actor_email, action, target, detail)
      values (${actor?.id ?? null}, ${actor?.email ?? ""}, ${action.slice(0, 80)}, ${target.slice(0, 200)}, ${sql.json(clampDetail(detail) as never)})`;
  } catch (e) {
    console.warn(`[audit] Không ghi được nhật ký ${action}:`, (e as Error).message);
  }
}

/** Route đặt chi tiết riêng cho dòng nhật ký middleware sẽ ghi (hoặc false để bỏ qua). */
export function setAudit(res: Response, o: AuditOverride): void {
  res.locals.audit = o;
}

/** Tên tài nguyên trong đường dẫn /api/admin/<x> → tên trong action. */
const RESOURCE: Record<string, string> = {
  stalls: "stall", users: "user", orders: "order", donations: "donation", banners: "banner",
  "rent-requests": "rental", auctions: "auction", settings: "settings", aoi: "aoi", stage: "stage",
};
const VERB: Record<string, string> = { POST: "create", PUT: "update", PATCH: "update", DELETE: "remove" };

/** "POST /orders/:id/confirm" → "order.confirm"; "PATCH /stalls/:id" → "stall.update". */
export function auditAction(method: string, pattern: string): string {
  const parts = pattern.split("/").filter((p) => p && !p.startsWith(":"));
  const res = RESOURCE[parts[0] ?? ""] ?? parts[0] ?? "admin";
  const last = parts.length > 1 ? parts[parts.length - 1] : null;
  return `${res}.${last ?? VERB[method] ?? method.toLowerCase()}`;
}

/** Bỏ qua: xin vé upload (chưa đổi gì), gửi thử webhook. */
const SKIP = [/\/uploads$/, /^\/notify\/test$/];

/**
 * Middleware cho router /api/admin: mọi thao tác ghi (không phải GET) thành công của admin / cộng tác viên được ghi
 * nhật ký — kể cả route ở file khác gắn vào cùng router (đơn hàng, ủng hộ, đấu giá, thuê sạp, banner).
 * Ghi xong rồi mới gửi trả lời (chặn res.end): người gọi thấy trả lời là dòng nhật ký đã có.
 * Route muốn ghi chi tiết rõ hơn gọi setAudit(res, {...}) trước khi trả lời.
 */
export function auditMiddleware(sql: Sql) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") { next(); return; }
    const path = req.path;
    if (SKIP.some((re) => re.test(path))) { next(); return; }
    // Bắt body JSON trả về để lấy mã (mã đơn, mã UH…) làm đối tượng.
    let payload: unknown;
    const json = res.json.bind(res);
    res.json = (body: unknown) => { payload = body; return json(body); };
    const end = res.end.bind(res) as (...a: unknown[]) => Response;
    let logged = false;
    res.end = ((...args: unknown[]) => {
      const o = res.locals.audit as AuditOverride | undefined;
      if (logged || res.statusCode >= 400 || o === false) return end(...args);
      logged = true;
      const user = (req as AuthedRequest).user;
      const base = req.baseUrl.replace(/^\/api\/admin/, "");
      const pattern = req.route?.path ? base + String(req.route.path) : path;
      const params = { ...req.params } as Record<string, string>;
      const id = params.id ?? params.stallId ?? Object.values(params)[0];
      const code = payload && typeof payload === "object" && typeof (payload as { code?: unknown }).code === "string"
        ? (payload as { code: string }).code : null;
      const body = req.body && typeof req.body === "object" && Object.keys(req.body as object).length ? req.body as Record<string, unknown> : undefined;
      void logAudit(sql, user ? { id: user.id, email: user.email } : null,
        o?.action ?? auditAction(req.method, pattern),
        o?.target ?? code ?? (id ? `#${id}` : ""),
        o?.detail ?? { ...(Object.keys(params).length ? { params } : {}), ...(body ? { body } : {}) },
      ).finally(() => end(...args));
      return res;
    }) as typeof res.end;
    next();
  };
}

export interface AuditQuery { actor?: string; action?: string; limit?: number }

/** 200 dòng mới nhất; lọc theo email người làm (chứa) và action (đúng, hoặc tiền tố "stall."). */
export async function listAudit(sql: Sql, q: AuditQuery): Promise<{ entries: AuditEntry[]; actions: string[] }> {
  const like = (s: string) => "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = await sql<{ id: string; at: Date; actor_email: string; action: string; target: string; detail: Record<string, unknown> }[]>`
    select id::text, at, actor_email, action, target, detail from admin_audit
    where true
      ${q.actor ? sql`and actor_email ilike ${like(q.actor)}` : sql``}
      ${q.action ? (q.action.endsWith(".") ? sql`and action like ${q.action.replace(/[\\%_]/g, "\\$&") + "%"}` : sql`and action = ${q.action}`) : sql``}
    order by at desc, id desc limit ${Math.min(q.limit ?? 200, 200)}`;
  const actions = await sql<{ action: string }[]>`select distinct action from admin_audit order by action`;
  return {
    entries: rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor_email, action: r.action, target: r.target, detail: r.detail })),
    actions: actions.map((a) => a.action),
  };
}
