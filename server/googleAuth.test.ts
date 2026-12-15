import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { Auth, AuthError, EmailDomainError, googleUserId } from "./auth.ts";
import type { GoogleConfig } from "./env.ts";
import { CSRF_HEADER, FLOW_COOKIE, GOOGLE_AUTH_URL, GOOGLE_TOKEN_URL, googleAuthRoutes, parseCookies, safeReturnPath, SESSION_COOKIE } from "./googleAuth.ts";
import { SESSION_ISSUER, sessionKeyGetter, signAccessToken } from "./sessionToken.ts";
import { createTestDb, type TestDb } from "./test/db.ts";

/** Đăng nhập Google trực tiếp: luồng OAuth với Google giả (token endpoint + khóa id_token), phiên ở DB thật. */
const CLIENT_ID = "123-abc.apps.googleusercontent.com";
const SECRET = "s".repeat(40);
const CFG: GoogleConfig = {
  clientId: CLIENT_ID, clientSecret: "gsec", sessionSecret: SECRET, hd: "",
  redirectUri: "https://cho.test/auth/google/callback",
};

let db: TestDb;
let base = "";
let server: Server;
let googleKey: CryptoKey;
let auth: Auth;
/** id_token mà Google giả sẽ trả ở lần đổi code tới (theo nonce của luồng). */
let nextIdToken: (nonce: string) => Promise<string>;
let tokenRequests: URLSearchParams[] = [];
let tokenStatus = 200;
let tokenError: string | null = null;

const idToken = (claims: Record<string, unknown>, opts: { aud?: string; iss?: string } = {}) => async (nonce: string) =>
  new SignJWT({ email_verified: true, name: "Nguyễn Văn An", nonce, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "g1" })
    .setIssuer(opts.iss ?? "https://accounts.google.com")
    .setAudience(opts.aud ?? CLIENT_ID)
    .setIssuedAt().setExpirationTime("5m")
    .sign(googleKey);

/** Google giả: lấy nonce từ cookie luồng không được (đã ký, không giải) → test truyền nonce qua URL đăng nhập đã bắt được. */
let lastNonce = "";
const fakeFetch: typeof fetch = async (input, init) => {
  expect(String(input)).toBe(GOOGLE_TOKEN_URL);
  const body = new URLSearchParams(String(init?.body));
  tokenRequests.push(body);
  if (tokenError) return new Response(JSON.stringify({ error: tokenError }), { status: 400 });
  return new Response(JSON.stringify({ id_token: await nextIdToken(lastNonce), access_token: "x" }), { status: tokenStatus });
};

beforeAll(async () => {
  db = await createTestDb();
  const kp = await generateKeyPair("RS256");
  googleKey = kp.privateKey;
  const googleJwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "g1", alg: "RS256" }] });
  auth = new Auth({
    sql: db.sql, kind: "google", jwks: sessionKeyGetter(SECRET), issuer: SESSION_ISSUER,
    adminEmails: new Set(["boss@acme.vn"]), allowedDomains: new Set(["acme.vn"]), userCacheTtlMs: 0,
  });
  const app = express();
  googleAuthRoutes(app, { sql: db.sql, cfg: CFG, fetchFn: fakeFetch, googleJwks });
  app.get("/api/me", auth.required, (req, res) => { res.json((req as unknown as { user: unknown }).user); });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });
beforeEach(() => { tokenRequests = []; tokenStatus = 200; tokenError = null; });

const setCookies = (r: Response) => r.headers.getSetCookie();
const cookieValue = (r: Response, name: string) => {
  const line = setCookies(r).find((c) => c.startsWith(name + "="));
  return line === undefined ? undefined : decodeURIComponent(line.slice(name.length + 1).split(";")[0]);
};

/** Bấm "Đăng nhập Google": trả cookie luồng và các tham số đã gửi sang Google. */
async function startLogin(ret = "/seller/?tab=pay") {
  const r = await fetch(`${base}/auth/google/login?return=${encodeURIComponent(ret)}`, { redirect: "manual" });
  expect(r.status).toBe(302);
  const loc = new URL(r.headers.get("location")!);
  const flow = cookieValue(r, FLOW_COOKIE)!;
  lastNonce = loc.searchParams.get("nonce")!;
  return { loc, flow, state: loc.searchParams.get("state")! };
}

/** Google chuyển về callback (cùng cookie luồng). */
async function callback(flow: string | null, query: Record<string, string>) {
  return fetch(`${base}/auth/google/callback?${new URLSearchParams(query)}`, {
    redirect: "manual", headers: flow ? { cookie: `${FLOW_COOKIE}=${encodeURIComponent(flow)}` } : {},
  });
}

/** Đăng nhập trọn vẹn, trả cookie phiên. */
async function login(claims: Record<string, unknown>, ret?: string) {
  nextIdToken = idToken(claims);
  const { flow, state } = await startLogin(ret);
  const r = await callback(flow, { code: "c0de", state });
  expect(r.status, await r.clone().text()).toBe(303);
  return { session: cookieValue(r, SESSION_COOKIE)!, res: r };
}

const refresh = (session: string | null, csrf = true) => fetch(`${base}/auth/refresh`, {
  method: "POST",
  headers: { ...(csrf ? { [CSRF_HEADER]: "1" } : {}), ...(session ? { cookie: `${SESSION_COOKIE}=${session}` } : {}) },
});
const me = (token: string) => fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } });

describe("safeReturnPath / parseCookies", () => {
  it("chỉ nhận đường dẫn nội bộ", () => {
    expect(safeReturnPath("/seller/?a=1")).toBe("/seller/?a=1");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil", "", undefined, ["/a"], "/a\nb", "/" + "a".repeat(600)]) {
      expect(safeReturnPath(bad), String(bad)).toBe("/");
    }
  });
  it("tách cookie, giải mã, giữ giá trị đầu tiên", () => {
    expect(parseCookies("a=1; b=x%20y; a=2; c")).toEqual({ a: "1", b: "x y" });
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe("GET /auth/google/login", () => {
  it("chuyển sang Google với PKCE S256, state, nonce, đúng redirect URI; cookie luồng httpOnly, Secure, chỉ cho /auth/google", async () => {
    const r = await fetch(`${base}/auth/google/login?return=/admin/`, { redirect: "manual" });
    const loc = new URL(r.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(GOOGLE_AUTH_URL);
    const q = Object.fromEntries(loc.searchParams);
    expect(q).toMatchObject({
      client_id: CLIENT_ID, redirect_uri: CFG.redirectUri, response_type: "code", scope: "openid email profile",
      code_challenge_method: "S256", prompt: "select_account",
    });
    expect(q.state).toMatch(/^[\w-]{32}$/);
    expect(q.nonce).toMatch(/^[\w-]{32}$/);
    expect(q.code_challenge).toMatch(/^[\w-]{43}$/);
    expect(q.hd).toBeUndefined();
    const c = setCookies(r).find((x) => x.startsWith(FLOW_COOKIE))!;
    expect(c).toMatch(/Path=\/auth\/google/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/Secure/);
    expect(c).toMatch(/SameSite=Lax/);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});

describe("luồng đăng nhập", () => {
  it("callback: đổi code (kèm PKCE verifier + client secret), tạo phiên, về đúng trang cũ; refresh → access token → /api/me", async () => {
    const { session, res } = await login({ sub: "1001", email: "An@Acme.vn" }, "/seller/?tab=pay");
    expect(res.headers.get("location")).toBe("/seller/?tab=pay");
    const sc = setCookies(res).find((x) => x.startsWith(SESSION_COOKIE))!;
    expect(sc).toMatch(/Path=\/auth;/);
    expect(sc).toMatch(/HttpOnly/);
    // cookie luồng bị xóa ngay
    expect(setCookies(res).find((x) => x.startsWith(FLOW_COOKIE))).toMatch(/Max-Age=0/);

    const req = tokenRequests[0];
    expect(Object.fromEntries(req)).toMatchObject({
      code: "c0de", grant_type: "authorization_code", client_id: CLIENT_ID, client_secret: "gsec", redirect_uri: CFG.redirectUri,
    });
    expect(req.get("code_verifier")).toMatch(/^[\w-]{64}$/);

    // DB chỉ giữ băm, không giữ token
    const [row] = await db.sql`select token_hash, google_sub, email from auth_sessions where google_sub = '1001'`;
    expect(row.token_hash).not.toBe(session);
    expect(row.email).toBe("an@acme.vn");

    const r = await refresh(session);
    expect(r.status).toBe(200);
    const { token, expiresIn } = await r.json() as { token: string; expiresIn: number };
    expect(expiresIn).toBe(900);
    const u = await (await me(token)).json();
    expect(u).toMatchObject({ id: googleUserId("1001"), email: "an@acme.vn", displayName: "Nguyễn Văn An", role: "user" });
  });

  it("tài khoản cũ từ bản Supabase (cùng google_id, email khác) → dùng lại tài khoản đó", async () => {
    const old = "aaaaaaaa-0000-4000-8000-000000000001";
    await db.sql`insert into users (id, email, display_name, google_id) values (${old}, 'old.name@acme.vn', 'Cũ', '2002')`;
    const { session } = await login({ sub: "2002", email: "new.name@acme.vn" });
    const { token } = await (await refresh(session)).json() as { token: string };
    const u = await (await me(token)).json() as { id: string; email: string };
    expect(u.id).toBe(old);
    expect(u.email).toBe("new.name@acme.vn");
  });

  it("tài khoản cũ chưa có google_id → khớp theo email, rồi ghi google_id", async () => {
    const old = "aaaaaaaa-0000-4000-8000-000000000002";
    await db.sql`insert into users (id, email, display_name) values (${old}, 'binh@acme.vn', 'Bình')`;
    const { session } = await login({ sub: "3003", email: "Binh@acme.vn" });
    const { token } = await (await refresh(session)).json() as { token: string };
    expect(((await (await me(token)).json()) as { id: string }).id).toBe(old);
    const [u] = await db.sql`select google_id from users where id = ${old}`;
    expect(u.google_id).toBe("3003");
  });

  it("ADMIN_EMAILS và ALLOWED_EMAIL_DOMAINS vẫn áp dụng như các cách đăng nhập khác", async () => {
    const a = await login({ sub: "4004", email: "boss@acme.vn" });
    const { token } = await (await refresh(a.session)).json() as { token: string };
    expect(((await (await me(token)).json()) as { role: string }).role).toBe("admin");

    const b = await login({ sub: "5005", email: "x@gmail.com" });
    const t2 = ((await (await refresh(b.session)).json()) as { token: string }).token;
    const r = await me(t2);
    expect(r.status).toBe(403);
    await expect(auth.verify(t2)).rejects.toBeInstanceOf(EmailDomainError);
  });

  it("người dùng bấm Hủy ở Google → về trang cũ, không tạo phiên", async () => {
    const { flow, state } = await startLogin("/auction/");
    const r = await callback(flow, { error: "access_denied", state });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/auction/");
    expect(cookieValue(r, SESSION_COOKIE)).toBeUndefined();
    expect(tokenRequests).toHaveLength(0);
  });
});

describe("callback từ chối", () => {
  it("không có / sai cookie luồng, sai state → 400, không gọi Google", async () => {
    nextIdToken = idToken({ sub: "6006", email: "c@acme.vn" });
    const { flow, state } = await startLogin();
    expect((await callback(null, { code: "c", state })).status).toBe(400);
    expect((await callback(flow + "x", { code: "c", state })).status).toBe(400);
    expect((await callback(flow, { code: "c", state: state + "x" })).status).toBe(400);
    expect(tokenRequests).toHaveLength(0);
  });

  const rejects = async (claims: Record<string, unknown>, opts: { aud?: string; iss?: string; nonce?: string } = {}) => {
    const mk = idToken(claims, opts);
    nextIdToken = (n) => mk(opts.nonce ?? n);
    const { flow, state } = await startLogin();
    const r = await callback(flow, { code: "c", state });
    expect(cookieValue(r, SESSION_COOKIE)).toBeUndefined();
    return r;
  };

  it("id_token sai aud / iss / nonce, email chưa xác minh → 403", async () => {
    expect((await rejects({ sub: "7001", email: "d@acme.vn" }, { aud: "khac.apps.googleusercontent.com" })).status).toBe(403);
    expect((await rejects({ sub: "7002", email: "d@acme.vn" }, { iss: "https://evil.example" })).status).toBe(403);
    expect((await rejects({ sub: "7003", email: "d@acme.vn" }, { nonce: "khac" })).status).toBe(403);
    expect((await rejects({ sub: "7004", email: "d@acme.vn", email_verified: false })).status).toBe(403);
  });

  it("code đã dùng (invalid_grant) → 403 mời đăng nhập lại; Google lỗi khác → 502", async () => {
    tokenError = "invalid_grant";
    expect((await rejects({ sub: "8001", email: "e@acme.vn" })).status).toBe(403);
    tokenError = "server_error";
    expect((await rejects({ sub: "8002", email: "e@acme.vn" })).status).toBe(502);
  });
});

describe("GOOGLE_HD", () => {
  it("bắt buộc claim hd khớp: tài khoản Gmail thường (không có hd) hoặc Workspace khác bị từ chối", async () => {
    const kp = await generateKeyPair("RS256");
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "h", alg: "RS256" }] });
    const app = express();
    let claims: Record<string, unknown> = {};
    let nonce = "";
    googleAuthRoutes(app, {
      sql: db.sql, cfg: { ...CFG, hd: "acme.vn" }, googleJwks: jwks,
      fetchFn: async () => new Response(JSON.stringify({
        id_token: await new SignJWT({ email_verified: true, nonce, ...claims }).setProtectedHeader({ alg: "RS256", kid: "h" })
          .setIssuer("accounts.google.com").setAudience(CLIENT_ID).setExpirationTime("5m").sign(kp.privateKey),
      })),
    });
    const s = app.listen(0);
    const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    try {
      const attempt = async (c: Record<string, unknown>) => {
        claims = c;
        const r0 = await fetch(`${b}/auth/google/login`, { redirect: "manual" });
        const loc = new URL(r0.headers.get("location")!);
        expect(loc.searchParams.get("hd")).toBe("acme.vn");
        nonce = loc.searchParams.get("nonce")!;
        const flow = cookieValue(r0, FLOW_COOKIE)!;
        return (await fetch(`${b}/auth/google/callback?code=c&state=${loc.searchParams.get("state")}`, {
          redirect: "manual", headers: { cookie: `${FLOW_COOKIE}=${encodeURIComponent(flow)}` },
        })).status;
      };
      expect(await attempt({ sub: "9001", email: "f@acme.vn" })).toBe(403);
      expect(await attempt({ sub: "9002", email: "f@acme.vn", hd: "other.vn" })).toBe(403);
      expect(await attempt({ sub: "9003", email: "f@acme.vn", hd: "acme.vn" })).toBe(303);
    } finally { s.close(); }
  });
});

describe("POST /auth/refresh, /auth/logout", () => {
  it("thiếu header chống CSRF → 403; không có / sai cookie → 401 và xóa cookie", async () => {
    const { session } = await login({ sub: "10001", email: "g@acme.vn" });
    expect((await refresh(session, false)).status).toBe(403);
    expect((await refresh(null)).status).toBe(401);
    const r = await refresh("khong-ton-tai");
    expect(r.status).toBe(401);
    expect(setCookies(r).find((x) => x.startsWith(SESSION_COOKIE))).toMatch(/Max-Age=0/);
  });

  it("refresh gia hạn phiên (trượt) nhưng không quá 90 ngày từ lúc đăng nhập", async () => {
    const { session } = await login({ sub: "10002", email: "h@acme.vn" });
    await db.sql`update auth_sessions set created_at = now() - interval '89 days' where google_sub = '10002'`;
    expect((await refresh(session)).status).toBe(200);
    const [s] = await db.sql<{ left: number }[]>`select extract(epoch from expires_at - now())::int as left from auth_sessions where google_sub = '10002'`;
    expect(s.left).toBeLessThanOrEqual(86400 + 5);
    await db.sql`update auth_sessions set expires_at = now() - interval '1 second' where google_sub = '10002'`;
    expect((await refresh(session)).status).toBe(401);
  });

  it("đăng xuất: hủy phiên ở server → refresh sau đó 401", async () => {
    const { session } = await login({ sub: "10003", email: "i@acme.vn" });
    expect((await refresh(session)).status).toBe(200);
    expect((await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie: `${SESSION_COOKIE}=${session}` } })).status).toBe(403);
    const r = await fetch(`${base}/auth/logout`, { method: "POST", headers: { [CSRF_HEADER]: "1", cookie: `${SESSION_COOKIE}=${session}` } });
    expect(r.status).toBe(204);
    expect((await refresh(session)).status).toBe(401);
  });
});

describe("Auth kind google (access token)", () => {
  it("token ký bằng khóa khác / hết hạn / sub không phải ID Google → AuthError", async () => {
    const who = { googleSub: "11001", email: "k@acme.vn", name: "K" };
    await expect(auth.verify(await signAccessToken("z".repeat(40), who))).rejects.toBeInstanceOf(AuthError);
    await expect(auth.verify(await signAccessToken(SECRET, who, -60))).rejects.toBeInstanceOf(AuthError);
    await expect(auth.verify(await signAccessToken(SECRET, { ...who, googleSub: "abc" }))).rejects.toBeInstanceOf(AuthError);
    expect((await auth.verify(await signAccessToken(SECRET, who))).sub).toBe(googleUserId("11001"));
  });
});
