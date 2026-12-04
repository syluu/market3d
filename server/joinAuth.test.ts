import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { errors } from "jose";
import { Auth } from "./auth.ts";
import { invalidateUser } from "./userCache.ts";
import { authorizeJoin, JoinRejectedError, MSG_DISABLED, MSG_INVALID, MSG_LOGIN_REQUIRED, MSG_UNAVAILABLE } from "./joinAuth.ts";
import { createTestDb, type TestDb } from "./test/db.ts";
import { createTestSigner, TEST_ISSUER, type TestSigner } from "./test/jwt.ts";

let db: TestDb, signer: TestSigner, auth: Auth;
const uid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const LOOK = { hairStyle: 1, hairColor: 2, skin: 3, topType: 0, topColor: 4, pattern: 0, patternColor: 5, bottomType: 1, bottomColor: 6, shoeColor: 2, bag: 0 };

beforeAll(async () => {
  db = await createTestDb();
  signer = await createTestSigner();
  auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set() });
});
afterAll(async () => { await db.drop(); });

/** Lỗi ném ra (hoặc undefined nếu không ném). */
const rejection = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e);

describe("authorizeJoin", () => {
  it("chưa cấu hình Supabase (auth null) → khách, kể cả không có token", async () => {
    expect(await authorizeJoin(undefined, { auth: null, allowGuests: false })).toBeNull();
    expect(await authorizeJoin("rác", { auth: null, allowGuests: false })).toBeNull();
  });

  it("ALLOW_GUESTS và không có token → khách", async () => {
    expect(await authorizeJoin(undefined, { auth, allowGuests: true })).toBeNull();
    expect(await authorizeJoin("", { auth, allowGuests: true })).toBeNull();
  });

  it("không có token → từ chối, yêu cầu đăng nhập", async () => {
    for (const t of [undefined, null, "", 123, { token: "x" }]) {
      const e = await rejection(authorizeJoin(t, { auth, allowGuests: false }));
      expect(e).toBeInstanceOf(JoinRejectedError);
      expect((e as JoinRejectedError).message).toBe(MSG_LOGIN_REQUIRED);
      expect((e as JoinRejectedError).retry).toBe(false);
    }
  });

  it("token sai → từ chối (kể cả khi ALLOW_GUESTS: có token thì phải đúng)", async () => {
    for (const allowGuests of [false, true]) {
      const e = await rejection(authorizeJoin("rác", { auth, allowGuests }));
      expect(e).toBeInstanceOf(JoinRejectedError);
      expect((e as Error).message).toBe(MSG_INVALID);
    }
  });

  it("tài khoản bị khóa → từ chối", async () => {
    const t = await signer.token(uid(1), "khoa@x.vn");
    await auth.userFromToken(t);
    await db.sql`update users set disabled = true where id = ${uid(1)}`;
    invalidateUser(uid(1)); // sửa thẳng DB thay cho admin (updateUser tự xóa bộ đệm)
    const e = await rejection(authorizeJoin(t, { auth, allowGuests: false }));
    expect(e).toBeInstanceOf(JoinRejectedError);
    expect((e as Error).message).toBe(MSG_DISABLED);
  });

  it("token hợp lệ → danh tính với tên và trang phục từ DB", async () => {
    const t = await signer.token(uid(2), "an@x.vn");
    expect(await authorizeJoin(t, { auth, allowGuests: false })).toEqual({
      userId: uid(2), name: "an", look: null, role: "user", stallId: null,
    });
    await db.sql`update users set display_name = 'Cô Ba', look = ${db.sql.json(LOOK)} where id = ${uid(2)}`;
    invalidateUser(uid(2));
    expect(await authorizeJoin(t, { auth, allowGuests: true })).toMatchObject({ userId: uid(2), name: "Cô Ba", look: LOOK });
  });

  it("JWKS/mạng lỗi → từ chối với lỗi tạm thời (thử lại được)", async () => {
    const t = await signer.token(uid(3), "net@x.vn");
    const broken = new Auth({ sql: db.sql, jwks: (async () => { throw new errors.JWKSTimeout(); }) as never, issuer: TEST_ISSUER, adminEmails: new Set() });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const e = await rejection(authorizeJoin(t, { auth: broken, allowGuests: false }));
      expect(e).toBeInstanceOf(JoinRejectedError);
      expect((e as JoinRejectedError).message).toBe(MSG_UNAVAILABLE);
      expect((e as JoinRejectedError).retry).toBe(true);
    } finally { spy.mockRestore(); }
  });

  it("email ngoài ALLOWED_EMAIL_DOMAINS → từ chối với đúng lời báo tên miền (không phải \"phiên hỏng\")", async () => {
    const only = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(), allowedDomains: new Set(["smartosc.com"]) });
    const e = await rejection(authorizeJoin(await signer.token(uid(4), "ngoai@gmail.com"), { auth: only, allowGuests: false }));
    expect(e).toBeInstanceOf(JoinRejectedError);
    expect((e as JoinRejectedError).message).toBe("Chợ chỉ dành cho email @smartosc.com");
    expect((e as JoinRejectedError).retry).toBe(false);
    expect(await authorizeJoin(await signer.token(uid(5), "trong@smartosc.com"), { auth: only, allowGuests: false })).toMatchObject({ userId: uid(5) });
  });
});
