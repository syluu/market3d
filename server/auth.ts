import { createHash } from "node:crypto";
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { NextFunction, Request, Response } from "express";
import { sanitizeLook, type Look } from "../shared/config.ts";
import type { MeView, Role, Staff } from "../shared/catalog.ts";
import type { Sql } from "./db/index.ts";
import { env } from "./env.ts";
import { UserCache, USER_CACHE_TTL_MS, userCacheGeneration } from "./userCache.ts";
import { SESSION_AUDIENCE, SESSION_ISSUER } from "./sessionToken.ts";

export class AuthError extends Error {}
/** Email không thuộc tên miền được phép (ALLOWED_EMAIL_DOMAINS). message hiện thẳng cho người dùng. */
export class EmailDomainError extends AuthError {}
/** Email đã gắn với tài khoản (sub) khác. */
export class AccountConflictError extends Error {}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  /** Quyền vào trang quản trị: admin, cộng tác viên (email trong cài đặt collaborators) hoặc null. */
  staff: Staff;
  disabled: boolean;
  look: Look | null;
  stallId: number | null;
  nameConfirmed: boolean;
  /** Admin / cộng tác viên đang quản lý hộ sạp này (header X-Manage-Stall, server/seller/manage.ts); stallId = sạp đó. */
  managing?: { stallId: number; code: string; sellerId: string | null };
}

export interface AuthDeps {
  sql: Sql;
  jwks: JWTVerifyGetKey;
  /** Supabase: `${SUPABASE_URL}/auth/v1`. Keycloak: KC_ISSUER (https://sso…/realms/<realm>). Google trực tiếp: SESSION_ISSUER. */
  issuer: string;
  /**
   * Ai cấp token. "supabase" (mặc định): đăng nhập Google qua Supabase Auth.
   * "keycloak": SSO công ty; cần `keycloak` (audience + client). User nhận theo email (xem ensureUser).
   * "google": đăng nhập Google trực tiếp, token do chính server ký (server/googleAuth.ts, jwks = sessionKeyGetter).
   *   User nhận theo ID Google rồi tới email (giữ tài khoản cũ từ bản Supabase).
   */
  kind?: "supabase" | "keycloak" | "google";
  keycloak?: { audience: string; clientId: string };
  adminEmails: Set<string>;
  /** ALLOWED_EMAIL_DOMAINS: chỉ email thuộc các tên miền này đăng nhập được. Rỗng / không truyền = ai cũng được. */
  allowedDomains?: ReadonlySet<string>;
  /** Gọi sau khi một sạp vừa được nối với người bán (để nạp lại catalog). */
  onLinked?: () => void;
  /** Giữ user đã nạp trong RAM bao lâu (ms, mặc định USER_CACHE_TTL_MS); 0 = không dùng bộ đệm. */
  userCacheTtlMs?: number;
}

export function remoteJwks(supabaseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
}

/** JWKS của Keycloak (jose tự cache và tự tải lại khi Keycloak xoay khóa). */
export function keycloakJwks(issuer: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * users.id (uuid) cho người dùng Keycloak: sub đã là UUID (user thường của Keycloak) thì dùng luôn;
 * không (vd. user LDAP không import, sub dạng "f:…") thì băm ra một UUID cố định.
 */
export function keycloakUserId(sub: string): string {
  if (UUID_RE.test(sub)) return sub.toLowerCase();
  return hashedUserId(`keycloak:${sub}`);
}

/** users.id cho người mới đăng nhập Google trực tiếp (sub Google là chuỗi số): UUID băm cố định. */
export function googleUserId(sub: string): string {
  return hashedUserId(`google:${sub}`);
}

function hashedUserId(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Tên hiển thị từ claim: chuỗi đầu tiên khác rỗng, gộp khoảng trắng, tối đa 40 ký tự; không có thì phần trước @. */
function displayName(candidates: unknown[], email: string): string {
  const raw = candidates.find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return (raw ?? email.split("@")[0]).replace(/\s+/g, " ").trim().slice(0, 40);
}

interface Claims {
  sub: string; email: string; name: string;
  /** ID tài khoản Google (user_metadata.provider_id): để tag trong Google Chat. null nếu token không có. */
  googleId?: string | null;
}

/** ID Google trong user_metadata của Supabase (provider_id, hoặc sub của Google): chuỗi số. */
export function googleIdOf(meta: Record<string, unknown>): string | null {
  const v = [meta.provider_id, meta.sub].find((x) => typeof x === "string" && /^[0-9]{1,32}$/.test(x));
  return (v as string | undefined) ?? null;
}

/** Tên miền của email (phần sau @ cuối cùng), chữ thường. */
export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase();
}

/** Email thuộc danh sách tên miền? Danh sách rỗng = không giới hạn (true). So khớp đúng tên miền, không tính tên miền con. */
export function emailDomainAllowed(email: string, domains: ReadonlySet<string>): boolean {
  if (domains.size === 0) return true;
  return email.includes("@") && domains.has(emailDomain(email));
}

/** "Chợ chỉ dành cho email @a.com" (nhiều tên miền: "@a.com, @b.vn"). */
export function domainMessage(domains: ReadonlySet<string>, what = "Chợ chỉ dành cho"): string {
  return `${what} email ${[...domains].map((d) => "@" + d).join(", ")}`;
}

/**
 * Được trả giá đấu giá / ủng hộ không (BID_EMAIL_DOMAINS; trống = ai đăng nhập cũng được).
 * Dùng ở route đấu giá / ủng hộ: `if (!canBid(user.email)) → 403 bidDeniedMessage()`.
 */
export function canBid(email: string, domains: ReadonlySet<string> = env.bidEmailDomains): boolean {
  return emailDomainAllowed(email, domains);
}

/** Lời từ chối cho người không được trả giá / ủng hộ, vd. "Đấu giá và ủng hộ chỉ dành cho email @smartosc.com". */
export function bidDeniedMessage(domains: ReadonlySet<string> = env.bidEmailDomains): string {
  return domainMessage(domains, "Đấu giá và ủng hộ chỉ dành cho");
}

export class Auth {
  /** User đã nạp gần đây (xem userCache.ts): yêu cầu kế tiếp của cùng người không phải chạy lại ensureUser. */
  readonly cache: UserCache<AuthUser> | null;
  constructor(private d: AuthDeps) {
    const ttl = d.userCacheTtlMs ?? USER_CACHE_TTL_MS;
    this.cache = ttl > 0 ? new UserCache<AuthUser>(ttl) : null;
  }

  async verify(token: string): Promise<Claims> {
    const kc = this.d.kind === "keycloak" ? this.d.keycloak : undefined;
    if (this.d.kind === "keycloak" && !kc) throw new Error("Auth keycloak thiếu cấu hình audience / client");
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.d.jwks, kc
        ? { issuer: this.d.issuer, audience: kc.audience, algorithms: ["RS256", "ES256", "PS256"], requiredClaims: ["exp", "sub"], clockTolerance: "5s" }
        : this.d.kind === "google"
          ? { issuer: SESSION_ISSUER, audience: SESSION_AUDIENCE, algorithms: ["HS256"], requiredClaims: ["exp", "sub"], clockTolerance: "5s" }
          : { issuer: this.d.issuer, audience: "authenticated", algorithms: ["ES256", "RS256"], requiredClaims: ["exp", "sub"] }));
    } catch (e) {
      // Chỉ lỗi xác minh token mới là 401; JWKS timeout/lỗi mạng phải lan ra (→ 503), không được giống đăng xuất.
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout)) {
        throw new AuthError(`Token không hợp lệ: ${e.message}`);
      }
      throw e;
    }
    const { sub, email } = payload;
    if (typeof sub !== "string" || typeof email !== "string" || !email.includes("@")) {
      throw new AuthError("Token thiếu sub/email");
    }
    const lower = email.toLowerCase();
    let claims: Claims;
    if (kc) {
      // Token phải do chính client của chợ xin (azp), không chỉ "có audience của chợ".
      if (payload.azp !== kc.clientId) throw new AuthError("Token không cấp cho chợ");
      claims = {
        sub: keycloakUserId(sub), email: lower, googleId: null,
        name: displayName([payload.name, [payload.given_name, payload.family_name].filter((v) => typeof v === "string").join(" "), payload.preferred_username], lower),
      };
    } else if (this.d.kind === "google") {
      // Server tự ký sau khi đã xác minh id_token của Google: sub = ID Google (chuỗi số).
      if (!/^[0-9]{1,32}$/.test(sub)) throw new AuthError("Token thiếu ID Google");
      claims = { sub: googleUserId(sub), email: lower, name: displayName([payload.name], lower), googleId: sub };
    } else {
      const app = (payload.app_metadata ?? {}) as Record<string, unknown>;
      if (app.provider !== "google" && !(Array.isArray(app.providers) && app.providers.includes("google"))) {
        throw new AuthError("Chỉ hỗ trợ đăng nhập Google");
      }
      const meta = (payload.user_metadata ?? {}) as Record<string, unknown>;
      claims = { sub, email: lower, name: displayName([meta.full_name, meta.name], lower), googleId: googleIdOf(meta) };
    }
    const allowed = this.d.allowedDomains;
    if (allowed && !emailDomainAllowed(lower, allowed)) throw new EmailDomainError(domainMessage(allowed));
    return claims;
  }

  /**
   * Xác minh token (luôn làm, kể cả tên miền email) rồi lấy user: còn trong bộ đệm thì dùng luôn, không thì ensureUser.
   * Bộ đệm được xóa ở mọi chỗ đổi vai trò / khóa / sạp / cộng tác viên (invalidateUser, invalidateAllUsers).
   */
  async userFromToken(token: string): Promise<AuthUser> {
    const c = await this.verify(token);
    const googleId = c.googleId ?? null;
    const hit = this.cache?.get(this.idByEmail.get(c.email) ?? c.sub, c.email, googleId);
    if (hit) return { ...hit };
    const gen = userCacheGeneration();
    const user = await this.ensureUser(c);
    if (user.id !== c.sub) {
      if (this.idByEmail.size >= 10_000) this.idByEmail.clear();
      this.idByEmail.set(c.email, user.id);
    }
    this.cache?.set(user.id, c.email, googleId, user, gen);
    return { ...user };
  }

  /** Keycloak / Google trực tiếp: email → users.id của tài khoản có từ trước (id khác sub, vd. chuyển từ Supabase sang) để tra bộ đệm. */
  private idByEmail = new Map<string, string>();

  /**
   * Tạo user lần đầu; nâng admin theo ADMIN_EMAILS; nối sạp đã gán trước theo email.
   * Keycloak: email là danh tính (SSO công ty quản lý) → email đã có tài khoản thì dùng tài khoản đó dù id khác sub
   * (dữ liệu chuyển từ bản Supabase sang giữ nguyên sạp, đơn, quyền).
   */
  async ensureUser(c: Claims): Promise<AuthUser> {
    const isAdmin = this.d.adminEmails.has(c.email);
    let result: { user: AuthUser; linked: number[] };
    try {
      result = await this.d.sql.begin(async (tx) => {
        let id = c.sub;
        if (this.d.kind === "keycloak") {
          const [ex] = await tx<{ id: string }[]>`select id from users where lower(email) = ${c.email} limit 1`;
          if (ex) id = ex.id;
        } else if (this.d.kind === "google") {
          // Tài khoản có từ trước (vd. bản Supabase cũ lưu google_id): khớp ID Google trước, rồi tới email.
          const [ex] = await tx<{ id: string }[]>`
            select id from users where google_id = ${c.googleId ?? null} or lower(email) = ${c.email}
            order by (google_id is not distinct from ${c.googleId ?? null}) desc, created_at limit 1`;
          if (ex) id = ex.id;
        }
        const [u] = await tx<{ id: string; email: string; display_name: string; role: Role; disabled: boolean; look: unknown; name_confirmed: boolean }[]>`
          insert into users (id, email, display_name, role, google_id)
          values (${id}, ${c.email}, ${c.name}, ${isAdmin ? "admin" : "user"}, ${c.googleId ?? null})
          on conflict (id) do update set email = excluded.email, google_id = coalesce(excluded.google_id, users.google_id)
          returning id, email, display_name, role, disabled, look, name_confirmed`;
        let role = u.role;
        if (isAdmin && role !== "admin") role = "admin";

        const linked = await tx<{ id: number }[]>`
          update stalls set seller_id = ${u.id}, version = version + 1
          where id = (
            select id from stalls
            where lower(seller_email) = ${c.email} and seller_id is null and deleted_at is null
              and not exists (select 1 from stalls s2 where s2.seller_id = ${u.id} and s2.deleted_at is null)
            order by id limit 1 for update skip locked)
          returning id`;
        const [own] = await tx<{ id: number }[]>`
          select id from stalls where seller_id = ${u.id} and deleted_at is null limit 1`;
        if (own && role === "user") role = "seller";
        if (role !== u.role) await tx`update users set role = ${role} where id = ${u.id}`;

        // Cộng tác viên: email có trong danh sách admin đặt (market_settings, khóa collaborators).
        let staff: Staff = role === "admin" ? "admin" : null;
        if (!staff) {
          const [c2] = await tx<{ hit: boolean }[]>`
            select coalesce(value ? ${c.email}, false) as hit from market_settings where key = 'collaborators' and jsonb_typeof(value) = 'array'`;
          if (c2?.hit) staff = "collab";
        }

        if (linked.length) console.log(`[auth] ${c.email} được nối với sạp ${linked.join(",")}`);
        const user: AuthUser = {
          id: u.id, email: u.email, displayName: u.display_name, role, staff, disabled: u.disabled,
          look: sanitizeLook(u.look), stallId: own?.id ?? null, nameConfirmed: u.name_confirmed,
        };
        return { user, linked: linked.map((s) => s.id) };
      });
    } catch (e) {
      const err = e as { code?: string; constraint_name?: string };
      if (err.code === "23505" && err.constraint_name === "users_email_key") {
        throw new AccountConflictError("Email đã gắn với tài khoản khác");
      }
      throw e;
    }
    if (result.linked.length) this.d.onLinked?.();
    return result.user;
  }

  /** Express middleware: bắt buộc đăng nhập. Gắn req.user. */
  required = async (req: Request, res: Response, next: NextFunction) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.get("authorization") ?? "");
    if (!m) { res.status(401).json({ error: "Chưa đăng nhập" }); return; }
    try {
      const user = await this.userFromToken(m[1]);
      if (user.disabled) { res.status(403).json({ error: "Tài khoản đã bị khóa" }); return; }
      (req as AuthedRequest).user = user;
      next();
    } catch (e) {
      if (e instanceof AccountConflictError) {
        res.status(409).json({ error: "Email này đã gắn với một tài khoản khác. Liên hệ admin." }); return;
      }
      if (e instanceof EmailDomainError) { res.status(403).json({ error: e.message }); return; }
      if (e instanceof AuthError) { res.status(401).json({ error: "Phiên đăng nhập không hợp lệ" }); return; }
      console.error("[auth] Không kiểm tra được đăng nhập:", e);
      res.status(503).json({ error: "Không kiểm tra được đăng nhập, thử lại sau" });
    }
  };
}

export type AuthedRequest = Request & { user: AuthUser };

export function toMeView(u: AuthUser): MeView {
  return { id: u.id, email: u.email, displayName: u.displayName, role: u.role, staff: u.staff, stallId: u.stallId, look: u.look, nameConfirmed: u.nameConfirmed };
}

/** Sau `auth.required`: chỉ cho qua khi vai trò thuộc danh sách. */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const u = (req as Partial<AuthedRequest>).user;
    if (!u || !roles.includes(u.role)) { res.status(403).json({ error: "Không có quyền" }); return; }
    next();
  };
}

/** Sau `auth.required`: admin hoặc cộng tác viên (vào trang quản trị). */
export function requireStaff(req: Request, res: Response, next: NextFunction) {
  const u = (req as Partial<AuthedRequest>).user;
  if (!u || !u.staff) { res.status(403).json({ error: "Không có quyền" }); return; }
  next();
}

/** Sau `auth.required`: chỉ cho qua người bán (hoặc admin) đang có sạp. */
export function requireStall(req: Request, res: Response, next: NextFunction) {
  const u = (req as Partial<AuthedRequest>).user;
  if (u?.managing) { next(); return; }
  if (!u || u.stallId === null || (u.role !== "seller" && u.role !== "admin")) {
    res.status(403).json({ error: "Bạn chưa có sạp" });
    return;
  }
  next();
}
