import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { Auth, AuthError, AccountConflictError } from "./auth.ts";
import { createTestDb, type TestDb } from "./test/db.ts";

const ISSUER = "https://test.supabase.co/auth/v1";
let db: TestDb;
let auth: Auth;
const onLinked = vi.fn();
let privateKey: CryptoKey;

/** exp: số giây epoch hoặc chuỗi tương đối kiểu "1h". */
async function token(claims: Record<string, unknown>, opts: { exp?: number | string; iss?: string } = {}) {
  return new SignJWT({ app_metadata: { provider: "google", providers: ["google"] }, ...claims })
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
  auth = new Auth({ sql: db.sql, jwks: createLocalJWKSet({ keys: [jwk] }), issuer: ISSUER, adminEmails: new Set(["boss@x.vn"]), onLinked });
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

  it("từ chối token đăng nhập bằng provider email", async () => {
    const t = await token({ sub: uid(7), email: "boss@x.vn", app_metadata: { provider: "email", providers: ["email"] } });
    await expect(auth.userFromToken(t)).rejects.toBeInstanceOf(AuthError);
    const [r] = await db.sql`select count(*)::int n from users where id = ${uid(7)}`;
    expect(r.n).toBe(0);
  });

  it("chấp nhận khi providers có google dù provider chính khác", async () => {
    const t = await token({ sub: uid(8), email: "p8@x.vn", app_metadata: { provider: "email", providers: ["email", "google"] } });
    await expect(auth.userFromToken(t)).resolves.toMatchObject({ id: uid(8) });
  });

  it("email đã có dưới sub khác → AccountConflictError", async () => {
    await auth.userFromToken(await token({ sub: uid(9), email: "dup@x.vn" }));
    await expect(auth.userFromToken(await token({ sub: uid(10), email: "dup@x.vn" }))).rejects.toBeInstanceOf(AccountConflictError);
  });

  it("onLinked gọi đúng một lần khi nối sạp lần đầu", async () => {
    await db.sql`insert into stalls (slot, name, seller_email) values (2, 'L', 'link@x.vn')`;
    onLinked.mockClear();
    await auth.userFromToken(await token({ sub: uid(11), email: "link@x.vn" }));
    expect(onLinked).toHaveBeenCalledTimes(1);
    await auth.userFromToken(await token({ sub: uid(11), email: "link@x.vn" }));
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("không thể có hai sạp cùng seller_email đang hoạt động", async () => {
    await db.sql`insert into stalls (slot, name, seller_email) values (3, 'A', 'same@x.vn')`;
    await expect(db.sql`insert into stalls (slot, name, seller_email) values (4, 'B', 'SAME@x.vn')`).rejects.toMatchObject({ code: "23505" });
    // sạp đã gỡ thì không tính
    await db.sql`insert into stalls (slot, name, seller_email, deleted_at) values (5, 'C', 'same@x.vn', now())`;
  });
});

describe("Auth: lỗi hạ tầng không bị coi là token sai", () => {
  it("JWKS timeout / lỗi mạng lan ra, không thành AuthError", async () => {
    const t = await token({ sub: uid(90), email: "net@x.vn" });
    for (const err of [new errors.JWKSTimeout(), new TypeError("fetch failed")]) {
      const a = new Auth({ sql: db.sql, jwks: (async () => { throw err; }) as never, issuer: ISSUER, adminEmails: new Set() });
      const e = await a.userFromToken(t).catch((x) => x);
      expect(e).toBe(err);
      expect(e).not.toBeInstanceOf(AuthError);
    }
  });
});
