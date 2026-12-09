import express, { type Application, type Request } from "express";
import { requireRole, type Auth, type AuthedRequest } from "./auth.ts";
import type { Sql } from "./db/index.ts";
import { loadSettings } from "./settings.ts";
import { RateLimiter, rateLimit } from "./rateLimit.ts";
import { handle } from "./api/handle.ts";
import type { FetchFn } from "./notify/chat.ts";
import { ValidationError } from "./validate.ts";
import {
  TAROT_AI_DAILY, TAROT_AI_DAILY_ALL, TAROT_MODEL_RE, parseTarotReply, parseTarotRequest, tarotPrompt,
  type TarotAiReply, type TarotAiRequest,
} from "../shared/tarotAi.ts";
import { vnDayStart } from "../shared/events.ts";

/**
 * Thầy Tarot AI (shared/tarotAi.ts): POST /api/tarot/reading → gọi OpenRouter, trả lời giải 3 lá theo câu hỏi của khách.
 * Khóa OPENROUTER_API_KEY chỉ nằm ở server. Tắt trong Cài đặt / chưa có khóa / hết lượt / model lỗi → lỗi, client dùng
 * lời giải cố định. Đếm lượt trong RAM theo ngày giờ Việt Nam (server khởi động lại thì đếm lại).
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
export async function aiReading(req: TarotAiRequest, o: { apiKey: string; model: string; fetch?: FetchFn }): Promise<TarotAiReply> {
  const { system, user } = tarotPrompt(req);
  const text = await askOpenRouter({ ...o, system, user });
  const reply = parseTarotReply(text);
  if (!reply) throw new AiError("Model trả lời sai định dạng");
  return reply;
}

/** Đếm lượt AI mỗi người / cả chợ trong ngày (giờ Việt Nam). */
export class TarotQuota {
  private day = 0;
  private perUser = new Map<string, number>();
  private all = 0;

  constructor(private perUserMax = TAROT_AI_DAILY, private allMax = TAROT_AI_DAILY_ALL, private now: () => number = Date.now) {}

  private roll() {
    const d = vnDayStart(this.now());
    if (d !== this.day) { this.day = d; this.perUser.clear(); this.all = 0; }
  }
  /** Giữ một lượt; null = được, chuỗi = lý do hết lượt. */
  take(user: string): string | null {
    this.roll();
    if (this.all >= this.allMax) return "Hôm nay thầy AI đã xem cho quá nhiều người, mai bạn quay lại nhé";
    const n = this.perUser.get(user) ?? 0;
    if (n >= this.perUserMax) return `Mỗi ngày thầy AI xem cho mỗi người ${this.perUserMax} lượt, mai bạn quay lại nhé`;
    this.perUser.set(user, n + 1);
    this.all++;
    return null;
  }
  /** Trả lại lượt khi gọi model lỗi (khách không mất lượt). */
  refund(user: string) {
    this.roll();
    const n = this.perUser.get(user) ?? 0;
    if (n > 0) { this.perUser.set(user, n - 1); this.all--; }
  }
  get usedToday() { this.roll(); return this.all; }
}

export interface TarotDeps {
  auth: Auth;
  sql: Sql;
  /** OPENROUTER_API_KEY ("" = chưa cài → AI tắt). */
  apiKey: string;
  fetch?: FetchFn;
  quota?: TarotQuota;
  /** Mặc định 4 lượt / phút mỗi người. */
  perMinute?: RateLimiter;
}

const userOf = (req: Request) => (req as AuthedRequest).user;

export function tarotApiRoutes(app: Application, d: TarotDeps) {
  const quota = d.quota ?? new TarotQuota();
  const json = express.json({ limit: "2kb" });

  app.post("/api/tarot/reading", d.auth.required, json, rateLimit(d.perMinute ?? new RateLimiter(4)), handle(async (req, res) => {
    const s = await loadSettings(d.sql);
    if (!s.tarotAi || !d.apiKey) { res.status(503).json({ error: "Thầy AI đang nghỉ" }); return; }
    const p = parseTarotRequest(req.body);
    if (!p.ok) throw new ValidationError(p.error);
    const uid = userOf(req).id;
    const denied = quota.take(uid);
    if (denied) { res.status(429).json({ error: denied }); return; }
    const t0 = Date.now();
    try {
      res.json(await aiReading(p.value, { apiKey: d.apiKey, model: s.tarotAiModel, fetch: d.fetch }));
      console.log(`[tarot] AI ${s.tarotAiModel} ${Date.now() - t0}ms (hôm nay ${quota.usedToday} lượt)`);
    } catch (e) {
      quota.refund(uid);
      if (!(e instanceof AiError)) throw e;
      console.warn(`[tarot] AI ${s.tarotAiModel} lỗi sau ${Date.now() - t0}ms: ${e.message}`);
      res.status(502).json({ error: "Thầy AI đang bận" });
    }
  }));

  // Trang admin: đã có khóa chưa, hôm nay dùng bao nhiêu lượt; thử một lượt với model đang chọn trong ô (chưa cần lưu).
  const admin = [d.auth.required, requireRole("admin"), json] as const;
  app.get("/api/admin/tarot", ...admin, handle(async (_req, res) => {
    res.json({ keySet: !!d.apiKey, usedToday: quota.usedToday, perUser: TAROT_AI_DAILY, all: TAROT_AI_DAILY_ALL });
  }));
  app.post("/api/admin/tarot/test", ...admin, rateLimit(new RateLimiter(6)), handle(async (req, res) => {
    if (!d.apiKey) throw new ValidationError("Server chưa có OPENROUTER_API_KEY");
    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";
    if (!TAROT_MODEL_RE.test(model)) throw new ValidationError("Tên model không hợp lệ");
    const sample: TarotAiRequest = { topic: "work", question: "Năm tới mình có nên xin chuyển sang nhóm mới không?", cards: [0, 9, 19] };
    const t0 = Date.now();
    try {
      const reply = await aiReading(sample, { apiKey: d.apiKey, model, fetch: d.fetch });
      res.json({ ok: true, ms: Date.now() - t0, question: sample.question, reply });
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      res.json({ ok: false, ms: Date.now() - t0, error: e.message });
    }
  }));
}
