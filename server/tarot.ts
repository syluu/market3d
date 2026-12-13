import express, { type Application, type Request } from "express";
import { requireRole, type Auth, type AuthedRequest } from "./auth.ts";
import type { Sql } from "./db/index.ts";
import { loadSettings } from "./settings.ts";
import { RateLimiter, rateLimit } from "./rateLimit.ts";
import { handle } from "./api/handle.ts";
import type { FetchFn } from "./notify/chat.ts";
import { ValidationError } from "./validate.ts";
import {
  TAROT_MODEL_RE, parseTarotReply, parseTarotRequest, tarotPrompt,
  type TarotAiLimit, type TarotAiReply, type TarotAiRequest, type TarotQuotaView,
} from "../shared/tarotAi.ts";

/**
 * Thầy Tarot AI (shared/tarotAi.ts): POST /api/tarot/reading → gọi OpenRouter, trả lời giải 3 lá theo câu hỏi của khách.
 * Khóa OPENROUTER_API_KEY chỉ nằm ở server. Tắt trong Cài đặt / chưa có khóa / hết lượt / model lỗi → lỗi, client dùng
 * lời giải cố định. Lượt mỗi người / cả chợ một ngày (giờ Việt Nam) theo Cài đặt (tarotAiLimit), đếm trong bảng tarot_ai_usage.
 */

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const TIMEOUT_MS = 25_000;

export class AiError extends Error {}

/** Gọi chat completions của OpenRouter, trả về chữ model viết. */
export async function askOpenRouter(o: {
  apiKey: string; model: string; system: string; user: string; fetch?: FetchFn; timeoutMs?: number; maxTokens?: number;
}): Promise<string> {
  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(OPENROUTER_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${o.apiKey}`, "Content-Type": "application/json", "X-Title": "Cho 3D" },
      body: JSON.stringify({
        model: o.model,
        messages: [{ role: "system", content: o.system }, { role: "user", content: o.user }],
        // Model có "suy nghĩ" (vd. Claude Haiku 5.5) mặc định nghĩ hàng trăm token trước khi viết → chậm và hết max_tokens
        // giữa chừng. Lời giải bài không cần suy luận dài: nghĩ ít, không trả phần suy nghĩ về. Model không hỗ trợ thì bỏ qua.
        reasoning: { effort: "low", exclude: true },
        max_tokens: o.maxTokens ?? 1500,
        temperature: 0.9,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (e) {
    throw new AiError((e as Error).name === "TimeoutError" ? "Model trả lời quá lâu" : `Không gọi được OpenRouter: ${(e as Error).message}`);
  }
  const body = (await res.json().catch(() => null)) as
    { choices?: { message?: { content?: unknown } }[]; error?: { message?: unknown } } | null;
  if (!res.ok || body?.error) {
    const why = typeof body?.error?.message === "string" ? body.error.message.slice(0, 200) : `HTTP ${res.status}`;
    if (res.status === 401) {
      const expired = /expired/i.test(why);
      throw new AiError(expired ? "Khóa OPENROUTER_API_KEY đã hết hạn: tạo khóa mới ở openrouter.ai → Keys" : `Khóa OPENROUTER_API_KEY bị từ chối (${why})`);
    }
    if (res.status === 402) throw new AiError("Tài khoản OpenRouter đã hết tiền, nạp thêm credit rồi thử lại");
    throw new AiError(`OpenRouter báo lỗi: ${why}`);
  }
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new AiError("Model không trả lời");
  return content;
}

/** Hỏi model, đọc JSON lời giải. */
export async function aiReading(
  req: TarotAiRequest, o: { apiKey: string; model: string; fetch?: FetchFn; name?: string },
): Promise<TarotAiReply> {
  const { system, user } = tarotPrompt(req, o.name);
  const text = await askOpenRouter({ ...o, system, user });
  const reply = parseTarotReply(text);
  if (!reply) throw new AiError("Model trả lời sai định dạng");
  return reply;
}

/** Ngày theo giờ Việt Nam, dạng "YYYY-MM-DD" (cột date của tarot_ai_usage). */
export function vnDay(t: number): string {
  return new Date(t + 7 * 3_600_000).toISOString().slice(0, 10);
}

export type TurnResult = { ok: true; day: string; left: number } | { ok: false; error: string };

/**
 * Giữ một lượt AI cho khách (bảng tarot_ai_usage): còn lượt của mình và cả chợ chưa chạm trần thì n + 1.
 * Khóa chung trong transaction để hai người bấm cùng lúc không vượt trần cả chợ.
 */
export async function takeTarotTurn(sql: Sql, uid: string, limit: TarotAiLimit, now = Date.now()): Promise<TurnResult> {
  const day = vnDay(now);
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('tarot_ai_usage'))`;
    const [{ total }] = await tx<{ total: number }[]>`select coalesce(sum(n), 0)::int as total from tarot_ai_usage where day = ${day}`;
    if (total >= limit.perDay) return { ok: false, error: "Hôm nay thầy AI đã xem cho quá nhiều người, mai bạn quay lại nhé" } as const;
    const rows = await tx<{ n: number }[]>`
      insert into tarot_ai_usage (day, user_id, n) values (${day}, ${uid}, 1)
      on conflict (day, user_id) do update set n = tarot_ai_usage.n + 1 where tarot_ai_usage.n < ${limit.perUser}
      returning n`;
    if (!rows.length) return { ok: false, error: `Hôm nay bạn đã dùng hết ${limit.perUser} lượt hỏi thầy AI, mai quay lại nhé` } as const;
    return { ok: true, day, left: Math.max(0, limit.perUser - rows[0].n) } as const;
  });
}

/** Trả lại lượt khi gọi model lỗi (khách không mất lượt). */
export async function refundTarotTurn(sql: Sql, uid: string, day: string): Promise<void> {
  await sql`update tarot_ai_usage set n = n - 1 where day = ${day} and user_id = ${uid} and n > 0`;
}

/** Hôm nay: cả chợ đã dùng bao nhiêu lượt, người này đã dùng bao nhiêu. */
export async function tarotUsage(sql: Sql, uid: string | null, now = Date.now()): Promise<{ total: number; mine: number }> {
  const day = vnDay(now);
  const [r] = await sql<{ total: number; mine: number }[]>`
    select coalesce(sum(n), 0)::int as total, coalesce(sum(n) filter (where user_id = ${uid}), 0)::int as mine
    from tarot_ai_usage where day = ${day}`;
  return r;
}

export interface TarotDeps {
  auth: Auth;
  sql: Sql;
  /** OPENROUTER_API_KEY ("" = chưa cài → AI tắt). */
  apiKey: string;
  fetch?: FetchFn;
  /** Giờ hiện tại (test đổi ngày). */
  now?: () => number;
  /** Mặc định 4 lượt / phút mỗi người. */
  perMinute?: RateLimiter;
}

const userOf = (req: Request) => (req as AuthedRequest).user;

export function tarotApiRoutes(app: Application, d: TarotDeps) {
  const now = d.now ?? Date.now;
  const json = express.json({ limit: "2kb" });

  app.post("/api/tarot/reading", d.auth.required, json, rateLimit(d.perMinute ?? new RateLimiter(4)), handle(async (req, res) => {
    const s = await loadSettings(d.sql);
    if (!s.tarotAi || !d.apiKey) { res.status(503).json({ error: "Thầy AI đang nghỉ" }); return; }
    const p = parseTarotRequest(req.body);
    if (!p.ok) throw new ValidationError(p.error);
    const me = userOf(req), uid = me.id;
    const turn = await takeTarotTurn(d.sql, uid, s.tarotAiLimit, now());
    if (!turn.ok) { res.status(429).json({ error: turn.error }); return; }
    const t0 = Date.now();
    try {
      const reply = await aiReading(p.value, { apiKey: d.apiKey, model: s.tarotAiModel, fetch: d.fetch, name: me.displayName });
      res.json({ ...reply, left: turn.left });
      console.log(`[tarot] AI ${s.tarotAiModel} ${Date.now() - t0}ms (khách còn ${turn.left} lượt hôm nay)`);
    } catch (e) {
      await refundTarotTurn(d.sql, uid, turn.day);
      if (!(e instanceof AiError)) throw e;
      console.warn(`[tarot] AI ${s.tarotAiModel} lỗi sau ${Date.now() - t0}ms: ${e.message}`);
      res.status(502).json({ error: "Thầy AI đang bận" });
    }
  }));

  // Khách: hôm nay còn bao nhiêu lượt hỏi thầy AI (bảng xem bài hiện số lượt, hết thì bỏ bước gõ câu hỏi).
  app.get("/api/tarot/quota", d.auth.required, handle(async (req, res) => {
    const s = await loadSettings(d.sql);
    const { total, mine } = await tarotUsage(d.sql, userOf(req).id, now());
    const left = total >= s.tarotAiLimit.perDay ? 0 : Math.max(0, s.tarotAiLimit.perUser - mine);
    res.setHeader("Cache-Control", "no-store");
    res.json({ left, perUser: s.tarotAiLimit.perUser } satisfies TarotQuotaView);
  }));

  // Trang admin: đã có khóa chưa, hôm nay dùng bao nhiêu lượt; thử một lượt với model đang chọn trong ô (chưa cần lưu).
  const admin = [d.auth.required, requireRole("admin"), json] as const;
  app.get("/api/admin/tarot", ...admin, handle(async (_req, res) => {
    res.json({ keySet: !!d.apiKey, usedToday: (await tarotUsage(d.sql, null, now())).total });
  }));
  app.post("/api/admin/tarot/test", ...admin, rateLimit(new RateLimiter(6)), handle(async (req, res) => {
    if (!d.apiKey) throw new ValidationError("Server chưa có OPENROUTER_API_KEY");
    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";
    if (!TAROT_MODEL_RE.test(model)) throw new ValidationError("Tên model không hợp lệ");
    const sample: TarotAiRequest = { topic: "work", question: "Năm tới mình có nên xin chuyển sang nhóm mới không?", cards: [0, 9, 19] };
    const t0 = Date.now();
    try {
      const reply = await aiReading(sample, { apiKey: d.apiKey, model, fetch: d.fetch, name: userOf(req).displayName });
      res.json({ ok: true, ms: Date.now() - t0, question: sample.question, reply });
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      res.json({ ok: false, ms: Date.now() - t0, error: e.message });
    }
  }));
}
