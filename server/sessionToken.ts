import { createHash } from "node:crypto";
import { SignJWT, type JWTVerifyGetKey } from "jose";

/**
 * Access token do chính server ký khi đăng nhập Google trực tiếp (server/googleAuth.ts): JWT HS256, sống ngắn.
 * Client gửi nó y như token Supabase / Keycloak (Authorization: Bearer, và khi vào phòng chợ); Auth (kind "google") xác minh.
 */
export const SESSION_ISSUER = "cho3d:google";
export const SESSION_AUDIENCE = "cho3d";
/** Access token sống 15 phút; client tự xin mới qua /auth/refresh (cookie phiên). */
export const ACCESS_TOKEN_TTL_S = 15 * 60;

/** Khóa HMAC rút từ AUTH_SESSION_SECRET, tách riêng theo mục đích (token đăng nhập / cookie luồng OAuth). */
export function sessionKey(secret: string, purpose: "access" | "flow"): Uint8Array {
  return new Uint8Array(createHash("sha256").update(`cho3d:${purpose}:${secret}`).digest());
}

/** Dạng Auth cần (giống JWKS): luôn trả cùng một khóa. */
export function sessionKeyGetter(secret: string): JWTVerifyGetKey {
  const key = sessionKey(secret, "access");
  return async () => key;
}

export interface SessionIdentity {
  /** sub của Google (chuỗi số). */
  googleSub: string;
  email: string;
  name: string;
}

export function signAccessToken(secret: string, who: SessionIdentity, ttlS = ACCESS_TOKEN_TTL_S): Promise<string> {
  return new SignJWT({ email: who.email, name: who.name })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setSubject(who.googleSub)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlS)
    .sign(sessionKey(secret, "access"));
}
