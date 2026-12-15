import { createHash, randomBytes } from "node:crypto";
import type { Application, Response } from "express";
import { createRemoteJWKSet, errors, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import type { Sql } from "./db/index.ts";
import type { GoogleConfig } from "./env.ts";
import { ACCESS_TOKEN_TTL_S, sessionKey, signAccessToken, type SessionIdentity } from "./sessionToken.ts";

/**
 * Đăng nhập Google trực tiếp — không cần Supabase hay Keycloak (bật bằng GOOGLE_CLIENT_ID, xem env.ts).
 *
 * Luồng (Authorization Code + PKCE, client bí mật ở server):
 *   GET  /auth/google/login?return=/seller/  → cookie luồng (state, nonce, PKCE) đã ký → chuyển sang Google
 *   GET  /auth/google/callback?code&state     → đổi code lấy id_token, xác minh → tạo phiên → cookie phiên → về trang cũ
 *   POST /auth/refresh                        → (cookie phiên) access token mới, sống 15 phút
 *   POST /auth/logout                         → hủy phiên, xóa cookie
 *
 * Trình duyệt chỉ cần tới accounts.google.com; server cần tới oauth2.googleapis.com và www.googleapis.com.
 * Cookie phiên httpOnly (JS không đọc được), DB chỉ giữ băm SHA-256 của nó. /auth/refresh và /auth/logout bắt buộc
 * header X-Cho3d-Auth (trang khác origin không gửi được header này nếu không qua CORS preflight) → chống CSRF.
 */

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export const SESSION_COOKIE = "cho3d_session";
export const FLOW_COOKIE = "cho3d_gflow";
/** Header bắt buộc cho POST /auth/refresh, /auth/logout. */
export const CSRF_HEADER = "x-cho3d-auth";
/** Phiên trượt: mỗi lần dùng gia hạn thêm 30 ngày, nhưng không quá 90 ngày kể từ lúc đăng nhập. */
const SESSION_IDLE_DAYS = 30;
const SESSION_MAX_DAYS = 90;
const FLOW_TTL_S = 10 * 60;

export interface GoogleAuthDeps {
  sql: Sql;
  cfg: GoogleConfig;
  /** Thay khi test. */
  fetchFn?: typeof fetch;
  /** Gợi ý tên miền cho trang chọn tài khoản Google khi không đặt GOOGLE_HD (ALLOWED_EMAIL_DOMAINS có đúng một tên miền). Chỉ là gợi ý. */
  hdHint?: string;
  /** Khóa xác minh id_token của Google; mặc định tải từ GOOGLE_CERTS_URL (jose tự cache). */
  googleJwks?: JWTVerifyGetKey;
}

/** Chỉ nhận đường dẫn nội bộ ("/…", không phải "//host" hay "/\host") để không bị lợi dụng chuyển hướng ra ngoài. */
export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 512) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(raw)) return "/";
  return raw;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* bỏ cookie hỏng */ }
  }
  return out;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const b64url = (b: Buffer) => b.toString("base64url");

export function googleAuthRoutes(app: Application, d: GoogleAuthDeps): void {
  const { cfg, sql } = d;
  const fetchFn = d.fetchFn ?? fetch;
  const googleJwks = d.googleJwks ?? createRemoteJWKSet(new URL(GOOGLE_CERTS_URL));
  const flowKey = sessionKey(cfg.sessionSecret, "flow");
  const secure = cfg.redirectUri.startsWith("https:");

  const setCookie = (res: Response, name: string, value: string, path: string, maxAgeS: number) => {
    res.append("Set-Cookie", [
      `${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAgeS}`, "HttpOnly", "SameSite=Lax",
      ...(secure ? ["Secure"] : []),
    ].join("; "));
  };
  const clearCookie = (res: Response, name: string, path: string) => setCookie(res, name, "", path, 0);
  const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store");

  // ---- Bắt đầu: chuyển sang Google ----
  app.get("/auth/google/login", async (req, res) => {
    noStore(res);
    const state = b64url(randomBytes(24));
    const nonce = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(48));
    const ret = safeReturnPath(req.query.return);
    const flow = await new SignJWT({ st: state, nn: nonce, cv: verifier, rt: ret })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + FLOW_TTL_S)
      .sign(flowKey);
    setCookie(res, FLOW_COOKIE, flow, "/auth/google", FLOW_TTL_S);
    const q = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: b64url(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256",
      prompt: "select_account",
      ...(cfg.hd || d.hdHint ? { hd: cfg.hd || d.hdHint! } : {}),
    });
    res.redirect(302, `${GOOGLE_AUTH_URL}?${q}`);
  });

  // ---- Google trả về ----
  app.get("/auth/google/callback", async (req, res) => {
    noStore(res);
    const raw = parseCookies(req.get("cookie"))[FLOW_COOKIE];
    clearCookie(res, FLOW_COOKIE, "/auth/google");
    let flow: { st: string; nn: string; cv: string; rt: string };
    try {
      if (!raw) throw new Error("không có cookie luồng");
      flow = (await jwtVerify(raw, flowKey, { algorithms: ["HS256"] })).payload as typeof flow;
    } catch {
      // Hết 10 phút, bấm Back, hoặc mở link callback ở trình duyệt khác → bắt đầu lại.
      fail(res, 400, "Phiên đăng nhập đã hết hạn, hãy bấm Đăng nhập lại.");
      return;
    }
    const ret = safeReturnPath(flow.rt);
    if (typeof req.query.state !== "string" || req.query.state !== flow.st) {
      fail(res, 400, "Yêu cầu đăng nhập không hợp lệ (state), hãy thử lại.");
      return;
    }
    if (typeof req.query.error === "string") {
      // Người dùng bấm Hủy trên trang Google (access_denied) → quay lại như cũ, chưa đăng nhập.
      if (req.query.error !== "access_denied") console.warn(`[googleAuth] Google trả lỗi: ${req.query.error}`);
      res.redirect(303, ret);
      return;
    }
    if (typeof req.query.code !== "string") { fail(res, 400, "Thiếu mã đăng nhập từ Google."); return; }

    let who: SessionIdentity;
    try {
      who = await exchangeCode(req.query.code, flow.cv, flow.nn);
    } catch (e) {
      if (e instanceof LoginRejected) { fail(res, 403, e.message); return; }
      console.error("[googleAuth] Không đổi được mã đăng nhập:", e);
      fail(res, 502, "Không kết nối được Google để hoàn tất đăng nhập, hãy thử lại.");
      return;
    }

    const token = b64url(randomBytes(32));
    await sql`
      insert into auth_sessions (token_hash, google_sub, email, name, expires_at)
      values (${sha256(token)}, ${who.googleSub}, ${who.email}, ${who.name}, now() + make_interval(days => ${SESSION_IDLE_DAYS}))`;
    // Dọn phiên đã hết hạn / đã hủy từ lâu (rẻ, có index).
    void sql`delete from auth_sessions where expires_at < now() - interval '7 days'`.catch(() => {});
    setCookie(res, SESSION_COOKIE, token, "/auth", SESSION_IDLE_DAYS * 86400);
    console.log(`[googleAuth] ${who.email} đăng nhập`);
    res.redirect(303, ret);
  });

  // ---- Xin access token mới (gọi từ client/src/googleAuth.ts) ----
  app.post("/auth/refresh", async (req, res) => {
    noStore(res);
    if (!req.get(CSRF_HEADER)) { res.status(403).json({ error: "Thiếu header xác nhận" }); return; }
    const token = parseCookies(req.get("cookie"))[SESSION_COOKIE];
    if (!token) { res.status(401).json({ error: "Chưa đăng nhập" }); return; }
    const [s] = await sql<{ google_sub: string; email: string; name: string }[]>`
      update auth_sessions
      set last_used_at = now(),
          expires_at = least(now() + make_interval(days => ${SESSION_IDLE_DAYS}), created_at + make_interval(days => ${SESSION_MAX_DAYS}))
      where token_hash = ${sha256(token)} and revoked_at is null and expires_at > now()
      returning google_sub, email, name`;
    if (!s) {
      clearCookie(res, SESSION_COOKIE, "/auth");
      res.status(401).json({ error: "Phiên đăng nhập đã hết, hãy đăng nhập lại" });
      return;
    }
    const access = await signAccessToken(cfg.sessionSecret, { googleSub: s.google_sub, email: s.email, name: s.name });
    setCookie(res, SESSION_COOKIE, token, "/auth", SESSION_IDLE_DAYS * 86400);
    res.json({ token: access, expiresIn: ACCESS_TOKEN_TTL_S });
  });

  app.post("/auth/logout", async (req, res) => {
    noStore(res);
    if (!req.get(CSRF_HEADER)) { res.status(403).json({ error: "Thiếu header xác nhận" }); return; }
    const token = parseCookies(req.get("cookie"))[SESSION_COOKIE];
    if (token) await sql`update auth_sessions set revoked_at = now() where token_hash = ${sha256(token)} and revoked_at is null`;
    clearCookie(res, SESSION_COOKIE, "/auth");
    res.status(204).end();
  });

  /** Đổi code lấy id_token rồi xác minh: chữ ký Google, iss, aud, nonce, email đã xác minh, tên miền Workspace (GOOGLE_HD). */
  async function exchangeCode(code: string, verifier: string, nonce: string): Promise<SessionIdentity> {
    const r = await fetchFn(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        code, code_verifier: verifier, grant_type: "authorization_code",
        client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await r.json().catch(() => ({}))) as { id_token?: unknown; error?: unknown; error_description?: unknown };
    if (!r.ok || typeof body.id_token !== "string") {
      // invalid_grant: code đã dùng / hết hạn (bấm F5 trên trang callback) → coi như người dùng cần đăng nhập lại.
      if (body.error === "invalid_grant") throw new LoginRejected("Mã đăng nhập đã hết hạn, hãy bấm Đăng nhập lại.");
      throw new Error(`token endpoint ${r.status}: ${String(body.error ?? "")} ${String(body.error_description ?? "")}`.trim());
    }
    let p;
    try {
      ({ payload: p } = await jwtVerify(body.id_token, googleJwks, {
        issuer: GOOGLE_ISSUERS, audience: cfg.clientId, algorithms: ["RS256"], requiredClaims: ["exp", "sub", "email"], clockTolerance: "30s",
      }));
    } catch (e) {
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout)) throw new LoginRejected("Google trả về thông tin đăng nhập không hợp lệ.");
      throw e;
    }
    if (p.nonce !== nonce) throw new LoginRejected("Yêu cầu đăng nhập không hợp lệ (nonce), hãy thử lại.");
    if (p.email_verified !== true && p.email_verified !== "true") throw new LoginRejected("Email Google này chưa được xác minh.");
    const email = String(p.email).trim().toLowerCase();
    if (cfg.hd && p.hd !== cfg.hd) throw new LoginRejected(`Chỉ đăng nhập được bằng tài khoản Google @${cfg.hd}.`);
    const sub = String(p.sub);
    if (!/^[0-9]{1,32}$/.test(sub)) throw new LoginRejected("Google trả về ID tài khoản không hợp lệ.");
    const name = (typeof p.name === "string" && p.name.trim() ? p.name : email.split("@")[0]).replace(/\s+/g, " ").trim().slice(0, 100);
    return { googleSub: sub, email, name };
  }
}

/** Đăng nhập bị từ chối vì lý do người dùng hiểu được (message hiện thẳng). */
class LoginRejected extends Error {}

/** Trang lỗi nhỏ, có link về chợ / đăng nhập lại (callback là điều hướng cả trang nên không trả JSON). */
function fail(res: Response, status: number, msg: string) {
  const esc = msg.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  res.status(status).type("html").send(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Đăng nhập</title>
<style>body{font-family:system-ui,sans-serif;background:#1b1d24;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:28rem;padding:2rem;background:#262933;border-radius:12px;text-align:center}a{color:#7ab8ff}</style></head>
<body><main><p>${esc}</p><p><a href="/">Về chợ</a> · <a href="/auth/google/login">Đăng nhập lại</a></p></main></body></html>`);
}

