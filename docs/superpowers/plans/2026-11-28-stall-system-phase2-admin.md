# Hệ thống sạp – Bước 2: Admin (sạp, người dùng, cài đặt AOI) – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin (đăng nhập Google, `role = admin`) có trang `/admin/` để tạo, sửa, gỡ sạp và gán người bán theo email; quản lý người dùng (cấp/bỏ admin, khóa); chỉnh AOI trong tab **Cài đặt**. Mọi thay đổi sạp hiện ngay trong chợ 3D của người đang chơi. Trang AOI cũ dùng `ADMIN_TOKEN` bị xóa.

**Architecture:**
- Server thêm `requireRole`, các hàm DB cho sạp và người dùng (`server/admin/*.ts`), và router `/api/admin/*` (`server/api/admin.ts`).
- Mỗi lần ghi, server tải lại catalog. Khi ETag catalog đổi, `world.ts` phát sự kiện và `MarketRoom` gửi message `catalog` cho mọi người trong phòng.
- Client nhận message, tải lại `/api/stalls` rồi dựng lại cảnh chợ. Cảnh nằm trong một `THREE.Group` nên thay được cả khối.
- Trang Admin là một trang Vite riêng (`client/admin/index.html`) viết bằng Preact + `htm` (template dạng chuỗi, không cần cấu hình JSX), dùng lại `client/src/api.ts` và `client/src/auth.ts`.

**Tech Stack:** như bước 1, thêm `preact` 11 và `htm` 3.

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md` mục 5 (gán và đổi người bán), 6 (API Admin), 7 (nút HUD, dựng lại khi catalog đổi), 9 (/admin), 12 (bước 2).

**Khác spec:**
- Spec ghi Preact; ở đây dùng Preact + `htm` thay vì JSX, để không phải cấu hình JSX cho Vite 8.
- Tab "Duyệt banner" để sang bước 6, cùng phần banner.
- Việc ngắt kết nối người bán cũ trong chợ khi bị đổi để sang bước 5, vì người bán chưa có danh tính trong phòng.

**Giới hạn đã chốt:** tối đa **128 ô (64 hàng)**. Lý do: atlas biển tên 4 cột × 128 px mỗi hàng ô; 64 hàng cho canvas cao 4096 px, là cỡ texture an toàn trên mọi GPU.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `shared/admin.ts` | Tạo | Kiểu dữ liệu API Admin: `AdminStall`, `AdminUser`, `AoiStatus`, `MAX_SLOT` |
| `server/validate.ts` (+ test) | Tạo | Kiểm tra body: sạp, người dùng, id, uuid, email |
| `server/admin/errors.ts` | Tạo | `NotFoundError`, `ConflictError` |
| `server/admin/stalls.ts` (+ test) | Tạo | Liệt kê, tạo, sửa, gỡ sạp; gán người bán, hạ hoặc nâng vai trò |
| `server/admin/users.ts` (+ test) | Tạo | Tìm người dùng; đổi admin, khóa |
| `server/auth.ts` | Sửa | Thêm `requireRole` |
| `server/test/jwt.ts` | Tạo | Helper ký JWT giả cho test |
| `server/api/admin.ts` (+ test) | Tạo | Router `/api/admin/*` (stalls, users, aoi) |
| `server/api/public.ts` | Sửa | `apiFallbacks`: JSON lỗi trả 400 thay vì 500 |
| `server/world.ts` (+ test) | Sửa | Sự kiện `catalogChanged` / `onCatalogChanged` |
| `server/MarketRoom.ts` | Sửa | Gửi `catalog` khi catalog đổi; `onDispose` |
| `server/index.ts` | Sửa | Gắn router admin; phát sự kiện khi ETag đổi; bỏ `adminRoutes` |
| `server/admin.ts` | **Xóa** | Trang AOI cũ dùng `ADMIN_TOKEN` |
| `client/src/scene.ts` | Sửa | Cảnh trong `root: Group`, thêm `disposeMarket` |
| `client/src/api.ts` | Sửa | `api()` chấp nhận 204 |
| `client/src/main.ts`, `client/index.html` | Sửa | Tải lại catalog khi có `catalog` hoặc vào lại phòng; nút **Admin** |
| `client/vite.config.ts` | Sửa | Build nhiều trang (`index.html`, `admin/index.html`) |
| `client/admin/index.html` | Tạo | Trang Admin |
| `client/src/admin/{html,main,app,stalls,users,settings}.ts`, `admin.css` | Tạo | Giao diện Admin |
| `render.yaml`, `README.md` | Sửa | Bỏ `ADMIN_TOKEN`, cập nhật tài liệu |

Mọi lệnh dưới đây chạy từ thư mục gốc repo. Postgres test (`market3d-pg`, cổng 54329) phải đang chạy (`npm run test:db` nếu chưa).

---

### Task 1: Kiểu dữ liệu Admin và kiểm tra đầu vào

**Files:** Tạo `shared/admin.ts`, `server/validate.ts`, `server/validate.test.ts`

- [ ] **Step 1: Tạo `shared/admin.ts`**

```ts
import type { Role } from "./catalog.ts";

/** Ô lớn nhất cho phép (128 ô = 64 hàng; atlas biển tên cao 64×128 = 4096 px). */
export const MAX_SLOT = 127;
export const STALL_NAME_MAX = 40;

export interface AdminStall {
  id: number;
  slot: number;
  code: string;
  name: string;
  awningColor: number;
  /** Email Google đã gán (có thể chưa đăng nhập lần nào) */
  sellerEmail: string | null;
  /** Tên hiển thị khi người bán đã đăng nhập và được nối với sạp */
  sellerName: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  stallId: number | null;
  stallCode: string | null;
}

export interface AoiStatus {
  settings: { enabled: boolean; max: number; radius: number };
  limits: { max: { min: number; max: number }; radius: { min: number; max: number } };
  online: number;
  visibleAvg: number;
}
```

- [ ] **Step 2: Viết test trước** – `server/validate.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { normEmail, parseId, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "./validate.ts";

describe("normEmail", () => {
  it("chuẩn hóa chữ thường, bỏ khoảng trắng", () => {
    expect(normEmail("  An@Gmail.COM ")).toBe("an@gmail.com");
  });
  it("từ chối email sai", () => {
    for (const v of ["", "abc", "a@b", 5, null]) expect(() => normEmail(v)).toThrow(ValidationError);
  });
});

describe("parseStallInput", () => {
  it("create: cần tên; gộp khoảng trắng", () => {
    expect(parseStallInput({ name: "  Sạp   Cô Ba " }, "create")).toEqual({ name: "Sạp Cô Ba" });
    expect(() => parseStallInput({}, "create")).toThrow(/Thiếu tên/);
  });
  it("đủ trường", () => {
    expect(parseStallInput({ slot: 5, name: "A", awningColor: 2, sellerEmail: "X@y.vn" }, "create"))
      .toEqual({ slot: 5, name: "A", awningColor: 2, sellerEmail: "x@y.vn" });
  });
  it("sellerEmail rỗng hoặc null → null (bỏ gán)", () => {
    expect(parseStallInput({ sellerEmail: "" }, "update")).toEqual({ sellerEmail: null });
    expect(parseStallInput({ sellerEmail: null }, "update")).toEqual({ sellerEmail: null });
  });
  it("từ chối ô, màu, tên sai", () => {
    expect(() => parseStallInput({ name: "A", slot: 128 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "A", slot: -1 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "A", awningColor: 6 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "x".repeat(41) }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "   " }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput([], "create")).toThrow(ValidationError);
  });
  it("update rỗng → lỗi", () => {
    expect(() => parseStallInput({}, "update")).toThrow(/Không có gì/);
  });
});

describe("parseUserPatch", () => {
  it("role user/admin, disabled boolean", () => {
    expect(parseUserPatch({ role: "admin" })).toEqual({ role: "admin" });
    expect(parseUserPatch({ disabled: true })).toEqual({ disabled: true });
    expect(() => parseUserPatch({ role: "seller" })).toThrow(ValidationError);
    expect(() => parseUserPatch({ disabled: "yes" })).toThrow(ValidationError);
    expect(() => parseUserPatch({})).toThrow(ValidationError);
  });
});

describe("parseId / parseUuid", () => {
  it("id nguyên dương ≤ 9 chữ số", () => {
    expect(parseId("12")).toBe(12);
    for (const v of ["0", "-1", "1e0", "9999999999", "abc"]) expect(() => parseId(v)).toThrow(ValidationError);
  });
  it("uuid", () => {
    expect(parseUuid("00000000-0000-0000-0000-000000000001")).toBe("00000000-0000-0000-0000-000000000001");
    expect(() => parseUuid("abc")).toThrow(ValidationError);
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/validate.test.ts`
Expected: FAIL vì không tìm thấy `./validate.ts`.

- [ ] **Step 4: Tạo `server/validate.ts`**

```ts
import { AWNING_COLORS } from "../shared/config.ts";
import { MAX_SLOT, STALL_NAME_MAX } from "../shared/admin.ts";

/** Lỗi dữ liệu đầu vào → HTTP 400 với message này. */
export class ValidationError extends Error {}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ValidationError("Body phải là JSON object");
  return body as Record<string, unknown>;
}

export function normEmail(v: unknown): string {
  if (typeof v !== "string") throw new ValidationError("Email không hợp lệ");
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new ValidationError("Email không hợp lệ");
  return e;
}

export function parseId(raw: string): number {
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  if (id <= 0) throw new ValidationError("id không hợp lệ");
  return id;
}

export function parseUuid(raw: string): string {
  if (!UUID_RE.test(raw)) throw new ValidationError("id không hợp lệ");
  return raw.toLowerCase();
}

export interface StallInput {
  slot?: number;
  name?: string;
  awningColor?: number;
  /** null = bỏ gán người bán */
  sellerEmail?: string | null;
}

export function parseStallInput(body: unknown, mode: "create" | "update"): StallInput {
  const b = asObject(body);
  const out: StallInput = {};
  if (b.slot !== undefined && b.slot !== null) {
    if (!Number.isInteger(b.slot) || (b.slot as number) < 0 || (b.slot as number) > MAX_SLOT) {
      throw new ValidationError(`Ô phải là số nguyên 0–${MAX_SLOT}`);
    }
    out.slot = b.slot as number;
  }
  if (b.name !== undefined) {
    if (typeof b.name !== "string") throw new ValidationError("Tên sạp không hợp lệ");
    const n = b.name.replace(/\s+/g, " ").trim();
    if (!n || n.length > STALL_NAME_MAX) throw new ValidationError(`Tên sạp cần 1–${STALL_NAME_MAX} ký tự`);
    out.name = n;
  } else if (mode === "create") {
    throw new ValidationError("Thiếu tên sạp");
  }
  if (b.awningColor !== undefined) {
    if (!Number.isInteger(b.awningColor) || (b.awningColor as number) < 0 || (b.awningColor as number) >= AWNING_COLORS.length) {
      throw new ValidationError("Màu mái không hợp lệ");
    }
    out.awningColor = b.awningColor as number;
  }
  if ("sellerEmail" in b) {
    out.sellerEmail = b.sellerEmail === null || b.sellerEmail === "" ? null : normEmail(b.sellerEmail);
  }
  if (mode === "update" && Object.keys(out).length === 0) throw new ValidationError("Không có gì để cập nhật");
  return out;
}

export interface UserPatch { role?: "user" | "admin"; disabled?: boolean }

export function parseUserPatch(body: unknown): UserPatch {
  const b = asObject(body);
  const out: UserPatch = {};
  if (b.role !== undefined) {
    if (b.role !== "user" && b.role !== "admin") throw new ValidationError("role phải là user hoặc admin");
    out.role = b.role;
  }
  if (b.disabled !== undefined) {
    if (typeof b.disabled !== "boolean") throw new ValidationError("disabled phải là true/false");
    out.disabled = b.disabled;
  }
  if (Object.keys(out).length === 0) throw new ValidationError("Không có gì để cập nhật");
  return out;
}
```

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run server/validate.test.ts`
Expected: PASS (10 test).

- [ ] **Step 6: Commit**

```bash
git add shared/admin.ts server/validate.ts server/validate.test.ts
git commit -m "Admin: kiểu dữ liệu API và kiểm tra đầu vào (sạp, người dùng, id)"
```

---

### Task 2: Hàm DB cho sạp (`server/admin/stalls.ts`)

**Files:** Tạo `server/admin/errors.ts`, `server/admin/stalls.ts`, `server/admin/stalls.test.ts`

Quy tắc (spec mục 5, bước 9):
- Gán email người bán:
  - Nếu email đã có tài khoản → nối ngay (`seller_id`). Người đó được nâng lên `seller`, trừ khi đã là admin.
  - Nếu chưa có tài khoản → chỉ lưu `seller_email`. Khi người đó đăng nhập lần đầu, `Auth` sẽ nối.
- Bỏ gán, đổi người bán, hoặc gỡ sạp → người bán cũ về `user`, trừ khi là admin.
- Email đang là người bán của sạp khác → `409`. Ô đang có sạp → `409`.
- Mọi thay đổi tăng `version`.

- [ ] **Step 1: Tạo `server/admin/errors.ts`**

```ts
/** → HTTP 404 */
export class NotFoundError extends Error {}
/** → HTTP 409 */
export class ConflictError extends Error {}
```

- [ ] **Step 2: Viết test trước** – `server/admin/stalls.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createStall, deleteStall, listStalls, updateStall } from "./stalls.ts";
import { ConflictError, NotFoundError } from "./errors.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";
const ADMIN = "00000000-0000-0000-0000-0000000000aa";

beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from products`;
  await db.sql`delete from stalls`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role) values
    (${U1}, 'mot@x.vn', 'Một', 'user'), (${U2}, 'hai@x.vn', 'Hai', 'user'), (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
});
const roleOf = async (id: string) => (await db.sql`select role from users where id = ${id}`)[0].role;

describe("createStall", () => {
  it("ô trống nhỏ nhất khi không chỉ định ô", async () => {
    await createStall(db.sql, { slot: 0, name: "A" });
    await createStall(db.sql, { slot: 2, name: "B" });
    const s = await createStall(db.sql, { name: "C" });
    expect(s).toMatchObject({ slot: 1, code: "B01", name: "C", awningColor: 0, sellerEmail: null, sellerName: null });
  });

  it("ô đã có sạp → ConflictError", async () => {
    await createStall(db.sql, { slot: 4, name: "A" });
    await expect(createStall(db.sql, { slot: 4, name: "B" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("email đã có tài khoản → nối ngay và nâng seller", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    expect(s).toMatchObject({ sellerEmail: "mot@x.vn", sellerName: "Một" });
    expect(await roleOf(U1)).toBe("seller");
  });

  it("email chưa có tài khoản → chỉ lưu email", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "moi@x.vn" });
    expect(s).toMatchObject({ sellerEmail: "moi@x.vn", sellerName: null });
  });

  it("admin được gán sạp vẫn giữ role admin", async () => {
    await createStall(db.sql, { name: "A", sellerEmail: "boss@x.vn" });
    expect(await roleOf(ADMIN)).toBe("admin");
  });

  it("email đang bán ở sạp khác → ConflictError", async () => {
    await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await expect(createStall(db.sql, { name: "B", sellerEmail: "mot@x.vn" })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("updateStall", () => {
  it("đổi tên, màu, ô và tăng version", async () => {
    const s = await createStall(db.sql, { slot: 0, name: "A" });
    const u = await updateStall(db.sql, s.id, { name: "B", awningColor: 3, slot: 9 });
    expect(u).toMatchObject({ name: "B", awningColor: 3, slot: 9, code: "B05" });
    expect((await db.sql`select version from stalls where id = ${s.id}`)[0].version).toBe(2);
  });

  it("đổi người bán: người cũ về user, người mới thành seller", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await updateStall(db.sql, s.id, { sellerEmail: "hai@x.vn" });
    expect(await roleOf(U1)).toBe("user");
    expect(await roleOf(U2)).toBe("seller");
  });

  it("bỏ gán (null) → người bán về user", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    const u = await updateStall(db.sql, s.id, { sellerEmail: null });
    expect(u).toMatchObject({ sellerEmail: null, sellerName: null });
    expect(await roleOf(U1)).toBe("user");
  });

  it("gán lại đúng người bán hiện tại → không đổi gì", async () => {
    const s = await createStall(db.sql, { name: "A", sellerEmail: "mot@x.vn" });
    await updateStall(db.sql, s.id, { sellerEmail: "mot@x.vn", name: "B" });
    expect(await roleOf(U1)).toBe("seller");
  });

  it("sạp không tồn tại hoặc đã gỡ → NotFoundError", async () => {
    await expect(updateStall(db.sql, 999999, { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
    const s = await createStall(db.sql, { name: "A" });
    await deleteStall(db.sql, s.id);
    await expect(updateStall(db.sql, s.id, { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("chuyển sang ô đang có sạp → ConflictError", async () => {
    await createStall(db.sql, { slot: 0, name: "A" });
    const b = await createStall(db.sql, { slot: 1, name: "B" });
    await expect(updateStall(db.sql, b.id, { slot: 0 })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("deleteStall + listStalls", () => {
  it("gỡ sạp: ô trống lại, người bán về user, không còn trong danh sách", async () => {
    const s = await createStall(db.sql, { slot: 3, name: "A", sellerEmail: "mot@x.vn" });
    await deleteStall(db.sql, s.id);
    expect(await roleOf(U1)).toBe("user");
    expect(await listStalls(db.sql)).toEqual([]);
    const again = await createStall(db.sql, { slot: 3, name: "B", sellerEmail: "mot@x.vn" });
    expect(again.slot).toBe(3);
  });

  it("gỡ sạp không tồn tại → NotFoundError", async () => {
    await expect(deleteStall(db.sql, 999999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("danh sách sắp theo ô", async () => {
    await createStall(db.sql, { slot: 5, name: "E" });
    await createStall(db.sql, { slot: 1, name: "B" });
    expect((await listStalls(db.sql)).map((s) => s.code)).toEqual(["B01", "B03"]);
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/admin/stalls.test.ts`
Expected: FAIL vì không tìm thấy `./stalls.ts`.

- [ ] **Step 4: Tạo `server/admin/stalls.ts`**

```ts
import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { AdminStall } from "../../shared/admin.ts";
import type { StallInput } from "../validate.ts";
import { ConflictError, NotFoundError } from "./errors.ts";

type Tx = postgres.TransactionSql<{}>;

interface Row {
  id: number; slot: number; name: string; awning_color: number;
  seller_email: string | null; seller_name: string | null;
}

const toAdminStall = (r: Row): AdminStall => ({
  id: r.id, slot: r.slot, code: slotPosition(r.slot).code, name: r.name, awningColor: r.awning_color,
  sellerEmail: r.seller_email, sellerName: r.seller_name,
});

/** Lỗi unique của Postgres → ConflictError có thông báo dễ hiểu. */
function mapUnique(e: unknown): never {
  const err = e as { code?: string; constraint_name?: string };
  if (err.code === "23505") {
    if (err.constraint_name === "stalls_slot_active") throw new ConflictError("Ô này đã có sạp");
    if (err.constraint_name === "stalls_seller_email_active" || err.constraint_name === "stalls_one_per_seller") {
      throw new ConflictError("Email này đang là người bán của sạp khác");
    }
  }
  throw e;
}

async function getStall(q: Sql | Tx, id: number): Promise<AdminStall | null> {
  const [r] = await q<Row[]>`
    select s.id, s.slot, s.name, s.awning_color, s.seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.id = ${id} and s.deleted_at is null`;
  return r ? toAdminStall(r) : null;
}

export async function listStalls(sql: Sql): Promise<AdminStall[]> {
  const rows = await sql<Row[]>`
    select s.id, s.slot, s.name, s.awning_color, s.seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null order by s.slot`;
  return rows.map(toAdminStall);
}

/** Người bán cũ không còn sạp → về 'user' (admin giữ nguyên). */
async function demote(tx: Tx, userId: string) {
  await tx`update users set role = 'user' where id = ${userId} and role = 'seller'
    and not exists (select 1 from stalls where seller_id = ${userId} and deleted_at is null)`;
}

/** Gán (hoặc bỏ gán khi email = null) người bán cho sạp, trong transaction. */
async function setSeller(tx: Tx, stallId: number, email: string | null) {
  const [cur] = await tx<{ seller_id: string | null }[]>`select seller_id from stalls where id = ${stallId}`;
  const [user] = email
    ? await tx<{ id: string; role: string }[]>`select id, role from users where email = ${email}`
    : [];
  const newId = user?.id ?? null;
  await tx`update stalls set seller_email = ${email}, seller_id = ${newId} where id = ${stallId}`;
  if (user && user.role === "user") await tx`update users set role = 'seller' where id = ${user.id}`;
  if (cur.seller_id && cur.seller_id !== newId) await demote(tx, cur.seller_id);
}

export async function createStall(sql: Sql, input: StallInput & { name: string }): Promise<AdminStall> {
  try {
    const id = await sql.begin(async (tx) => {
      let slot = input.slot;
      if (slot === undefined) {
        const used = new Set((await tx<{ slot: number }[]>`select slot from stalls where deleted_at is null`).map((r) => r.slot));
        slot = 0;
        while (used.has(slot)) slot++;
      }
      const [{ id }] = await tx<{ id: number }[]>`
        insert into stalls (slot, name, awning_color) values (${slot}, ${input.name}, ${input.awningColor ?? 0})
        returning id`;
      if (input.sellerEmail) await setSeller(tx, id, input.sellerEmail);
      return id;
    });
    return (await getStall(sql, id))!;
  } catch (e) { return mapUnique(e); }
}

export async function updateStall(sql: Sql, id: number, input: StallInput): Promise<AdminStall> {
  try {
    await sql.begin(async (tx) => {
      const [row] = await tx`select id from stalls where id = ${id} and deleted_at is null for update`;
      if (!row) throw new NotFoundError("Không có sạp");
      const fields: Record<string, unknown> = {};
      if (input.name !== undefined) fields.name = input.name;
      if (input.slot !== undefined) fields.slot = input.slot;
      if (input.awningColor !== undefined) fields.awning_color = input.awningColor;
      if (Object.keys(fields).length) {
        await tx`update stalls set ${tx(fields, ...Object.keys(fields))} where id = ${id}`;
      }
      if (input.sellerEmail !== undefined) await setSeller(tx, id, input.sellerEmail);
      await tx`update stalls set version = version + 1 where id = ${id}`;
    });
    return (await getStall(sql, id))!;
  } catch (e) {
    if (e instanceof NotFoundError) throw e;
    return mapUnique(e);
  }
}

/** Gỡ sạp (xóa mềm): ô trở lại "Cho thuê", người bán về 'user'. */
export async function deleteStall(sql: Sql, id: number): Promise<void> {
  await sql.begin(async (tx) => {
    const [row] = await tx<{ seller_id: string | null }[]>`
      select seller_id from stalls where id = ${id} and deleted_at is null for update`;
    if (!row) throw new NotFoundError("Không có sạp");
    await tx`update stalls set deleted_at = now(), version = version + 1 where id = ${id}`;
    if (row.seller_id) await demote(tx, row.seller_id);
  });
}
```

> Nếu kiểu `postgres.TransactionSql<{}>` không khớp với bản `postgres` đã cài, xem `node_modules/postgres/types/index.d.ts` để lấy đúng tên kiểu của tham số `tx` trong `sql.begin`, rồi sửa alias `Tx`.

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run server/admin/stalls.test.ts`
Expected: PASS (15 test).

- [ ] **Step 6: Commit**

```bash
git add server/admin/errors.ts server/admin/stalls.ts server/admin/stalls.test.ts
git commit -m "Admin: tạo/sửa/gỡ sạp, gán người bán theo email, nâng/hạ vai trò"
```

---

### Task 3: Hàm DB cho người dùng (`server/admin/users.ts`)

**Files:** Tạo `server/admin/users.ts`, `server/admin/users.test.ts`

Quy tắc vai trò:
- `role: "admin"` → `admin`.
- `role: "user"` → `seller` nếu đang có sạp, ngược lại `user`.
- Admin không được tự bỏ quyền admin hay tự khóa mình (`ValidationError`).
- Email nằm trong `ADMIN_EMAILS` sẽ lại thành admin ở lần đăng nhập sau. Trang Admin có ghi chú điều này.

- [ ] **Step 1: Viết test trước** – `server/admin/users.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listUsers, updateUser } from "./users.ts";
import { NotFoundError } from "./errors.ts";
import { ValidationError } from "../validate.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
const A = "00000000-0000-0000-0000-00000000000a";
const S = "00000000-0000-0000-0000-00000000000b";
const U = "00000000-0000-0000-0000-00000000000c";

beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  await db.sql`delete from stalls`;
  await db.sql`delete from users`;
  await db.sql`insert into users (id, email, display_name, role, created_at) values
    (${A}, 'boss@x.vn', 'Boss', 'admin', now() - interval '3 day'),
    (${S}, 'ban@x.vn', 'Chị Bán', 'seller', now() - interval '2 day'),
    (${U}, 'khach_1@x.vn', 'Khách 100%', 'user', now() - interval '1 day')`;
  await db.sql`insert into stalls (slot, name, seller_id, seller_email) values (3, 'S', ${S}, 'ban@x.vn')`;
});

describe("listUsers", () => {
  it("mới nhất trước, kèm mã ô của người bán", async () => {
    const list = await listUsers(db.sql, "");
    expect(list.map((u) => u.email)).toEqual(["khach_1@x.vn", "ban@x.vn", "boss@x.vn"]);
    expect(list[1]).toMatchObject({ role: "seller", stallCode: "B02" });
  });
  it("tìm theo email hoặc tên, không phân biệt hoa thường", async () => {
    expect((await listUsers(db.sql, "BÁN")).map((u) => u.id)).toEqual([S]);
    expect((await listUsers(db.sql, "boss@")).map((u) => u.id)).toEqual([A]);
  });
  it("ký tự % và _ được hiểu theo nghĩa đen", async () => {
    expect((await listUsers(db.sql, "100%")).map((u) => u.id)).toEqual([U]);
    expect((await listUsers(db.sql, "_")).map((u) => u.id)).toEqual([U]);
  });
});

describe("updateUser", () => {
  it("cấp và bỏ admin; người có sạp bỏ admin thì thành seller", async () => {
    expect((await updateUser(db.sql, A, U, { role: "admin" })).role).toBe("admin");
    expect((await updateUser(db.sql, A, U, { role: "user" })).role).toBe("user");
    expect((await updateUser(db.sql, A, S, { role: "admin" })).role).toBe("admin");
    expect((await updateUser(db.sql, A, S, { role: "user" })).role).toBe("seller");
  });
  it("khóa và mở khóa", async () => {
    expect((await updateUser(db.sql, A, U, { disabled: true })).disabled).toBe(true);
    expect((await updateUser(db.sql, A, U, { disabled: false })).disabled).toBe(false);
  });
  it("không được tự hạ quyền hay tự khóa", async () => {
    await expect(updateUser(db.sql, A, A, { role: "user" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateUser(db.sql, A, A, { disabled: true })).rejects.toBeInstanceOf(ValidationError);
  });
  it("người dùng không tồn tại → NotFoundError", async () => {
    await expect(updateUser(db.sql, A, "00000000-0000-0000-0000-000000000999", { role: "admin" }))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/admin/users.test.ts`
Expected: FAIL vì không tìm thấy `./users.ts`.

- [ ] **Step 3: Tạo `server/admin/users.ts`**

```ts
import type { Sql } from "../db/index.ts";
import { slotPosition, type Role } from "../../shared/catalog.ts";
import type { AdminUser } from "../../shared/admin.ts";
import { ValidationError, type UserPatch } from "../validate.ts";
import { NotFoundError } from "./errors.ts";

interface Row {
  id: string; email: string; display_name: string; role: Role; disabled: boolean;
  stall_id: number | null; slot: number | null;
}

const toAdminUser = (r: Row): AdminUser => ({
  id: r.id, email: r.email, displayName: r.display_name, role: r.role, disabled: r.disabled,
  stallId: r.stall_id, stallCode: r.slot === null ? null : slotPosition(r.slot).code,
});

const userQuery = (sql: Sql) => sql`
  select u.id, u.email, u.display_name, u.role, u.disabled, s.id as stall_id, s.slot
  from users u left join stalls s on s.seller_id = u.id and s.deleted_at is null`;

/** Tối đa 50 người, mới nhất trước. q rỗng = tất cả. */
export async function listUsers(sql: Sql, q: string): Promise<AdminUser[]> {
  const term = q.trim();
  const like = "%" + term.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await sql<Row[]>`
    ${userQuery(sql)}
    where ${term === ""} or u.email ilike ${like} or u.display_name ilike ${like}
    order by u.created_at desc limit 50`;
  return rows.map(toAdminUser);
}

export async function updateUser(sql: Sql, actorId: string, id: string, patch: UserPatch): Promise<AdminUser> {
  if (id === actorId && ((patch.role !== undefined && patch.role !== "admin") || patch.disabled === true)) {
    throw new ValidationError("Không thể tự bỏ quyền admin hoặc tự khóa chính mình");
  }
  await sql.begin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`select id from users where id = ${id} for update`;
    if (!u) throw new NotFoundError("Không có người dùng");
    if (patch.role !== undefined) {
      const [own] = await tx`select 1 from stalls where seller_id = ${id} and deleted_at is null`;
      const role: Role = patch.role === "admin" ? "admin" : own ? "seller" : "user";
      await tx`update users set role = ${role} where id = ${id}`;
    }
    if (patch.disabled !== undefined) await tx`update users set disabled = ${patch.disabled} where id = ${id}`;
  });
  const [row] = await sql<Row[]>`${userQuery(sql)} where u.id = ${id}`;
  return toAdminUser(row);
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run server/admin/users.test.ts`
Expected: PASS (7 test).

- [ ] **Step 5: Commit**

```bash
git add server/admin/users.ts server/admin/users.test.ts
git commit -m "Admin: tìm người dùng, cấp/bỏ admin, khóa tài khoản"
```

---

### Task 4: `requireRole`, router `/api/admin`, JSON lỗi trả 400

**Files:**
- Sửa: `server/auth.ts` (thêm `requireRole` ở cuối file), `server/api/public.ts` (`apiFallbacks`)
- Tạo: `server/test/jwt.ts`, `server/api/admin.ts`, `server/api/admin.test.ts`

- [ ] **Step 1: Thêm `requireRole` vào cuối `server/auth.ts`**

```ts
/** Sau `auth.required`: chỉ cho qua khi vai trò thuộc danh sách. */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const u = (req as Partial<AuthedRequest>).user;
    if (!u || !roles.includes(u.role)) { res.status(403).json({ error: "Không có quyền" }); return; }
    next();
  };
}
```

- [ ] **Step 2: Sửa `apiFallbacks` trong `server/api/public.ts`** để body JSON sai trả `400` thay vì `500`. Thay handler lỗi 4 tham số bằng:

```ts
  app.use("/api", (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    const e = err as { type?: string };
    if (e.type === "entity.parse.failed") { res.status(400).json({ error: "JSON không hợp lệ" }); return; }
    if (e.type === "entity.too.large") { res.status(413).json({ error: "Dữ liệu quá lớn" }); return; }
    console.error("[api] lỗi:", err);
    res.status(500).json({ error: "Lỗi máy chủ" });
  });
```

- [ ] **Step 3: Tạo `server/test/jwt.ts`** (helper ký JWT giống Supabase, dùng cho test mới)

```ts
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";

export const TEST_ISSUER = "https://test.supabase.co/auth/v1";

export interface TestSigner {
  jwks: JWTVerifyGetKey;
  /** Token Google hợp lệ 1 giờ cho sub/email đã cho. */
  token: (sub: string, email: string) => Promise<string>;
}

export async function createTestSigner(): Promise<TestSigner> {
  const kp = await generateKeyPair("ES256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "t", alg: "ES256" }] });
  const token = (sub: string, email: string) =>
    new SignJWT({ sub, email, app_metadata: { provider: "google", providers: ["google"] } })
      .setProtectedHeader({ alg: "ES256", kid: "t" })
      .setIssuer(TEST_ISSUER).setAudience("authenticated").setIssuedAt().setExpirationTime("1h")
      .sign(kp.privateKey);
  return { jwks, token };
}
```

- [ ] **Step 4: Viết test trước** – `server/api/admin.test.ts`

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { aoiSettings } from "../aoiSettings.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER, type TestSigner } from "../test/jwt.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const USER = "00000000-0000-0000-0000-0000000000b2";
let db: TestDb, server: Server, base = "", signer: TestSigner, catalog: CatalogStore;
let adminH: Record<string, string>, userH: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb();
  signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  await catalog.start();
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 7, visibleAvg: 3.5 }) });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "Content-Type": "application/json" };
  adminH = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
  userH = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

describe("/api/admin quyền truy cập", () => {
  it("không token → 401, user thường → 403", async () => {
    expect((await fetch(base + "/api/admin/stalls")).status).toBe(401);
    expect((await call("GET", "/api/admin/stalls", userH)).status).toBe(403);
  });
});

describe("/api/admin/stalls", () => {
  it("tạo → catalog cập nhật ngay; sửa; gỡ", async () => {
    const r = await call("POST", "/api/admin/stalls", adminH, { name: "SẠP MỚI", slot: 30, awningColor: 2 });
    expect(r.status).toBe(201);
    const s = await r.json();
    expect(s).toMatchObject({ code: "A16", name: "SẠP MỚI" });
    expect(catalog.current.catalog.rows).toBe(16);

    const p = await call("PATCH", `/api/admin/stalls/${s.id}`, adminH, { name: "ĐỔI TÊN" });
    expect((await p.json()).name).toBe("ĐỔI TÊN");
    expect(catalog.current.catalog.stalls[0].name).toBe("ĐỔI TÊN");

    const list = await (await call("GET", "/api/admin/stalls", adminH)).json();
    expect(list.stalls).toHaveLength(1);

    expect((await call("DELETE", `/api/admin/stalls/${s.id}`, adminH)).status).toBe(204);
    expect(catalog.current.catalog.stalls).toEqual([]);
  });

  it("400 dữ liệu sai, 404 không có sạp, 409 trùng ô, 400 JSON hỏng", async () => {
    expect((await call("POST", "/api/admin/stalls", adminH, { slot: 1 })).status).toBe(400);
    expect((await call("PATCH", "/api/admin/stalls/999999", adminH, { name: "X" })).status).toBe(404);
    await call("POST", "/api/admin/stalls", adminH, { name: "A", slot: 5 });
    const dup = await call("POST", "/api/admin/stalls", adminH, { name: "B", slot: 5 });
    expect(dup.status).toBe(409);
    expect((await dup.json()).error).toMatch(/Ô này đã có sạp/);
    const bad = await fetch(base + "/api/admin/stalls", { method: "POST", headers: adminH, body: "{" });
    expect(bad.status).toBe(400);
  });
});

describe("/api/admin/users", () => {
  it("liệt kê, cấp admin, không tự khóa mình", async () => {
    await call("GET", "/api/admin/stalls", userH); // tạo user khach@x.vn
    const list = await (await call("GET", "/api/admin/users?q=khach", adminH)).json();
    expect(list.users.map((u: { email: string }) => u.email)).toEqual(["khach@x.vn"]);
    const up = await call("PATCH", `/api/admin/users/${USER}`, adminH, { role: "admin" });
    expect((await up.json()).role).toBe("admin");
    await call("PATCH", `/api/admin/users/${USER}`, adminH, { role: "user" });
    expect((await call("PATCH", `/api/admin/users/${ADMIN}`, adminH, { disabled: true })).status).toBe(400);
    expect((await call("PATCH", "/api/admin/users/abc", adminH, { disabled: true })).status).toBe(400);
  });
});

describe("/api/admin/aoi", () => {
  it("đọc và đổi cấu hình AOI", async () => {
    const g = await (await call("GET", "/api/admin/aoi", adminH)).json();
    expect(g).toMatchObject({ online: 7, visibleAvg: 3.5, settings: { enabled: aoiSettings.enabled } });
    const p = await call("POST", "/api/admin/aoi", adminH, { enabled: false, max: 60 });
    expect((await p.json()).settings).toMatchObject({ enabled: false, max: 60 });
    expect(aoiSettings.enabled).toBe(false);
    expect((await call("POST", "/api/admin/aoi", adminH, { max: 9999 })).status).toBe(400);
    await call("POST", "/api/admin/aoi", adminH, { enabled: true, max: 30 });
  });
});
```

- [ ] **Step 5: Chạy, phải thất bại**

Run: `npx vitest run server/api/admin.test.ts`
Expected: FAIL vì không tìm thấy `./admin.ts`.

- [ ] **Step 6: Tạo `server/api/admin.ts`**

```ts
import express, { type Application, type NextFunction, type Request, type Response } from "express";
import type { AoiStatus } from "../../shared/admin.ts";
import { requireRole, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "../aoiSettings.ts";
import { createStall, deleteStall, listStalls, updateStall } from "../admin/stalls.ts";
import { listUsers, updateUser } from "../admin/users.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { parseId, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "../validate.ts";

export interface AdminDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** Số người online và số người mỗi người thấy trung bình (từ room) */
  stats: () => Promise<{ online: number; visibleAvg: number }>;
}

type Handler = (req: Request, res: Response) => Promise<void>;

/** Bọc handler: lỗi nghiệp vụ → 400/404/409, còn lại → apiFallbacks (500). */
const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof ValidationError) res.status(400).json({ error: e.message });
    else if (e instanceof NotFoundError) res.status(404).json({ error: e.message });
    else if (e instanceof ConflictError) res.status(409).json({ error: e.message });
    else next(e);
  }
};

export function adminApiRoutes(app: Application, d: AdminDeps) {
  const r = express.Router();
  r.use(d.auth.required, requireRole("admin"), express.json({ limit: "16kb" }));

  /** Ghi xong thì nạp lại catalog trước khi trả lời → client tải /api/stalls thấy ngay. */
  const changed = () => d.catalog.reload();

  const aoiStatus = async (): Promise<AoiStatus> => {
    const s = await d.stats();
    return { settings: { ...aoiSettings }, limits: AOI_LIMITS, online: s.online, visibleAvg: Math.round(s.visibleAvg * 10) / 10 };
  };

  r.get("/stalls", handle(async (_req, res) => { res.json({ stalls: await listStalls(d.sql) }); }));
  r.post("/stalls", handle(async (req, res) => {
    const input = parseStallInput(req.body, "create");
    const s = await createStall(d.sql, { ...input, name: input.name! });
    await changed();
    res.status(201).json(s);
  }));
  r.patch("/stalls/:id", handle(async (req, res) => {
    const s = await updateStall(d.sql, parseId(String(req.params.id)), parseStallInput(req.body, "update"));
    await changed();
    res.json(s);
  }));
  r.delete("/stalls/:id", handle(async (req, res) => {
    await deleteStall(d.sql, parseId(String(req.params.id)));
    await changed();
    res.status(204).end();
  }));

  r.get("/users", handle(async (req, res) => {
    res.json({ users: await listUsers(d.sql, String(req.query.q ?? "").slice(0, 100)) });
  }));
  r.patch("/users/:id", handle(async (req, res) => {
    const actor = (req as AuthedRequest).user.id;
    res.json(await updateUser(d.sql, actor, parseUuid(String(req.params.id)), parseUserPatch(req.body)));
  }));

  r.get("/aoi", handle(async (_req, res) => { res.json(await aoiStatus()); }));
  r.post("/aoi", handle(async (req, res) => {
    const result = updateAoiSettings(req.body);
    if (!result.ok) throw new ValidationError(result.error);
    console.log(`[admin] AOI → ${JSON.stringify(result.settings)}`);
    res.json(await aoiStatus());
  }));

  app.use("/api/admin", r);
}
```

- [ ] **Step 7: Chạy, phải qua; chạy toàn bộ test**

Run: `npx vitest run server/api/admin.test.ts && npx vitest run`
Expected: admin.test PASS (5 test); toàn bộ PASS.

- [ ] **Step 8: Commit**

```bash
git add server/auth.ts server/api/public.ts server/test/jwt.ts server/api/admin.ts server/api/admin.test.ts
git commit -m "API /api/admin: sạp, người dùng, AOI (chỉ admin); JSON hỏng trả 400"
```

---

### Task 5: Báo cho phòng chơi khi catalog đổi; gắn router; xóa trang `ADMIN_TOKEN`

**Files:**
- Sửa: `server/world.ts`, `server/MarketRoom.ts`, `server/index.ts`, `render.yaml`
- Tạo: `server/world.test.ts`
- Xóa: `server/admin.ts`

- [ ] **Step 1: Viết test trước** – `server/world.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { catalogChanged, onCatalogChanged, setRows, world } from "./world.ts";

describe("world", () => {
  it("setRows cập nhật bounds tại chỗ", () => {
    const ref = world.bounds;
    setRows(16);
    expect(world.bounds).toBe(ref);
    expect(world.bounds.maxZ).toBeCloseTo(15 * 6.5 + 6);
    setRows(12);
  });
  it("onCatalogChanged nhận sự kiện, hủy đăng ký được", () => {
    let n = 0;
    const off = onCatalogChanged(() => n++);
    catalogChanged();
    off();
    catalogChanged();
    expect(n).toBe(1);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/world.test.ts`
Expected: FAIL vì `catalogChanged` chưa được export.

- [ ] **Step 3: Thêm vào cuối `server/world.ts`**

```ts
const catalogListeners = new Set<() => void>();

/** Room đăng ký để được báo khi catalog (sạp) đổi. Trả về hàm hủy đăng ký. */
export function onCatalogChanged(fn: () => void): () => void {
  catalogListeners.add(fn);
  return () => { catalogListeners.delete(fn); };
}

export function catalogChanged() {
  for (const fn of catalogListeners) fn();
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run server/world.test.ts`
Expected: PASS (2 test).

- [ ] **Step 5: `server/MarketRoom.ts`.** Đổi import `world` thành:

```ts
import { onCatalogChanged, world } from "./world.ts";
```

Thêm field vào class, ngay dưới `private visible = …`:

```ts
  /** Hủy đăng ký sự kiện catalog khi room đóng. */
  private offCatalog: (() => void) | null = null;
```

Thêm vào `onCreate()`, ngay sau dòng `this.clock.setInterval(...)`:

```ts
    // Admin sửa sạp → báo mọi người tải lại /api/stalls (message nhỏ, không đưa sạp vào schema).
    this.offCatalog = onCatalogChanged(() => this.broadcast("catalog", 1));
```

Thêm method mới ngay sau `onLeave(...)`:

```ts
  onDispose() {
    this.offCatalog?.();
  }
```

- [ ] **Step 6: `server/index.ts`.**

Bỏ dòng `import { adminRoutes } from "./admin.ts";`, rồi thêm:

```ts
import { adminApiRoutes } from "./api/admin.ts";
```

Đổi `import { setRows } from "./world.ts";` thành:

```ts
import { catalogChanged, setRows } from "./world.ts";
```

Thay dòng `catalog.onChange((c) => setRows(c.rows));` bằng:

```ts
// Chỉ báo room khi nội dung thật sự đổi (reload định kỳ/sau lỗi không gây tải lại hàng loạt).
let lastEtag = catalog.current.etag;
catalog.onChange((c) => {
  setRows(c.rows);
  if (catalog.current.etag !== lastEtag) { lastEtag = catalog.current.etag; catalogChanged(); }
});
```

Trong `express: (app) => { … }`, thay hai dòng comment `// Trang admin: bật/tắt AOI…` và `adminRoutes(app);` bằng:

```ts
    if (auth && sql) {
      adminApiRoutes(app, {
        auth, sql, catalog,
        stats: async () => ({ online: await ccu(), visibleAvg: roomStats.aoiVisibleAvg }),
      });
    } else {
      app.use("/api/admin", (_req, res) => { res.status(503).json({ error: "Admin cần DATABASE_URL và SUPABASE_URL" }); });
    }
```

- [ ] **Step 7: Xóa trang cũ và `ADMIN_TOKEN`**

```bash
git rm server/admin.ts
```

Trong `render.yaml`, xóa ba dòng liên quan `ADMIN_TOKEN`: dòng comment `# Mật khẩu trang /admin…`, dòng `- key: ADMIN_TOKEN` và dòng `generateValue: true`.

- [ ] **Step 8: Kiểm tra**

Run: `npm run typecheck && npx vitest run && grep -rn "ADMIN_TOKEN\|adminRoutes" server render.yaml`
Expected: typecheck sạch, test PASS, `grep` không in gì.

- [ ] **Step 9: Commit**

```bash
git add server/world.ts server/world.test.ts server/MarketRoom.ts server/index.ts render.yaml
git commit -m "Báo phòng chơi khi catalog đổi; gắn /api/admin; bỏ trang AOI dùng ADMIN_TOKEN"
```

---

### Task 6: Client dựng lại chợ khi catalog đổi; nút Admin trên HUD

**Files:** Sửa `client/src/scene.ts`, `client/src/api.ts`, `client/src/main.ts`, `client/index.html`

- [ ] **Step 1: `scene.ts`: gom cảnh vào một `Group`.**
  - Thêm `root: THREE.Group;` vào `interface MarketScene`.
  - Trong `buildMarket`, ngay sau dòng `const decor: THREE.Object3D[] = [];`, thêm:

```ts
  const root = new THREE.Group();
  scene.add(root);
```

  - Trong thân `buildMarket`, đổi **mọi** `scene.add(` thành `root.add(` (ground, vạch, các InstancedMesh qua hàm `add`, biển tên, cổng, hai đèn). **Giữ nguyên** `scene.background = …` và `scene.fog = …`.
  - Đổi `return { decor, slots };` thành `return { decor, slots, root };`.
  - Thêm hàm sau ngay dưới `buildMarket`:

```ts
/** Gỡ cảnh chợ cũ khỏi scene và giải phóng GPU (geometry, material, texture). */
export function disposeMarket(scene: THREE.Scene, m: MarketScene): void {
  scene.remove(m.root);
  m.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}
```

Kiểm tra: `grep -n "scene.add" client/src/scene.ts` chỉ còn đúng một dòng, là `scene.add(root);`.

- [ ] **Step 2: `api.ts`: chấp nhận 204.** Trong `api()`, ngay trước `return res.json() as Promise<T>;`, thêm:

```ts
  if (res.status === 204) return undefined as T;
```

- [ ] **Step 3: `main.ts`: biến cảnh có thể thay.**
  - Import thêm `disposeMarket` từ `./scene.ts`.
  - Đổi khối khởi tạo thành:

```ts
let catalog = await loadCatalog();
let catalogJson = JSON.stringify(catalog);
let bounds = boundsForRows(catalog.rows);
let market = await buildMarket(scene, catalog);
```

- [ ] **Step 4: `main.ts`: hàm tải lại catalog.** Thêm ngay dưới dòng `applyQuality();` (gọi ngay sau khi tạo `bubbles`):

```ts
// ---------- Catalog đổi (admin sửa sạp) → dựng lại chợ ----------
let catalogTimer = 0;
/** Trễ ngẫu nhiên 0.4–1s để hàng trăm người không cùng gọi /api/stalls một lúc. */
function scheduleCatalogReload() {
  clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(() => { void reloadCatalog(); }, 400 + Math.random() * 600);
}
async function reloadCatalog() {
  const next = await loadCatalog();
  const json = JSON.stringify(next);
  if (json === catalogJson) return;
  const old = market;
  market = await buildMarket(scene, next);
  disposeMarket(scene, old);
  catalog = next;
  catalogJson = json;
  bounds = boundsForRows(next.rows);
  applyQuality();
  lastWhere = "";
}
```

> Nếu typecheck báo `lastWhere` hoặc `catalog` không dùng/không tồn tại, xử lý tối thiểu: chuyển khai báo `let lastWhere` lên trên, hoặc bỏ biến `catalog` nếu không còn chỗ nào đọc nó.

- [ ] **Step 5: `main.ts`: nghe message và tải lại khi vào lại phòng.** Trong `join()`:
  - Ngay sau dòng `room.onMessage("pong", …)`, thêm:

```ts
  room.onMessage("catalog", () => scheduleCatalogReload());
```

  - Ngay sau dòng `joined = true;`, thêm:

```ts
  // Vào lại phòng (server khởi động lại): sạp có thể đã đổi trong lúc mất kết nối.
  if (opts.x !== undefined) scheduleCatalogReload();
```

- [ ] **Step 6: Nút Admin.**

Trong `client/index.html`, bên trong `<span class="user-box hidden" id="userBox">`, thêm ngay trước nút `logoutBtn`:

```html
        <a class="outfit-btn hidden" id="adminLink" href="/admin/">Admin</a>
```

Trong `renderAuth()` của `main.ts`, thêm ngay sau dòng gán `$("userName").textContent`:

```ts
  $("adminLink").classList.toggle("hidden", meInfo?.role !== "admin");
```

- [ ] **Step 7: Kiểm tra**

Run: `npm run typecheck && npm run build && npx vitest run`
Expected: tất cả sạch hoặc PASS.

- [ ] **Step 8: Commit**

```bash
git add client/src/scene.ts client/src/api.ts client/src/main.ts client/index.html
git commit -m "Client: dựng lại chợ khi admin sửa sạp (message catalog), nút Admin trên HUD"
```

---

### Task 7: Trang Admin (Preact + htm)

**Files:**
- Sửa: `package.json` (thêm `preact`, `htm`), `client/vite.config.ts`
- Tạo: `client/admin/index.html`, `client/src/admin/html.ts`, `client/src/admin/main.ts`, `client/src/admin/app.ts`, `client/src/admin/stalls.ts`, `client/src/admin/users.ts`, `client/src/admin/settings.ts`, `client/src/admin/admin.css`

- [ ] **Step 1: Cài package**

```bash
npm i preact htm
```

- [ ] **Step 2: Build nhiều trang** – `client/vite.config.ts`. Thêm import ở đầu file:

```ts
import { fileURLToPath } from "node:url";
```

Thay khối `build: { … }` bằng:

```ts
  build: {
    outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        admin: fileURLToPath(new URL("./admin/index.html", import.meta.url)),
      },
    },
  },
```

- [ ] **Step 3: `client/admin/index.html`**

```html
<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Quản trị Chợ 3D</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@500;600;700&display=swap" rel="stylesheet">
</head>
<body>
  <div id="root"></div>
  <script type="module" src="../src/admin/main.ts"></script>
</body>
</html>
```

- [ ] **Step 4: `client/src/admin/html.ts`**

```ts
import { h } from "preact";
import htm from "htm";

/** JSX-like bằng tagged template, không cần cấu hình JSX cho Vite. */
export const html = htm.bind(h);

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;
export const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
```

- [ ] **Step 5: `client/src/admin/main.ts`**

```ts
import { render } from "preact";
import { html } from "./html.ts";
import { App } from "./app.ts";
import { getConfig } from "../api.ts";
import { initAuth } from "../auth.ts";
import "./admin.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[admin] Khởi tạo đăng nhập lỗi:", e); }
render(html`<${App} />`, document.getElementById("root")!);
```

- [ ] **Step 6: `client/src/admin/app.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { html } from "./html.ts";
import { getMe } from "../api.ts";
import { authEnabled, onAuthChange, signInWithGoogle, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import { StallsTab } from "./stalls.ts";
import { UsersTab } from "./users.ts";
import { SettingsTab } from "./settings.ts";

type Tab = "stalls" | "users" | "settings";
const TABS: [Tab, string][] = [["stalls", "Sạp"], ["users", "Người dùng"], ["settings", "Cài đặt"]];

export function App() {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("stalls");

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  const logout = async () => { await signOut(); setMe(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản trị chợ 3D</h1><p>Server chưa cấu hình đăng nhập (SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <button class="primary" onClick=${() => { void signInWithGoogle(); }}>Đăng nhập Google</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (me.role !== "admin") {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <p>Tài khoản <b>${me.email}</b> không có quyền admin.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }
  return html`
    <header class="top">
      <b class="brand">Quản trị chợ 3D</b>
      <nav>${TABS.map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => setTab(id)}>${label}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    <main>
      ${tab === "stalls" ? html`<${StallsTab} />` : tab === "users" ? html`<${UsersTab} meId=${me.id} />` : html`<${SettingsTab} />`}
    </main>`;
}
```

- [ ] **Step 7: `client/src/admin/stalls.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, hex, html, val } from "./html.ts";
import { api } from "../api.ts";
import { AWNING_COLORS } from "../../../shared/config.ts";
import { rowsFor, slotPosition } from "../../../shared/catalog.ts";
import { MAX_SLOT, STALL_NAME_MAX, type AdminStall } from "../../../shared/admin.ts";

interface Draft { id: number | null; slot: number; name: string; awningColor: number; sellerEmail: string }

const newDraft = (slot: number): Draft => ({ id: null, slot, name: "", awningColor: 0, sellerEmail: "" });

function StallForm(p: {
  draft: Draft; slots: number[]; busy: boolean;
  onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void;
}) {
  const d = p.draft;
  const set = (x: Partial<Draft>) => p.onChange({ ...d, ...x });
  return html`
    <form class="card" onSubmit=${(e: Event) => { e.preventDefault(); p.onSave(); }}>
      <h3>${d.id === null ? "Tạo sạp" : "Sửa sạp"}</h3>
      <label>Ô
        <select value=${d.slot} onChange=${(e: Event) => set({ slot: Number(val(e)) })}>
          ${p.slots.map((i) => html`<option value=${i}>${slotPosition(i).code}</option>`)}
        </select>
      </label>
      <label>Tên sạp
        <input required maxLength=${STALL_NAME_MAX} value=${d.name} onInput=${(e: Event) => set({ name: val(e) })} />
      </label>
      <div class="field">Màu mái
        <div class="colors">
          ${AWNING_COLORS.map((c, i) => html`<button type="button" aria-label=${"Màu " + (i + 1)}
            class=${"sw" + (i === d.awningColor ? " on" : "")} style=${{ background: hex(c) }}
            onClick=${() => set({ awningColor: i })}></button>`)}
        </div>
      </div>
      <label>Email Google của người bán <small class="muted">(để trống nếu chưa có)</small>
        <input type="email" value=${d.sellerEmail} onInput=${(e: Event) => set({ sellerEmail: val(e) })} />
      </label>
      <div class="row">
        <button class="primary" disabled=${p.busy}>${p.busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" onClick=${p.onCancel}>Hủy</button>
      </div>
    </form>`;
}

export function StallsTab() {
  const [stalls, setStalls] = useState<AdminStall[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setStalls((await api<{ stalls: AdminStall[] }>("/api/admin/stalls")).stalls); setErr(""); }
    catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, []);

  if (!stalls) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;

  const bySlot = new Map(stalls.map((s) => [s.slot, s]));
  const rows = rowsFor(stalls.reduce((m, s) => Math.max(m, s.slot), -1));
  const slots = Array.from({ length: rows * 2 }, (_, i) => i);
  const free = slots.filter((i) => !bySlot.has(i));
  // Thêm 2 ô của hàng kế tiếp để dãy có thể dài ra.
  for (const i of [rows * 2, rows * 2 + 1]) if (i <= MAX_SLOT) free.push(i);

  const save = async () => {
    if (!draft) return;
    setBusy(true); setErr("");
    const body = JSON.stringify({
      slot: draft.slot, name: draft.name, awningColor: draft.awningColor,
      sellerEmail: draft.sellerEmail.trim() || null,
    });
    try {
      if (draft.id === null) await api("/api/admin/stalls", { method: "POST", body });
      else await api(`/api/admin/stalls/${draft.id}`, { method: "PATCH", body });
      setDraft(null);
      await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const remove = async (s: AdminStall) => {
    if (!confirm(`Gỡ sạp "${s.name}" (${s.code})? Ô sẽ thành "Cho thuê", người bán mất quyền quản lý sạp.`)) return;
    try { await api(`/api/admin/stalls/${s.id}`, { method: "DELETE" }); await load(); }
    catch (e) { setErr(errMsg(e)); }
  };

  const edit = (s: AdminStall) => setDraft({
    id: s.id, slot: s.slot, name: s.name, awningColor: s.awningColor, sellerEmail: s.sellerEmail ?? "",
  });

  return html`
    <div class="bar">
      <span><b>${stalls.length}</b> sạp · ${rows} hàng</span>
      <span class="grow"></span>
      <button class="primary" disabled=${free.length === 0} onClick=${() => setDraft(newDraft(free[0]))}>+ Thêm sạp</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${draft && html`<${StallForm} draft=${draft} busy=${busy}
      slots=${draft.id === null ? free : [draft.slot, ...free].sort((a, b) => a - b)}
      onChange=${setDraft} onSave=${save} onCancel=${() => setDraft(null)} />`}
    <table>
      <thead><tr><th>Ô</th><th>Tên sạp</th><th>Mái</th><th>Người bán</th><th></th></tr></thead>
      <tbody>
        ${slots.map((i) => {
          const s = bySlot.get(i);
          const code = slotPosition(i).code;
          if (!s) {
            return html`<tr key=${i} class="vacant">
              <td>${code}</td><td colspan="3"><i class="muted">Cho thuê</i></td>
              <td class="act"><button onClick=${() => setDraft(newDraft(i))}>Tạo sạp</button></td>
            </tr>`;
          }
          return html`<tr key=${i}>
            <td>${code}</td>
            <td>${s.name}</td>
            <td><span class="sw" style=${{ background: hex(AWNING_COLORS[s.awningColor]) }}></span></td>
            <td>${s.sellerEmail
              ? html`${s.sellerName ?? html`<i class="muted">chưa đăng nhập</i>`}<br /><small class="muted">${s.sellerEmail}</small>`
              : html`<i class="muted">—</i>`}</td>
            <td class="act">
              <button onClick=${() => edit(s)}>Sửa</button>
              <button class="danger" onClick=${() => { void remove(s); }}>Gỡ</button>
            </td>
          </tr>`;
        })}
      </tbody>
    </table>`;
}
```

- [ ] **Step 8: `client/src/admin/users.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AdminUser } from "../../../shared/admin.ts";

const ROLE_LABEL = { user: "Người dùng", seller: "Người bán", admin: "Admin" } as const;

export function UsersTab(p: { meId: string }) {
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState("");

  const load = async (query: string) => {
    try {
      setUsers((await api<{ users: AdminUser[] }>(`/api/admin/users?q=${encodeURIComponent(query)}`)).users);
      setErr("");
    } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(""); }, []);

  const patch = async (u: AdminUser, body: { role?: "user" | "admin"; disabled?: boolean }) => {
    try { await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify(body) }); await load(q); }
    catch (e) { setErr(errMsg(e)); }
  };

  return html`
    <form class="bar" onSubmit=${(e: Event) => { e.preventDefault(); void load(q); }}>
      <input placeholder="Tìm theo email hoặc tên" value=${q} onInput=${(e: Event) => setQ(val(e))} />
      <button>Tìm</button>
    </form>
    ${err && html`<p class="err">${err}</p>`}
    ${!users ? html`<p class="muted">Đang tải…</p>` : html`
      <table>
        <thead><tr><th>Người dùng</th><th>Vai trò</th><th>Sạp</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>
          ${users.map((u) => html`<tr key=${u.id} class=${u.disabled ? "vacant" : ""}>
            <td>${u.displayName}<br /><small class="muted">${u.email}</small></td>
            <td>${ROLE_LABEL[u.role]}</td>
            <td>${u.stallCode ?? "—"}</td>
            <td>${u.disabled ? "Đã khóa" : "Hoạt động"}</td>
            <td class="act">${u.id === p.meId ? html`<i class="muted">Bạn</i>` : html`
              <button onClick=${() => { void patch(u, { role: u.role === "admin" ? "user" : "admin" }); }}>
                ${u.role === "admin" ? "Bỏ admin" : "Cho làm admin"}</button>
              <button class="danger" onClick=${() => { void patch(u, { disabled: !u.disabled }); }}>
                ${u.disabled ? "Mở khóa" : "Khóa"}</button>`}
            </td>
          </tr>`)}
        </tbody>
      </table>
      ${users.length === 50 && html`<p class="muted"><small>Hiện 50 người mới nhất — tìm để thu hẹp.</small></p>`}`}
    <p class="muted"><small>
      Vai trò "Người bán" do việc gán sạp quyết định (tab Sạp). Email trong biến môi trường ADMIN_EMAILS
      luôn được cấp lại quyền admin khi đăng nhập.
    </small></p>`;
}
```

- [ ] **Step 9: `client/src/admin/settings.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AoiStatus } from "../../../shared/admin.ts";

export function SettingsTab() {
  const [st, setSt] = useState<AoiStatus | null>(null);
  const [form, setForm] = useState<AoiStatus["settings"] | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = async (resetForm: boolean) => {
    try {
      const s = await api<AoiStatus>("/api/admin/aoi");
      setSt(s);
      if (resetForm) setForm(s.settings);
    } catch (e) { setMsg({ text: errMsg(e), ok: false }); }
  };
  useEffect(() => {
    void load(true);
    const t = setInterval(() => { void load(false); }, 5000); // số liệu online cập nhật mỗi 5 giây
    return () => clearInterval(t);
  }, []);

  if (!st || !form) return html`<p class="muted">${msg?.text ?? "Đang tải…"}</p>`;

  const save = async (e: Event) => {
    e.preventDefault();
    try {
      const s = await api<AoiStatus>("/api/admin/aoi", { method: "POST", body: JSON.stringify(form) });
      setSt(s); setForm(s.settings);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN"), ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>AOI – tầm nhìn</h3>
      <label class="check">
        <input type="checkbox" checked=${form.enabled}
          onChange=${(e: Event) => setForm({ ...form, enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Bật AOI — mỗi người chỉ nhận dữ liệu của người ở gần
      </label>
      <p class="muted"><small>Tắt: ai cũng thấy cả chợ, nhưng băng thông tăng theo số người² (100 người ≈ 4× so với bật).</small></p>
      <label>Số người tối đa mỗi người thấy
        <input type="number" step="1" min=${st.limits.max.min} max=${st.limits.max.max} value=${form.max}
          onInput=${(e: Event) => setForm({ ...form, max: Number(val(e)) })} />
      </label>
      <label>Bán kính tầm nhìn (m)
        <input type="number" step="1" min=${st.limits.radius.min} max=${st.limits.radius.max} value=${form.radius}
          onInput=${(e: Event) => setForm({ ...form, radius: Number(val(e)) })} />
      </label>
      <div class="row"><button class="primary">Lưu</button></div>
      <p class="muted"><small>Có hiệu lực sau ≤ 0.25 giây. Chỉ lưu trong RAM: server khởi động lại sẽ về giá trị biến môi trường AOI_*.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>
    <p>Đang online: <b>${st.online}</b> · Mỗi người thấy trung bình: <b>${st.visibleAvg}</b> người</p>`;
}
```

- [ ] **Step 10: `client/src/admin/admin.css`**

```css
:root { --bg: #f6f5f2; --panel: #fff; --line: #dcdcd6; --text: #222; --muted: #6b6b66; --accent: #2f7de1; --danger: #c0392b; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 "Be Vietnam Pro", system-ui, sans-serif; }
a { color: var(--accent); }
button, input, select { font: inherit; }
button { padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: pointer; }
button:hover:not(:disabled) { border-color: var(--accent); }
button:disabled { opacity: .5; cursor: default; }
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
button.danger { color: var(--danger); }
input, select { padding: 6px 8px; border: 1px solid var(--line); border-radius: 8px; background: #fff; width: 100%; }
input[type=checkbox] { width: auto; }
.top { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: var(--panel); border-bottom: 1px solid var(--line); flex-wrap: wrap; }
.top nav { display: flex; gap: 4px; }
.top nav button.on { background: var(--text); color: #fff; border-color: var(--text); }
.brand { font-weight: 700; }
.grow { flex: 1; }
main { max-width: 960px; margin: 0 auto; padding: 16px; }
main.center { max-width: 420px; margin-top: 12vh; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
.bar { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; }
.bar input { max-width: 320px; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin-bottom: 16px; max-width: 520px; }
.card h3 { margin: 0 0 8px; }
label, .field { display: block; margin: 8px 0; }
label.check { display: flex; gap: 8px; align-items: center; }
.row { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
.colors { display: flex; gap: 6px; margin-top: 4px; }
.sw { display: inline-block; width: 26px; height: 26px; padding: 0; border-radius: 6px; border: 2px solid transparent; vertical-align: middle; }
.sw.on { border-color: var(--text); }
table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; }
th { font-size: 13px; color: var(--muted); font-weight: 600; }
tr.vacant td { background: #fafaf7; }
td.act { white-space: nowrap; text-align: right; }
td.act button + button { margin-left: 6px; }
.muted { color: var(--muted); }
.err { color: var(--danger); }
.ok { color: #1b7d3a; }
@media (max-width: 640px) {
  th:nth-child(3), td:nth-child(3) { display: none; }
  td.act { white-space: normal; }
  td.act button { margin: 2px 0; }
}
```

- [ ] **Step 11: Kiểm tra**

Run: `npm run typecheck && npm run build && ls client/dist/admin/index.html`
Expected: sạch; build có `client/dist/admin/index.html`.

> Nếu typecheck báo lỗi kiểu ở chỗ `htm.bind(h)` hoặc `render(html\`…\`)`, ép kiểu tối thiểu `as any` **chỉ ở đúng chỗ đó**, kèm comment lý do.

- [ ] **Step 12: Commit**

```bash
git add package.json package-lock.json client/vite.config.ts client/admin client/src/admin
git commit -m "Trang /admin (Preact + htm): tab Sạp, Người dùng, Cài đặt AOI"
```

---

### Task 8: Kiểm tra tổng thể và tài liệu

**Files:** Sửa `README.md`

- [ ] **Step 1: Toàn bộ test, typecheck, build**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: PASS và sạch.

- [ ] **Step 2: Trình duyệt (chưa có Supabase)**
  - Chạy `DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run dev`.
  - Mở `http://localhost:5173/admin/`: trang hiện "Server chưa cấu hình đăng nhập (SUPABASE_URL)", không có lỗi trong console.
  - Mở `http://localhost:5173/?name=T`: chợ chạy như trước, nút Admin bị ẩn.
  - `curl -s localhost:2567/api/admin/stalls` trả `503` dạng JSON.

- [ ] **Step 3: Dựng lại chợ không cần tải lại trang.** Khi trang chợ đang mở:
  - Thêm sạp bằng SQL: `docker exec market3d-pg psql -U postgres -c "insert into stalls (slot, name) values (31, 'SẠP TEST LIVE')"`.
  - Khởi động lại riêng server game (giữ Vite chạy). Client tự vào lại phòng, `scheduleCatalogReload` chạy, và ô B16 hiện "SẠP TEST LIVE" mà không cần tải lại trang. Kiểm tra bằng ảnh chụp hoặc `document.getElementById("where")` khi đi tới cuối dãy.
  - Xóa sạp test: `docker exec market3d-pg psql -U postgres -c "delete from stalls where name = 'SẠP TEST LIVE'"`.

- [ ] **Step 4: README.** Thay toàn bộ mục `### Trang admin: bật/tắt AOI` (từ dòng tiêu đề tới trước `**Thử local giống hệt Render:**`) bằng:

```markdown
### Trang quản trị `/admin/`

Đăng nhập Google bằng email có quyền admin (email trong `ADMIN_EMAILS`, hoặc được admin khác cấp quyền). Gồm các tab:

- **Sạp:** tạo sạp ở ô trống hoặc ô mới (dãy tự dài ra, tối đa 64 hàng); đặt tên, màu mái và email Google của người bán. Có thể sửa hoặc gỡ sạp. Người đang ở trong chợ thấy thay đổi sau khoảng 1 giây mà không phải tải lại trang.
- **Người dùng:** tìm theo email hoặc tên; cấp hoặc bỏ quyền admin; khóa tài khoản.
- **Cài đặt:** bật hoặc tắt AOI, chỉnh số người tối đa và bán kính tầm nhìn. Có hiệu lực ngay nhưng chỉ lưu trong RAM; giá trị mặc định lúc khởi động lấy từ `AOI_ENABLED`, `AOI_MAX`, `AOI_RADIUS`.

**Tắt AOI tốn bao nhiêu?** Mỗi người nhận dữ liệu của tất cả người còn lại, nên tổng băng thông tăng theo **số người²**. Đo với 60 bot: bật AOI thì mỗi người thấy khoảng 29 người, nhận 1.8 KB/s; tắt AOI thì thấy 59 người, nhận khoảng 3.0 KB/s. Với 100 người, ước tính khoảng 5–6 KB/s mỗi người, tức 2–2.5 GB/giờ. Cách ở giữa: giữ AOI bật nhưng tăng số người (ví dụ 60) và bán kính (ví dụ 45 m).
```

Trong phần "Cấu trúc" của README:
- Xóa dòng `admin.ts           trang /admin + API /admin/aoi (cần ADMIN_TOKEN)`.
- Thêm `admin/ (stalls.ts, users.ts) hàm DB cho trang quản trị`, `api/admin.ts /api/admin/* (chỉ admin)`, `validate.ts kiểm tra dữ liệu đầu vào`, `client/admin/ + src/admin/ trang /admin (Preact + htm)`.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "README: trang quản trị /admin, bỏ ADMIN_TOKEN"
```

---

## Tự rà soát (đã làm khi viết)

- Phủ spec bước 2: API admin (sạp, người dùng, AOI) là Task 1–4. Message `catalog` và dựng lại chợ là Task 5–6. Trang `/admin` với 3 tab là Task 7. Nút Admin là Task 6. Bỏ `ADMIN_TOKEN` là Task 5 và 8. Duyệt banner và ngắt kết nối người bán cũ được ghi rõ là để sang bước sau.
- Lỗi nhỏ còn lại từ review bước 1 (vùng đi không đồng bộ khi số hàng đổi) được giải quyết ở Task 6: khi có `catalog` hoặc vào lại phòng thì `bounds` được tính lại.
- Tên dùng nhất quán: `AdminStall`, `AdminUser`, `AoiStatus`, `parseStallInput`, `createStall`, `updateStall`, `deleteStall`, `listStalls`, `listUsers`, `updateUser`, `adminApiRoutes`, `onCatalogChanged`, `catalogChanged`, `disposeMarket`, `scheduleCatalogReload`.
