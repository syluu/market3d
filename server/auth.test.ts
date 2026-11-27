import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { Auth, AuthError } from "./auth.ts";
import { createTestDb, type TestDb } from "./test/db.ts";

const ISSUER = "https://test.supabase.co/auth/v1";
let db: TestDb;
let auth: Auth;
let privateKey: CryptoKey;

/** exp: số giây epoch hoặc chuỗi tương đối kiểu "1h". */
async function token(claims: Record<string, unknown>, opts: { exp?: number | string; iss?: string } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "1h")
    .sign(privateKey);
}
const uid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  db = await createTestDb();
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  const jwk: JWK = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "ES256" };
  auth = new Auth({ sql: db.sql, jwks: createLocalJWKSet({ keys: [jwk] }), issuer: ISSUER, adminEmails: new Set(["boss@x.vn"]) });
});
afterAll(async () => { await db.drop(); });

describe("Auth.userFromToken", () => {
  it("lần đầu: tạo user role user, tên lấy từ Google", async () => {
    const u = await auth.userFromToken(await token({ sub: uid(1), email: "An@X.vn", user_metadata: { full_name: "Nguyễn An" } }));
    expect(u).toMatchObject({ id: uid(1), email: "an@x.vn", displayName: "Nguyễn An", role: "user", stallId: null, disabled: false });
  });

  it("email trong ADMIN_EMAILS → admin (kể cả user đã có từ trước)", async () => {
    await db.sql`insert into users (id, email, display_name) values (${uid(2)}, 'boss@x.vn', 'Boss')`;
    const u = await auth.userFromToken(await token({ sub: uid(2), email: "boss@x.vn" }));
    expect(u.role).toBe("admin");
  });

  it("email được gán trước cho sạp → nối sạp và thành seller", async () => {
    const rows = await db.sql`insert into stalls (slot, name, seller_email) values (0, 'S', 'Seller@x.vn') returning id`;
    const u = await auth.userFromToken(await token({ sub: uid(3), email: "seller@x.vn" }));
    expect(u).toMatchObject({ role: "seller", stallId: rows[0].id });
    const [s] = await db.sql`select seller_id from stalls where id = ${rows[0].id}`;
    expect(s.seller_id).toBe(uid(3));
  });

  it("không có tên trong metadata → lấy phần trước @ của email", async () => {
    const u = await auth.userFromToken(await token({ sub: uid(4), email: "tam@x.vn" }));
    expect(u.displayName).toBe("tam");
  });

  it("không nối với sạp đã gỡ", async () => {
    await db.sql`insert into stalls (slot, name, seller_email, deleted_at) values (1, 'G', 'go@x.vn', now())`;
    const u = await auth.userFromToken(await token({ sub: uid(5), email: "go@x.vn" }));
    expect(u).toMatchObject({ role: "user", stallId: null });
  });

  it("từ chối token hết hạn, sai issuer, thiếu email, chuỗi rác", async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    await expect(auth.userFromToken(await token({ sub: uid(6), email: "a@x.vn" }, { exp: past }))).rejects.toBeInstanceOf(AuthError);
    await expect(auth.userFromToken(await token({ sub: uid(6), email: "a@x.vn" }, { iss: "https://evil/auth/v1" }))).rejects.toBeInstanceOf(AuthError);
    await expect(auth.userFromToken(await token({ sub: uid(6) }))).rejects.toBeInstanceOf(AuthError);
    await expect(auth.userFromToken("rác")).rejects.toBeInstanceOf(AuthError);
  });
});
