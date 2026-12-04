import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { Auth, AuthError, AccountConflictError, EmailDomainError, canBid, bidDeniedMessage, emailDomainAllowed } from "./auth.ts";
import { createTestDb, type TestDb } from "./test/db.ts";
import { clearUserCache, invalidateAllUsers, invalidateUser, UserCache, userCacheGeneration } from "./userCache.ts";
import { updateUser } from "./admin/users.ts";
import { createStall, deleteStall } from "./admin/stalls.ts";
import { saveSettings } from "./settings.ts";
import { updateMe } from "./me.ts";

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

describe("Giới hạn tên miền email (ALLOWED_EMAIL_DOMAINS / BID_EMAIL_DOMAINS)", () => {
  const jwk = async () => {
    const kp = await generateKeyPair("ES256");
    return { kp, jwks: createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "ES256" }] }) };
  };

  it("emailDomainAllowed: danh sách rỗng = ai cũng được; khớp đúng tên miền, không hoa thường, không tính tên miền con / đuôi giả", () => {
    expect(emailDomainAllowed("a@gmail.com", new Set())).toBe(true);
    const d = new Set(["smartosc.com"]);
    expect(emailDomainAllowed("an@smartosc.com", d)).toBe(true);
    expect(emailDomainAllowed("An@SmartOSC.com", d)).toBe(true);
    expect(emailDomainAllowed("an@gmail.com", d)).toBe(false);
    expect(emailDomainAllowed("an@evilsmartosc.com", d)).toBe(false);
    expect(emailDomainAllowed("an@mail.smartosc.com", d)).toBe(false);
    expect(emailDomainAllowed("an@smartosc.com.evil.vn", d)).toBe(false);
    expect(emailDomainAllowed("smartosc.com", d)).toBe(false);
  });

  it("canBid theo danh sách truyền vào (mặc định BID_EMAIL_DOMAINS, chưa đặt = ai cũng được)", () => {
    expect(canBid("x@gmail.com")).toBe(true);
    const d = new Set(["smartosc.com", "x.vn"]);
    expect(canBid("a@x.vn", d)).toBe(true);
    expect(canBid("a@gmail.com", d)).toBe(false);
    expect(bidDeniedMessage(d)).toBe("Đấu giá và ủng hộ chỉ dành cho email @smartosc.com, @x.vn");
  });

  it("đặt ALLOWED: email ngoài tên miền bị từ chối (EmailDomainError, lời báo tiếng Việt), không tạo user; email đúng tên miền vào bình thường", async () => {
    const { kp, jwks } = await jwk();
    const a = new Auth({ sql: db.sql, jwks, issuer: ISSUER, adminEmails: new Set(), allowedDomains: new Set(["smartosc.com"]) });
    const sign = (sub: string, email: string) => new SignJWT({ sub, email, app_metadata: { provider: "google" } })
      .setProtectedHeader({ alg: "ES256", kid: "k1" }).setIssuer(ISSUER).setAudience("authenticated").setIssuedAt().setExpirationTime("1h")
      .sign(kp.privateKey);
    const e = await a.userFromToken(await sign(uid(70), "la@gmail.com")).catch((x) => x);
    expect(e).toBeInstanceOf(EmailDomainError);
    expect(e).toBeInstanceOf(AuthError); // nơi chỉ bắt AuthError vẫn coi là không đăng nhập được
    expect(e.message).toBe("Chợ chỉ dành cho email @smartosc.com");
    const [r] = await db.sql`select count(*)::int n from users where id = ${uid(70)}`;
    expect(r.n).toBe(0);
    expect((await a.userFromToken(await sign(uid(71), "Nhan.Vien@SmartOSC.com"))).email).toBe("nhan.vien@smartosc.com");
  });

  it("auth.required: email ngoài tên miền → 403 kèm lời báo (client hiện ở thẻ Vào chợ)", async () => {
    const { kp, jwks } = await jwk();
    const a = new Auth({ sql: db.sql, jwks, issuer: ISSUER, adminEmails: new Set(), allowedDomains: new Set(["smartosc.com"]) });
    const t = await new SignJWT({ sub: uid(72), email: "x@gmail.com", app_metadata: { provider: "google" } })
      .setProtectedHeader({ alg: "ES256", kid: "k1" }).setIssuer(ISSUER).setAudience("authenticated").setIssuedAt().setExpirationTime("1h")
      .sign(kp.privateKey);
    let status = 0, body: unknown = null;
    const res = { status(n: number) { status = n; return this; }, json(b: unknown) { body = b; return this; } };
    const next = vi.fn();
    await a.required({ get: () => `Bearer ${t}` } as never, res as never, next);
    expect(status).toBe(403);
    expect(body).toEqual({ error: "Chợ chỉ dành cho email @smartosc.com" });
    expect(next).not.toHaveBeenCalled();
  });
});

describe("Bộ đệm user đã đăng nhập (DG2)", () => {
  /** Đếm số transaction ensureUser (mỗi lần nạp user từ DB đúng một sql.begin). */
  const countLoads = () => vi.spyOn(db.sql, "begin");

  it("lần sau của cùng người không chạy lại ensureUser; sửa thẳng DB không thấy cho tới khi xóa bộ đệm", async () => {
    clearUserCache();
    const t = await token({ sub: uid(100), email: "cache@x.vn", user_metadata: { full_name: "Bộ Đệm" } });
    const spy = countLoads();
    try {
      const a = await auth.userFromToken(t);
      expect(spy).toHaveBeenCalledTimes(1);
      const b = await auth.userFromToken(t);
      const c = await auth.userFromToken(await token({ sub: uid(100), email: "cache@x.vn" })); // token khác, cùng người
      expect(spy).toHaveBeenCalledTimes(1);
      expect(b).toEqual(a);
      expect(c).toEqual(a);
      expect(b).not.toBe(a); // bản sao: route sửa req.user không làm hỏng bộ đệm
      await db.sql`update users set display_name = 'Tên Mới' where id = ${uid(100)}`;
      expect((await auth.userFromToken(t)).displayName).toBe("Bộ Đệm");
      invalidateUser(uid(100));
      expect((await auth.userFromToken(t)).displayName).toBe("Tên Mới");
      expect(spy).toHaveBeenCalledTimes(2);
    } finally { spy.mockRestore(); }
  });

  it("email trong token đổi → nạp lại (ghi email mới)", async () => {
    clearUserCache();
    await auth.userFromToken(await token({ sub: uid(101), email: "cu@x.vn" }));
    const u = await auth.userFromToken(await token({ sub: uid(101), email: "moi@x.vn" }));
    expect(u.email).toBe("moi@x.vn");
    const [r] = await db.sql`select email from users where id = ${uid(101)}`;
    expect(r.email).toBe("moi@x.vn");
  });

  it("admin khóa tài khoản → yêu cầu kế tiếp bị từ chối ngay (403); mở khóa / đổi vai trò cũng thấy ngay", async () => {
    clearUserCache();
    const t = await token({ sub: uid(102), email: "bikhoa@x.vn" });
    const required = async () => {
      let status = 0;
      const res = { status(n: number) { status = n; return this; }, json() { return this; } };
      const next = vi.fn();
      await auth.required({ get: () => `Bearer ${t}` } as never, res as never, next);
      return next.mock.calls.length ? 200 : status;
    };
    expect(await required()).toBe(200);
    await updateUser(db.sql, uid(2), uid(102), { disabled: true });
    expect(await required()).toBe(403);
    await updateUser(db.sql, uid(2), uid(102), { disabled: false });
    expect(await required()).toBe(200);
    await updateUser(db.sql, uid(2), uid(102), { role: "admin" });
    expect(await auth.userFromToken(t)).toMatchObject({ role: "admin", staff: "admin" });
    await updateUser(db.sql, uid(2), uid(102), { role: "user" });
    expect(await auth.userFromToken(t)).toMatchObject({ role: "user", staff: null });
  });

  it("gán / gỡ sạp, danh sách cộng tác viên, tự đổi tên: thấy ngay ở yêu cầu kế tiếp", async () => {
    clearUserCache();
    const t = await token({ sub: uid(103), email: "nhansap@x.vn" });
    expect(await auth.userFromToken(t)).toMatchObject({ role: "user", stallId: null, staff: null });
    const s = await createStall(db.sql, { name: "SẠP ĐỆM", slot: 40, sellerEmail: "nhansap@x.vn" });
    expect(await auth.userFromToken(t)).toMatchObject({ role: "seller", stallId: s.id });
    await deleteStall(db.sql, s.id);
    expect(await auth.userFromToken(t)).toMatchObject({ role: "user", stallId: null });

    await saveSettings(db.sql, { collaborators: ["nhansap@x.vn"] }, null);
    expect((await auth.userFromToken(t)).staff).toBe("collab");
    await saveSettings(db.sql, { collaborators: [] }, null);
    expect((await auth.userFromToken(t)).staff).toBeNull();

    const me = await auth.userFromToken(t);
    await updateMe(db.sql, me, { displayName: "Chủ Sạp" });
    expect(await auth.userFromToken(t)).toMatchObject({ displayName: "Chủ Sạp", nameConfirmed: true });
  });

  it("tên miền email vẫn kiểm tra mỗi lần (không lấy từ bộ đệm)", async () => {
    clearUserCache();
    const a = new Auth({ sql: db.sql, jwks: auth["d"].jwks, issuer: ISSUER, adminEmails: new Set(), allowedDomains: new Set(["x.vn"]) });
    const t = await token({ sub: uid(104), email: "ngoai@gmail.com" });
    for (let i = 0; i < 2; i++) await expect(a.userFromToken(t)).rejects.toBeInstanceOf(EmailDomainError);
  });

  it("userCacheTtlMs = 0 → không dùng bộ đệm", async () => {
    const a = new Auth({ sql: db.sql, jwks: auth["d"].jwks, issuer: ISSUER, adminEmails: new Set(), userCacheTtlMs: 0 });
    const t = await token({ sub: uid(105), email: "khongdem@x.vn" });
    const spy = countLoads();
    try {
      await a.userFromToken(t);
      await a.userFromToken(t);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally { spy.mockRestore(); }
  });
});

describe("UserCache", () => {
  it("hết hạn theo TTL; email khác / ID Google khác → trượt; token không có ID Google vẫn trúng", () => {
    let now = 1000;
    const c = new UserCache<string>(100, 10, () => now);
    c.set("a", "a@x.vn", "123", "A", userCacheGeneration());
    expect(c.get("a", "a@x.vn", "123")).toBe("A");
    expect(c.get("a", "a@x.vn", null)).toBe("A");
    expect(c.get("a", "khac@x.vn", "123")).toBeNull();
    c.set("a", "a@x.vn", "123", "A", userCacheGeneration());
    expect(c.get("a", "a@x.vn", "999")).toBeNull();
    c.set("a", "a@x.vn", "123", "A", userCacheGeneration());
    now += 100;
    expect(c.get("a", "a@x.vn", "123")).toBeNull();
    expect(c.size).toBe(0);
  });

  it("đầy thì bỏ người cũ nhất", () => {
    const c = new UserCache<number>(60_000, 3);
    for (let i = 0; i < 5; i++) c.set(String(i), `${i}@x.vn`, null, i, userCacheGeneration());
    expect(c.size).toBe(3);
    expect(c.get("0", "0@x.vn", null)).toBeNull();
    expect(c.get("4", "4@x.vn", null)).toBe(4);
  });

  it("có lần xóa xen giữa lúc nạp → không lưu (dữ liệu đọc trước khi admin sửa có thể đã cũ)", () => {
    const c = new UserCache<string>();
    const gen = userCacheGeneration();
    invalidateUser("b"); // admin khóa trong lúc đang nạp
    c.set("b", "b@x.vn", null, "cũ", gen);
    expect(c.get("b", "b@x.vn", null)).toBeNull();
    c.set("b", "b@x.vn", null, "mới", userCacheGeneration());
    expect(c.get("b", "b@x.vn", null)).toBe("mới");
    invalidateAllUsers();
    expect(c.get("b", "b@x.vn", null)).toBeNull();
  });
});
