import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { Auth, AuthError, EmailDomainError, keycloakUserId } from "./auth.ts";
import { createTestDb, type TestDb } from "./test/db.ts";
import { clearUserCache, invalidateUser } from "./userCache.ts";

/** Đăng nhập SSO công ty (Keycloak): token RS256, kiểm iss + aud + azp, user nhận theo email. */
const ISSUER = "https://sso.test/realms/acme";
const AUD = "market-api", CLIENT = "market-web";
let db: TestDb;
let auth: Auth;
let privateKey: CryptoKey;

async function token(claims: Record<string, unknown>, opts: { iss?: string; aud?: string | string[]; exp?: string } = {}) {
  return new SignJWT({ azp: CLIENT, preferred_username: "x", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "kc1" })
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? [AUD, "account"])
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(privateKey);
}
const uid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  db = await createTestDb();
  const kp = await generateKeyPair("RS256");
  privateKey = kp.privateKey;
  const jwk: JWK = { ...(await exportJWK(kp.publicKey)), kid: "kc1", alg: "RS256" };
  auth = new Auth({
    sql: db.sql, kind: "keycloak", jwks: createLocalJWKSet({ keys: [jwk] }), issuer: ISSUER,
    keycloak: { audience: AUD, clientId: CLIENT }, adminEmails: new Set(["boss@acme.vn"]),
  });
});
afterAll(async () => { await db.drop(); });

describe("keycloakUserId", () => {
  it("sub là UUID → dùng luôn (chữ thường); không phải UUID → UUID băm, cố định, đúng dạng", () => {
    expect(keycloakUserId("ABCDEF01-2345-4678-9ABC-DEF012345678")).toBe("abcdef01-2345-4678-9abc-def012345678");
    const a = keycloakUserId("f:ldap-1:nguyen.an");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(keycloakUserId("f:ldap-1:nguyen.an")).toBe(a);
    expect(keycloakUserId("f:ldap-1:tran.binh")).not.toBe(a);
  });
});

describe("Auth (Keycloak)", () => {
  it("lần đầu: tạo user với id = sub, tên lấy từ claim name, email chữ thường", async () => {
    const u = await auth.userFromToken(await token({ sub: uid(1), email: "An.Nguyen@Acme.vn", name: "Nguyễn  Văn An" }));
    expect(u).toMatchObject({ id: uid(1), email: "an.nguyen@acme.vn", displayName: "Nguyễn Văn An", role: "user", staff: null });
  });

  it("không có name → given_name + family_name → preferred_username → phần trước @", async () => {
    expect((await auth.userFromToken(await token({ sub: uid(2), email: "b@acme.vn", given_name: "Bình", family_name: "Trần" }))).displayName).toBe("Bình Trần");
    expect((await auth.userFromToken(await token({ sub: uid(3), email: "c@acme.vn", preferred_username: "cuong.le" }))).displayName).toBe("cuong.le");
    expect((await auth.userFromToken(await token({ sub: uid(4), email: "dung@acme.vn", preferred_username: undefined }))).displayName).toBe("dung");
  });

  it("sub không phải UUID (user LDAP không import) → vẫn vào được, id ổn định giữa các lần", async () => {
    const t = await token({ sub: "f:ldap:em", email: "em@acme.vn" });
    const a = await auth.userFromToken(t);
    expect(a.id).toBe(keycloakUserId("f:ldap:em"));
    clearUserCache();
    expect((await auth.userFromToken(await token({ sub: "f:ldap:em", email: "em@acme.vn" }))).id).toBe(a.id);
  });

  it("ADMIN_EMAILS và nối sạp theo email vẫn như bản Google", async () => {
    expect((await auth.userFromToken(await token({ sub: uid(5), email: "boss@acme.vn" }))).role).toBe("admin");
    const [s] = await db.sql<{ id: number }[]>`insert into stalls (slot, name, seller_email) values (0, 'S', 'ban@acme.vn') returning id`;
    expect(await auth.userFromToken(await token({ sub: uid(6), email: "ban@acme.vn" }))).toMatchObject({ role: "seller", stallId: s.id });
  });

  it("email đã có tài khoản với id khác (chuyển từ bản Supabase) → dùng tài khoản cũ, giữ sạp; bộ đệm vẫn trúng", async () => {
    const old = "20000000-0000-4000-8000-000000000001";
    await db.sql`insert into users (id, email, display_name, role, name_confirmed) values (${old}, 'cu@acme.vn', 'Tên Cũ', 'seller', true)`;
    const [s] = await db.sql<{ id: number }[]>`insert into stalls (slot, name, seller_email, seller_id) values (1, 'Cũ', 'cu@acme.vn', ${old}) returning id`;
    clearUserCache();
    const spy = vi.spyOn(db.sql, "begin");
    try {
      const u = await auth.userFromToken(await token({ sub: uid(7), email: "Cu@acme.vn", name: "Tên SSO" }));
      expect(u).toMatchObject({ id: old, displayName: "Tên Cũ", role: "seller", stallId: s.id, nameConfirmed: true });
      await auth.userFromToken(await token({ sub: uid(7), email: "cu@acme.vn" }));
      expect(spy).toHaveBeenCalledTimes(1); // lần hai lấy từ bộ đệm
      invalidateUser(old); // admin sửa user cũ → xóa đúng mục trong bộ đệm
      await auth.userFromToken(await token({ sub: uid(7), email: "cu@acme.vn" }));
      expect(spy).toHaveBeenCalledTimes(2);
    } finally { spy.mockRestore(); }
    const [n] = await db.sql<{ n: number }[]>`select count(*)::int as n from users where lower(email) = 'cu@acme.vn'`;
    expect(n.n).toBe(1);
  });

  it("từ chối: thiếu audience của chợ, client khác (azp), sai issuer, hết hạn, thiếu email, token Supabase", async () => {
    const bad = [
      await token({ sub: uid(9), email: "x@acme.vn" }, { aud: "account" }),
      await token({ sub: uid(9), email: "x@acme.vn", azp: "other-app" }),
      await token({ sub: uid(9), email: "x@acme.vn" }, { iss: "https://sso.test/realms/other" }),
      await token({ sub: uid(9), email: "x@acme.vn" }, { exp: "-1m" }),
      await token({ sub: uid(9) }),
      await token({ sub: uid(9), email: "x@acme.vn" }, { aud: "authenticated", iss: "https://test.supabase.co/auth/v1" }),
    ];
    for (const [i, t] of bad.entries()) await expect(auth.userFromToken(t), `#${i}`).rejects.toBeInstanceOf(AuthError);
    const [n] = await db.sql<{ n: number }[]>`select count(*)::int as n from users where id = ${uid(9)}`;
    expect(n.n).toBe(0);
  });

  it("ALLOWED_EMAIL_DOMAINS vẫn áp dụng", async () => {
    const strict = new Auth({
      sql: db.sql, kind: "keycloak", jwks: (auth as unknown as { d: { jwks: never } }).d.jwks, issuer: ISSUER,
      keycloak: { audience: AUD, clientId: CLIENT }, adminEmails: new Set(), allowedDomains: new Set(["acme.vn"]),
    });
    await expect(strict.userFromToken(await token({ sub: uid(10), email: "ngoai@gmail.com" }))).rejects.toBeInstanceOf(EmailDomainError);
    expect((await strict.userFromToken(await token({ sub: uid(11), email: "trong@acme.vn" }))).email).toBe("trong@acme.vn");
  });
});
