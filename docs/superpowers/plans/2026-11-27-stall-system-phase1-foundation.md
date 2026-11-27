# Hệ thống sạp – Bước 1: Nền (Supabase, đăng nhập Google, sạp từ DB) – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chợ 3D dựng sạp từ Postgres (Supabase) thay vì hằng số trong code. Người dùng đăng nhập được bằng Google. Server biết mỗi người là `user`, `seller` hay `admin`.

**Architecture:** Server Express/Colyseus hiện có thêm một lớp DB (`postgres` driver và migration SQL), kiểm tra JWT Supabase qua JWKS (`jose`), một catalog cache trong RAM và các API công khai `/api/*`. Client gọi `/api/config` để lấy thông tin Supabase, dùng `supabase-js` chỉ để đăng nhập Google, rồi gọi `/api/stalls` để dựng cảnh. Thiếu DB thì server vẫn chạy và mọi ô hiện "Cho thuê".

**Tech Stack:** Node 22, TypeScript, Express 5, Colyseus 0.18, Three.js, `postgres` (porsager), `jose`, `@supabase/supabase-js`, `vitest`, Postgres 16 trong Docker để test.

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md`, các mục 3, 4, 5, 6 (phần công khai), 7 (dựng sạp, nút đăng nhập) và 12 (bước 1).

**Ngoài phạm vi kế hoạch này:** trang Admin (bước 2, gồm chuyển cài đặt AOI vào tab Cài đặt), trang người bán, upload ảnh, popup, presence, banner. Nút **Admin** và **Quản lý sạp** trên HUD được thêm ở bước 2 và 3, cùng lúc với trang tương ứng.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `shared/config.ts` | Sửa | Thêm `boundsForRows`; bỏ `STALLS`, `StallDef`, `STALL_NAMES` |
| `shared/catalog.ts` | Tạo | Kiểu dữ liệu catalog, `CATEGORIES`, công thức ô → vị trí, `rowsFor` |
| `shared/catalog.test.ts` | Tạo | Test công thức ô |
| `server/env.ts` | Tạo | Đọc biến môi trường |
| `server/db/index.ts` | Tạo | Kết nối Postgres, chạy migration |
| `server/db/migrations/001_init.sql` | Tạo | Bảng `users`, `stalls`, `products` |
| `server/db/migrate.test.ts` | Tạo | Test migration |
| `server/db/seed.ts` | Tạo | Tạo 24 sạp mẫu cho dev |
| `server/test/db.ts` | Tạo | Tạo schema Postgres riêng cho từng file test |
| `server/catalog.ts` | Tạo | Đọc catalog và chi tiết sạp từ DB; `CatalogStore` có cache, ETag, tự thử lại |
| `server/catalog.test.ts` | Tạo | Test catalog |
| `server/auth.ts` | Tạo | Kiểm tra JWT, tạo/cập nhật `users`, nối `seller_email`, middleware |
| `server/auth.test.ts` | Tạo | Test auth bằng khóa ký giả |
| `server/api/public.ts` | Tạo | `/api/config`, `/api/me`, `/api/stalls`, `/api/stalls/:id` |
| `server/api/public.test.ts` | Tạo | Test API qua HTTP thật |
| `server/world.ts` | Tạo | `world.bounds` dùng chung cho MarketRoom, cập nhật theo catalog |
| `server/MarketRoom.ts` | Sửa | Dùng `world.bounds` thay `BOUNDS` |
| `server/index.ts` | Sửa | Nối DB, catalog, auth, API; `/healthz` kiểm tra DB |
| `client/vite.config.ts` | Sửa | Proxy `/api` sang server khi dev |
| `client/src/api.ts` | Tạo | `fetch` kèm token, `getConfig`, `getMe`, `loadCatalog` (fallback localStorage) |
| `client/src/auth.ts` | Tạo | `supabase-js`: đăng nhập, đăng xuất, lấy token |
| `client/src/scene.ts` | Sửa | Dựng sạp từ catalog, ô trống "Cho thuê", atlas theo số ô |
| `client/src/main.ts` | Sửa | Tải config/catalog trước khi dựng cảnh, bounds động, khối đăng nhập trên HUD |
| `client/index.html`, `client/src/style.css` | Sửa | Nút đăng nhập/đăng xuất, lớp `.hidden` chung |
| `bots/loadtest.ts` | Sửa | Dùng `slotPosition` thay `STALLS` |
| `package.json` | Sửa | Thêm dependency và các script `test`, `test:db`, `db:seed` |
| `render.yaml`, `README.md`, `.gitignore`, `docs/supabase-setup.md` | Sửa/Tạo | Biến môi trường và hướng dẫn cài Supabase |

---

### Task 0: Commit phần bật/tắt AOI đang dở

Phần AOI chỉnh được lúc chạy (`server/aoiSettings.ts`) sẽ được dùng lại ở bước 2 (tab Cài đặt). Trang `server/admin.ts` dùng `ADMIN_TOKEN` được giữ tạm đến bước 2.

**Files:** `server/aoiSettings.ts`, `server/admin.ts`, `server/MarketRoom.ts`, `server/index.ts`, `render.yaml`, `README.md` (đều đã sửa sẵn trong working tree)

- [ ] **Step 1: Kiểm tra typecheck**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 2: Commit**

```bash
git add server/aoiSettings.ts server/admin.ts server/MarketRoom.ts server/index.ts render.yaml README.md
git commit -m "Admin bật/tắt AOI lúc chạy (tạm dùng ADMIN_TOKEN, sẽ chuyển vào tab Cài đặt ở bước 2)"
```

---

### Task 1: Cài dependency và vitest

**Files:** Sửa `package.json`

- [ ] **Step 1: Cài package**

```bash
npm i postgres jose @supabase/supabase-js
npm i -D vitest
```

- [ ] **Step 2: Thêm script vào `package.json`** (giữ các script cũ)

```json
"test": "vitest run",
"test:watch": "vitest",
"test:db": "docker run -d --rm --name market3d-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:16",
"db:seed": "tsx server/db/seed.ts"
```

- [ ] **Step 3: Kiểm tra vitest chạy được**

Run: `npx vitest run`
Expected: `No test files found` và exit code 1. Đây là kết quả đúng ở bước này.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "Thêm postgres, jose, supabase-js, vitest"
```

---

### Task 2: `shared/catalog.ts` – công thức ô, loại sản phẩm, kiểu dữ liệu

**Files:**
- Tạo: `shared/catalog.ts`, `shared/catalog.test.ts`
- Sửa: `shared/config.ts` (thêm `boundsForRows`; bỏ `STALL_NAMES`, `StallDef`, `STALLS`)
- Sửa: `bots/loadtest.ts:16-18`, `bots/loadtest.ts:126`

- [ ] **Step 1: Viết test trước** – `shared/catalog.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { CATEGORIES, isCategory, rowsFor, slotPosition } from "./catalog.ts";
import { boundsForRows, STALL_OFFSET_X, STALL_SPACING } from "./config.ts";

describe("slotPosition", () => {
  it("ô chẵn bên trái (A), ô lẻ bên phải (B), cùng hàng", () => {
    expect(slotPosition(0)).toEqual({ slot: 0, side: -1, row: 0, x: -STALL_OFFSET_X, z: 0, code: "A01" });
    expect(slotPosition(1)).toEqual({ slot: 1, side: 1, row: 0, x: STALL_OFFSET_X, z: 0, code: "B01" });
    expect(slotPosition(2)).toMatchObject({ side: -1, row: 1, z: STALL_SPACING, code: "A02" });
    expect(slotPosition(23)).toMatchObject({ side: 1, row: 11, code: "B12" });
  });
  it("mã ô có 3 chữ số khi vượt 99 hàng", () => {
    expect(slotPosition(200).code).toBe("A101");
  });
  it("từ chối ô âm hoặc không nguyên", () => {
    expect(() => slotPosition(-1)).toThrow();
    expect(() => slotPosition(1.5)).toThrow();
  });
});

describe("rowsFor", () => {
  it("tối thiểu 12 hàng", () => {
    expect(rowsFor(-1)).toBe(12);
    expect(rowsFor(23)).toBe(12);
  });
  it("dãy dài ra khi có ô vượt 12 hàng", () => {
    expect(rowsFor(24)).toBe(13);
    expect(rowsFor(25)).toBe(13);
    expect(rowsFor(26)).toBe(14);
  });
});

describe("boundsForRows", () => {
  it("maxZ theo số hàng", () => {
    expect(boundsForRows(12).maxZ).toBeCloseTo(11 * STALL_SPACING + 6);
    expect(boundsForRows(20).maxZ).toBeCloseTo(19 * STALL_SPACING + 6);
  });
});

describe("CATEGORIES", () => {
  it("có đủ 8 loại, id không trùng", () => {
    const ids = CATEGORIES.map((c) => c.id);
    expect(ids).toEqual(["phone", "headphones", "laptop", "food", "drink", "toy", "clothing", "other"]);
    expect(isCategory("food")).toBe(true);
    expect(isCategory("weapon")).toBe(false);
    expect(isCategory(3)).toBe(false);
  });
});
```

- [ ] **Step 2: Chạy test, phải thất bại**

Run: `npx vitest run shared/catalog.test.ts`
Expected: FAIL vì `Failed to resolve import "./catalog.ts"`.

- [ ] **Step 3: Thêm `boundsForRows` vào `shared/config.ts`.** Thay khối `export const BOUNDS = { … }` hiện tại bằng:

```ts
export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** Vùng người chơi được đi (server kiểm tra), theo số hàng sạp hiện có. */
export function boundsForRows(rows: number): Bounds {
  return { minX: -6.2, maxX: 6.2, minZ: -6, maxZ: (rows - 1) * STALL_SPACING + 6 };
}

/** Vùng đi mặc định (12 hàng). Server/client dùng boundsForRows(catalog.rows) khi đã có catalog. */
export const BOUNDS: Bounds = boundsForRows(STALLS_PER_SIDE);
```

Sau đó xóa hẳn `STALL_NAMES`, `interface StallDef` và `export const STALLS` khỏi `shared/config.ts`. `STALL_NAMES` được chép sang `server/db/seed.ts` ở Task 9. Giữ nguyên `AWNING_COLORS`.

- [ ] **Step 4: Tạo `shared/catalog.ts`**

```ts
import { STALL_OFFSET_X, STALL_SPACING, STALLS_PER_SIDE, type Look } from "./config.ts";

/** Dãy chợ luôn có ít nhất chừng này hàng (mỗi hàng 2 ô: A bên trái, B bên phải). */
export const MIN_ROWS = STALLS_PER_SIDE;

export const CATEGORIES = [
  { id: "phone", label: "Điện thoại" },
  { id: "headphones", label: "Tai nghe" },
  { id: "laptop", label: "Laptop" },
  { id: "food", label: "Đồ ăn" },
  { id: "drink", label: "Đồ uống" },
  { id: "toy", label: "Đồ chơi" },
  { id: "clothing", label: "Quần áo" },
  { id: "other", label: "Khác" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];

export function isCategory(v: unknown): v is CategoryId {
  return typeof v === "string" && CATEGORIES.some((c) => c.id === v);
}

export interface SlotPos {
  slot: number;
  /** -1 = bên trái (A), 1 = bên phải (B) */
  side: -1 | 1;
  row: number;
  x: number;
  z: number;
  code: string;
}

/** Ô 0=A01, 1=B01, 2=A02, 3=B02… Server và client dùng chung công thức này. */
export function slotPosition(slot: number): SlotPos {
  if (!Number.isInteger(slot) || slot < 0) throw new Error(`slot không hợp lệ: ${slot}`);
  const side = slot % 2 === 0 ? -1 : 1;
  const row = Math.floor(slot / 2);
  return {
    slot, side, row,
    x: side * STALL_OFFSET_X,
    z: row * STALL_SPACING,
    code: `${side < 0 ? "A" : "B"}${String(row + 1).padStart(2, "0")}`,
  };
}

/** Số hàng cần dựng khi ô lớn nhất đang dùng là maxSlot (-1 = chưa có sạp). */
export function rowsFor(maxSlot: number): number {
  return Math.max(MIN_ROWS, Math.floor(maxSlot / 2) + 1);
}

// ---- Dữ liệu API dùng chung server/client ----

export type Role = "user" | "seller" | "admin";

export interface CatalogStall {
  id: number;
  slot: number;
  name: string;
  /** Chỉ số vào AWNING_COLORS */
  awningColor: number;
  seller: { name: string; look: Look | null } | null;
  bannerUrl: string | null;
  counter: { productId: number; category: CategoryId }[];
  version: number;
}

export interface Catalog {
  rows: number;
  stalls: CatalogStall[];
}

export interface ProductView {
  id: number;
  name: string;
  price: number;
  description: string;
  category: CategoryId;
  images: string[];
}

export interface StallDetail extends CatalogStall {
  menu: string[];
  products: ProductView[];
}

export interface MeView {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  stallId: number | null;
  look: Look | null;
}

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  imageBaseUrl: string;
}

export const EMPTY_CATALOG: Catalog = { rows: MIN_ROWS, stalls: [] };
```

- [ ] **Step 5: Sửa bot.** Ở `bots/loadtest.ts:16-18`, đổi import thành:

```ts
import {
  BOUNDS, POS_SCALE, ROOM_NAME, SEND_HZ, SERVER_PORT, STALLS_PER_SIDE, TICK_HZ, WALK_SPEED, clamp,
} from "../shared/config.ts";
import { slotPosition } from "../shared/catalog.ts";
```

Ở `pickTarget()`, thay dòng `const s = STALLS[Math.floor(Math.random() * STALLS.length)];` bằng:

```ts
      const s = slotPosition(Math.floor(Math.random() * STALLS_PER_SIDE * 2));
```

- [ ] **Step 6: Chạy test, phải qua**

Run: `npx vitest run shared/catalog.test.ts`
Expected: PASS, 7 test.

- [ ] **Step 7: Typecheck.** `client/src/scene.ts` vẫn import `STALLS` nên chắc chắn còn lỗi.

Run: `npm run typecheck`
Expected: chỉ còn lỗi trong `client/src/scene.ts` (Task 11 sẽ sửa). Không được có lỗi ở `server/` hay `bots/`.

- [ ] **Step 8: Commit**

```bash
git add shared/ bots/loadtest.ts
git commit -m "shared/catalog: công thức ô → vị trí, loại sản phẩm, kiểu dữ liệu API"
```

---

### Task 3: Kết nối DB, migration, môi trường test

**Files:**
- Tạo: `server/env.ts`, `server/db/index.ts`, `server/db/migrations/001_init.sql`, `server/test/db.ts`, `server/db/migrate.test.ts`

- [ ] **Step 1: Bật Postgres để test**

Run: `npm run test:db`
Expected: in ra id của container. Kiểm tra bằng `docker ps --filter name=market3d-pg`.

- [ ] **Step 2: Tạo `server/env.ts`**

```ts
/** Đọc biến môi trường một lần. Thiếu biến nào thì tính năng tương ứng bị tắt (server vẫn chạy). */
export function parseEmails(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  supabaseUrl: (process.env.SUPABASE_URL ?? "").replace(/\/+$/, ""),
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? "",
  adminEmails: parseEmails(process.env.ADMIN_EMAILS),
};

/** URL công khai của ảnh trong bucket public-images (bước 3 mới có ảnh thật). */
export function imageBaseUrl(supabaseUrl: string): string {
  return supabaseUrl ? `${supabaseUrl}/storage/v1/object/public/public-images/` : "";
}
```

- [ ] **Step 3: Tạo `server/db/migrations/001_init.sql`** (theo mục 4 của spec)

```sql
create table users (
  id            uuid primary key,
  email         text not null unique,
  display_name  text not null,
  look          jsonb,
  role          text not null default 'user' check (role in ('user','seller','admin')),
  disabled      boolean not null default false,
  created_at    timestamptz not null default now()
);

create table stalls (
  id                   serial primary key,
  slot                 int not null check (slot >= 0),
  name                 text not null,
  awning_color         int not null default 0,
  seller_id            uuid references users(id),
  seller_email         text,
  menu_paths           text[] not null default '{}',
  banner_path          text,
  banner_pending_path  text,
  banner_status        text not null default 'none' check (banner_status in ('none','pending','approved','rejected')),
  banner_reject_reason text,
  version              int not null default 1,
  deleted_at           timestamptz,
  created_at           timestamptz not null default now()
);
-- Một ô chỉ có một sạp đang hoạt động; sạp đã gỡ (xóa mềm) không giữ ô.
create unique index stalls_slot_active on stalls(slot) where deleted_at is null;
create unique index stalls_one_per_seller on stalls(seller_id) where deleted_at is null and seller_id is not null;
create index stalls_seller_email on stalls(lower(seller_email)) where deleted_at is null;

create table products (
  id           serial primary key,
  stall_id     int not null references stalls(id),
  name         text not null,
  price        int not null check (price >= 0),
  description  text not null default '',
  category     text not null,
  image_paths  text[] not null default '{}',
  on_counter   boolean not null default false,
  sort_order   int not null default 0,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index products_stall on products(stall_id) where deleted_at is null;
```

> Khác spec một chút: spec đặt `slot int not null unique`. Ở đây đổi thành unique index chỉ áp cho sạp chưa gỡ, để admin gỡ sạp rồi tạo sạp mới ở đúng ô đó được (spec mục 6, xóa mềm).

- [ ] **Step 4: Tạo `server/db/index.ts`**

```ts
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Sql = postgres.Sql;

const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations", import.meta.url));

export function connect(url: string, options: postgres.Options<{}> = {}): Sql {
  // prepare:false: an toàn với pooler của Supabase.
  return postgres(url, { max: 5, idle_timeout: 20, prepare: false, onnotice: () => {}, ...options });
}

/** Chạy các file .sql chưa chạy, theo thứ tự tên. Mỗi file chạy trong một transaction. */
export async function migrate(sql: Sql, dir = MIGRATIONS_DIR): Promise<string[]> {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const text = await readFile(join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (name) values (${f})`;
    });
    applied.push(f);
  }
  return applied;
}
```

- [ ] **Step 5: Tạo `server/test/db.ts`.** Mỗi file test dùng một schema riêng, nên các file chạy song song không đụng nhau.

```ts
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { connect, migrate, type Sql } from "../db/index.ts";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:test@localhost:54329/postgres";

export interface TestDb { sql: Sql; drop: () => Promise<void> }

export async function createTestDb(): Promise<TestDb> {
  const schema = "t_" + randomBytes(6).toString("hex");
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create schema ${schema}`);
  await admin.end();
  const sql = connect(TEST_DATABASE_URL, { max: 2, connection: { search_path: schema } });
  await migrate(sql);
  return {
    sql,
    drop: async () => {
      await sql.unsafe(`drop schema ${schema} cascade`);
      await sql.end();
    },
  };
}
```

- [ ] **Step 6: Viết test migration** – `server/db/migrate.test.ts`

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./index.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });

describe("migrate", () => {
  it("tạo đủ bảng và không chạy lại lần hai", async () => {
    const tables = await db.sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = current_schema() order by table_name`;
    expect(tables.map((t) => t.table_name)).toEqual(["products", "schema_migrations", "stalls", "users"]);
    expect(await migrate(db.sql)).toEqual([]);
  });

  it("một ô chỉ có một sạp đang hoạt động, nhưng tạo lại được sau khi gỡ", async () => {
    await db.sql`insert into stalls (slot, name) values (5, 'A')`;
    await expect(db.sql`insert into stalls (slot, name) values (5, 'B')`).rejects.toThrow(/stalls_slot_active/);
    await db.sql`update stalls set deleted_at = now() where slot = 5`;
    await db.sql`insert into stalls (slot, name) values (5, 'C')`;
  });
});
```

- [ ] **Step 7: Chạy test**

Run: `npx vitest run server/db`
Expected: PASS, 2 test. Nếu lỗi `ECONNREFUSED 54329` thì Postgres chưa chạy; quay lại Step 1.

- [ ] **Step 8: Commit**

```bash
git add server/env.ts server/db server/test
git commit -m "DB: kết nối Postgres, migration 001 (users, stalls, products), helper test"
```

---

### Task 4: `server/catalog.ts` – đọc catalog và chi tiết sạp

**Files:** Tạo `server/catalog.ts`, `server/catalog.test.ts`

- [ ] **Step 1: Viết test trước** – `server/catalog.test.ts`

```ts
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CatalogStore, loadCatalog, loadStallDetail } from "./catalog.ts";
import { createTestDb, type TestDb } from "./test/db.ts";

const IMG = "https://x.supabase.co/storage/v1/object/public/public-images/";
let db: TestDb;
let stallA = 0, stallB = 0;

beforeAll(async () => {
  db = await createTestDb();
  const sql = db.sql;
  await sql`insert into users (id, email, display_name, look, role) values
    ('11111111-1111-1111-1111-111111111111', 'ban@x.vn', 'Chị Ba',
     ${sql.json({ hairStyle: 1, hairColor: 0, skin: 2, topType: 0, topColor: 3, pattern: 0, patternColor: 1, bottomType: 0, bottomColor: 2, shoeColor: 1 })},
     'seller')`;
  const a = await sql`insert into stalls (slot, name, awning_color, seller_id, banner_path)
    values (0, 'SẠP CHỊ BA', 2, '11111111-1111-1111-1111-111111111111', 'stalls/1/banner/b.webp') returning id`;
  stallA = a[0].id;
  const b = await sql`insert into stalls (slot, name, seller_email) values (27, 'SẠP CHỜ', 'moi@x.vn') returning id`;
  stallB = b[0].id;
  await sql`insert into stalls (slot, name, deleted_at) values (3, 'ĐÃ GỠ', now())`;
  await sql`insert into products (stall_id, name, price, category, on_counter, sort_order, image_paths) values
    (${stallA}, 'Bánh mì', 20000, 'food', true, 2, '{stalls/1/products/1/a.webp}'),
    (${stallA}, 'Trà đá', 5000, 'drink', true, 1, '{}'),
    (${stallA}, 'Ẩn', 1, 'other', false, 0, '{}')`;
  await sql`insert into products (stall_id, name, price, category, on_counter, deleted_at) values
    (${stallA}, 'Đã xóa', 1, 'toy', true, now())`;
});
afterAll(async () => { await db.drop(); });

describe("loadCatalog", () => {
  it("chỉ sạp chưa gỡ, sắp theo ô, số hàng theo ô lớn nhất", async () => {
    const c = await loadCatalog(db.sql, IMG);
    expect(c.rows).toBe(14); // ô 27 → hàng 13 → 14 hàng
    expect(c.stalls.map((s) => s.slot)).toEqual([0, 27]);
  });

  it("thông tin người bán, banner, đồ trên quầy theo sort_order", async () => {
    const [a] = (await loadCatalog(db.sql, IMG)).stalls;
    expect(a).toMatchObject({ id: stallA, name: "SẠP CHỊ BA", awningColor: 2, bannerUrl: IMG + "stalls/1/banner/b.webp", version: 1 });
    expect(a.seller?.name).toBe("Chị Ba");
    expect(a.seller?.look?.topColor).toBe(3);
    expect(a.counter.map((c) => c.category)).toEqual(["drink", "food"]);
  });

  it("sạp chưa có người bán đăng nhập thì seller = null", async () => {
    const b = (await loadCatalog(db.sql, IMG)).stalls[1];
    expect(b).toMatchObject({ id: stallB, seller: null, bannerUrl: null, counter: [] });
  });
});

describe("loadStallDetail", () => {
  it("sản phẩm chưa xóa kèm URL ảnh", async () => {
    const d = await loadStallDetail(db.sql, IMG, stallA);
    expect(d?.products.map((p) => p.name)).toEqual(["Ẩn", "Trà đá", "Bánh mì"]);
    expect(d?.products[2].images).toEqual([IMG + "stalls/1/products/1/a.webp"]);
  });
  it("sạp không tồn tại → null", async () => {
    expect(await loadStallDetail(db.sql, IMG, 999999)).toBeNull();
  });
});

describe("CatalogStore", () => {
  it("không có DB: catalog rỗng 12 hàng", async () => {
    const store = new CatalogStore(null);
    await store.start();
    expect(store.current.catalog).toEqual({ rows: 12, stalls: [] });
    store.stop();
  });

  it("DB lỗi: giữ catalog rỗng, thử lại, rồi báo onChange khi tải được", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const store = new CatalogStore(async () => {
      calls++;
      if (calls === 1) throw new Error("db down");
      return { rows: 12, stalls: [] };
    }, 30_000);
    const seen: number[] = [];
    store.onChange((c) => seen.push(c.rows));
    await store.start();
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(2);
    expect(seen).toEqual([12]);
    store.stop();
    vi.useRealTimers();
  });

  it("ETag đổi khi nội dung đổi", async () => {
    let rows = 12;
    const store = new CatalogStore(async () => ({ rows, stalls: [] }));
    await store.start();
    const e1 = store.current.etag;
    rows = 13;
    await store.reload();
    expect(store.current.etag).not.toBe(e1);
    store.stop();
  });
});
```

- [ ] **Step 2: Chạy test, phải thất bại**

Run: `npx vitest run server/catalog.test.ts`
Expected: FAIL vì không tìm thấy `./catalog.ts`.

- [ ] **Step 3: Tạo `server/catalog.ts`**

```ts
import { createHash } from "node:crypto";
import { sanitizeLook } from "../shared/config.ts";
import {
  EMPTY_CATALOG, isCategory, rowsFor,
  type Catalog, type CatalogStall, type ProductView, type StallDetail,
} from "../shared/catalog.ts";
import type { Sql } from "./db/index.ts";

interface StallRow {
  id: number; slot: number; name: string; awning_color: number; banner_path: string | null;
  version: number; seller_name: string | null; seller_look: unknown;
}

const url = (base: string, path: string | null) => (path && base ? base + path : null);

function toStall(r: StallRow, base: string, counter: CatalogStall["counter"]): CatalogStall {
  return {
    id: r.id,
    slot: r.slot,
    name: r.name,
    awningColor: r.awning_color,
    seller: r.seller_name === null ? null : { name: r.seller_name, look: sanitizeLook(r.seller_look) },
    bannerUrl: url(base, r.banner_path),
    counter,
    version: r.version,
  };
}

const stallColumns = (sql: Sql) => sql`
  s.id, s.slot, s.name, s.awning_color, s.banner_path, s.version,
  u.display_name as seller_name, u.look as seller_look`;

export async function loadCatalog(sql: Sql, imageBase: string): Promise<Catalog> {
  const rows = await sql<StallRow[]>`
    select ${stallColumns(sql)}
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null
    order by s.slot`;
  const items = await sql<{ id: number; stall_id: number; category: string }[]>`
    select p.id, p.stall_id, p.category
    from products p join stalls s on s.id = p.stall_id
    where p.deleted_at is null and p.on_counter and s.deleted_at is null
    order by p.stall_id, p.sort_order, p.id`;
  const counters = new Map<number, CatalogStall["counter"]>();
  for (const it of items) {
    if (!isCategory(it.category)) continue;
    const list = counters.get(it.stall_id) ?? [];
    list.push({ productId: it.id, category: it.category });
    counters.set(it.stall_id, list);
  }
  const maxSlot = rows.length ? rows[rows.length - 1].slot : -1;
  return {
    rows: rowsFor(maxSlot),
    stalls: rows.map((r) => toStall(r, imageBase, counters.get(r.id) ?? [])),
  };
}

export async function loadStallDetail(sql: Sql, imageBase: string, id: number): Promise<StallDetail | null> {
  const [row] = await sql<(StallRow & { menu_paths: string[] })[]>`
    select ${stallColumns(sql)}, s.menu_paths
    from stalls s left join users u on u.id = s.seller_id
    where s.id = ${id} and s.deleted_at is null`;
  if (!row) return null;
  const prows = await sql<{
    id: number; name: string; price: number; description: string; category: string;
    image_paths: string[]; on_counter: boolean;
  }[]>`
    select id, name, price, description, category, image_paths, on_counter
    from products where stall_id = ${id} and deleted_at is null
    order by sort_order, id`;
  const products: ProductView[] = [];
  const counter: CatalogStall["counter"] = [];
  for (const p of prows) {
    if (!isCategory(p.category)) continue;
    products.push({
      id: p.id, name: p.name, price: p.price, description: p.description, category: p.category,
      images: p.image_paths.map((x) => imageBase + x),
    });
    if (p.on_counter) counter.push({ productId: p.id, category: p.category });
  }
  return {
    ...toStall(row, imageBase, counter),
    menu: row.menu_paths.map((x) => imageBase + x),
    products,
  };
}

export function etagOf(value: unknown): string {
  return '"' + createHash("sha1").update(JSON.stringify(value)).digest("base64url") + '"';
}

/**
 * Catalog trong RAM. Không có loader (thiếu DB) → luôn rỗng.
 * Loader lỗi → giữ bản cũ (hoặc rỗng) và thử lại sau retryMs.
 */
export class CatalogStore {
  current: { catalog: Catalog; etag: string } = { catalog: EMPTY_CATALOG, etag: etagOf(EMPTY_CATALOG) };
  private listeners: ((c: Catalog) => void)[] = [];
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private loader: (() => Promise<Catalog>) | null, private retryMs = 30_000) {}

  onChange(fn: (c: Catalog) => void) { this.listeners.push(fn); }

  async start() { await this.reload(); }

  stop() { if (this.retry) clearTimeout(this.retry); this.retry = null; }

  async reload(): Promise<void> {
    if (!this.loader) return;
    try {
      const catalog = await this.loader();
      this.current = { catalog, etag: etagOf(catalog) };
      for (const fn of this.listeners) fn(catalog);
    } catch (e) {
      console.warn(`[catalog] Không tải được (${(e as Error).message}), thử lại sau ${this.retryMs / 1000}s`);
      this.stop();
      this.retry = setTimeout(() => { this.retry = null; void this.reload(); }, this.retryMs);
    }
  }
}
```

- [ ] **Step 4: Chạy test, phải qua**

Run: `npx vitest run server/catalog.test.ts`
Expected: PASS, 8 test.

- [ ] **Step 5: Commit**

```bash
git add server/catalog.ts server/catalog.test.ts
git commit -m "Catalog: đọc sạp/sản phẩm từ DB, cache trong RAM có ETag và tự thử lại"
```

---

### Task 5: `server/auth.ts` – kiểm tra JWT Supabase, tạo user, nối người bán

**Files:** Tạo `server/auth.ts`, `server/auth.test.ts`

Supabase ký access token bằng khóa bất đối xứng và công bố khóa công khai ở `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`. Claim gồm `iss = ${SUPABASE_URL}/auth/v1`, `aud = "authenticated"`, `sub` (uuid), `email`, và `user_metadata.full_name` / `user_metadata.name` khi đăng nhập Google. Trong test, ta tự ký token bằng khóa sinh tại chỗ.

- [ ] **Step 1: Viết test trước** – `server/auth.test.ts`

```ts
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
```

- [ ] **Step 2: Chạy test, phải thất bại**

Run: `npx vitest run server/auth.test.ts`
Expected: FAIL vì không tìm thấy `./auth.ts`.

- [ ] **Step 3: Tạo `server/auth.ts`**

```ts
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { NextFunction, Request, Response } from "express";
import { sanitizeLook, type Look } from "../shared/config.ts";
import type { MeView, Role } from "../shared/catalog.ts";
import type { Sql } from "./db/index.ts";

export class AuthError extends Error {}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  look: Look | null;
  stallId: number | null;
}

export interface AuthDeps {
  sql: Sql;
  jwks: JWTVerifyGetKey;
  /** `${SUPABASE_URL}/auth/v1` */
  issuer: string;
  adminEmails: Set<string>;
}

export function remoteJwks(supabaseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
}

interface Claims { sub: string; email: string; name: string }

export class Auth {
  constructor(private d: AuthDeps) {}

  async verify(token: string): Promise<Claims> {
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(token, this.d.jwks, { issuer: this.d.issuer, audience: "authenticated" }));
    } catch (e) {
      throw new AuthError(`Token không hợp lệ: ${(e as Error).message}`);
    }
    const { sub, email } = payload;
    if (typeof sub !== "string" || typeof email !== "string" || !email.includes("@")) {
      throw new AuthError("Token thiếu sub/email");
    }
    const meta = (payload.user_metadata ?? {}) as Record<string, unknown>;
    const raw = [meta.full_name, meta.name].find((v) => typeof v === "string" && v.trim()) as string | undefined;
    const lower = email.toLowerCase();
    const name = (raw ?? lower.split("@")[0]).replace(/\s+/g, " ").trim().slice(0, 40);
    return { sub, email: lower, name };
  }

  async userFromToken(token: string): Promise<AuthUser> {
    return this.ensureUser(await this.verify(token));
  }

  /** Tạo user lần đầu; nâng admin theo ADMIN_EMAILS; nối sạp đã gán trước theo email. */
  async ensureUser(c: Claims): Promise<AuthUser> {
    const isAdmin = this.d.adminEmails.has(c.email);
    return this.d.sql.begin(async (tx) => {
      const [u] = await tx<{ id: string; email: string; display_name: string; role: Role; disabled: boolean; look: unknown }[]>`
        insert into users (id, email, display_name, role)
        values (${c.sub}, ${c.email}, ${c.name}, ${isAdmin ? "admin" : "user"})
        on conflict (id) do update set email = excluded.email
        returning id, email, display_name, role, disabled, look`;
      let role = u.role;
      if (isAdmin && role !== "admin") role = "admin";

      const linked = await tx<{ id: number }[]>`
        update stalls set seller_id = ${u.id}, version = version + 1
        where lower(seller_email) = ${c.email} and seller_id is null and deleted_at is null
          and not exists (select 1 from stalls s2 where s2.seller_id = ${u.id} and s2.deleted_at is null)
        returning id`;
      const [own] = await tx<{ id: number }[]>`
        select id from stalls where seller_id = ${u.id} and deleted_at is null limit 1`;
      if (own && role === "user") role = "seller";
      if (role !== u.role) await tx`update users set role = ${role} where id = ${u.id}`;

      if (linked.length) console.log(`[auth] ${c.email} được nối với sạp ${linked.map((s) => s.id).join(",")}`);
      return {
        id: u.id, email: u.email, displayName: u.display_name, role, disabled: u.disabled,
        look: sanitizeLook(u.look), stallId: own?.id ?? null,
      };
    });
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
      if (e instanceof AuthError) { res.status(401).json({ error: "Phiên đăng nhập không hợp lệ" }); return; }
      next(e);
    }
  };
}

export type AuthedRequest = Request & { user: AuthUser };

export function toMeView(u: AuthUser): MeView {
  return { id: u.id, email: u.email, displayName: u.displayName, role: u.role, stallId: u.stallId, look: u.look };
}
```

> `requireRole` chưa cần ở bước 1, nên chưa viết. Bước 2 sẽ thêm cùng với API admin.

- [ ] **Step 4: Chạy test, phải qua**

Run: `npx vitest run server/auth.test.ts`
Expected: PASS, 6 test.

- [ ] **Step 5: Commit**

```bash
git add server/auth.ts server/auth.test.ts
git commit -m "Auth: kiểm tra JWT Supabase qua JWKS, tạo user, admin theo ADMIN_EMAILS, nối sạp theo email"
```

---

### Task 6: `server/api/public.ts` – các API công khai

**Files:** Tạo `server/api/public.ts`, `server/api/public.test.ts`

- [ ] **Step 1: Viết test trước** – `server/api/public.test.ts`

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { publicRoutes } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";

const ISSUER = "https://t.supabase.co/auth/v1";
const IMG = "https://t.supabase.co/storage/v1/object/public/public-images/";
let db: TestDb, server: Server, base = "", key: CryptoKey, stallId = 0;

beforeAll(async () => {
  db = await createTestDb();
  const rows = await db.sql`insert into stalls (slot, name) values (0, 'SẠP A') returning id`;
  stallId = rows[0].id;
  await db.sql`insert into products (stall_id, name, price, category) values (${stallId}, 'Kẹo', 1000, 'food')`;
  const kp = await generateKeyPair("ES256");
  key = kp.privateKey;
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "k", alg: "ES256" }] });
  const auth = new Auth({ sql: db.sql, jwks, issuer: ISSUER, adminEmails: new Set() });
  const catalog = new CatalogStore(() => loadCatalog(db.sql, IMG));
  await catalog.start();
  const app = express();
  publicRoutes(app, {
    auth, catalog, sql: db.sql,
    config: { supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: IMG },
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await db.drop(); });

const bearer = async () => "Bearer " + await new SignJWT({ sub: "00000000-0000-0000-0000-000000000009", email: "u@x.vn" })
  .setProtectedHeader({ alg: "ES256", kid: "k" }).setIssuer(ISSUER).setAudience("authenticated").setExpirationTime("1h").sign(key);

describe("public API", () => {
  it("GET /api/config", async () => {
    const r = await fetch(base + "/api/config");
    expect(await r.json()).toEqual({ supabaseUrl: "https://t.supabase.co", supabaseAnonKey: "anon", imageBaseUrl: IMG });
  });

  it("GET /api/stalls có ETag và trả 304 khi không đổi", async () => {
    const r = await fetch(base + "/api/stalls");
    const body = await r.json();
    expect(body.stalls.map((s: { name: string }) => s.name)).toEqual(["SẠP A"]);
    const etag = r.headers.get("etag")!;
    expect(etag).toBeTruthy();
    const r2 = await fetch(base + "/api/stalls", { headers: { "If-None-Match": etag } });
    expect(r2.status).toBe(304);
  });

  it("GET /api/stalls/:id", async () => {
    const r = await fetch(`${base}/api/stalls/${stallId}`);
    expect((await r.json()).products[0].name).toBe("Kẹo");
    expect((await fetch(`${base}/api/stalls/999999`)).status).toBe(404);
    expect((await fetch(`${base}/api/stalls/abc`)).status).toBe(400);
  });

  it("GET /api/me cần đăng nhập", async () => {
    expect((await fetch(base + "/api/me")).status).toBe(401);
    const r = await fetch(base + "/api/me", { headers: { Authorization: await bearer() } });
    expect(await r.json()).toMatchObject({ email: "u@x.vn", role: "user", stallId: null });
  });
});
```

- [ ] **Step 2: Chạy test, phải thất bại**

Run: `npx vitest run server/api`
Expected: FAIL vì không tìm thấy `./public.ts`.

- [ ] **Step 3: Tạo `server/api/public.ts`**

```ts
import type { Application, Request, Response } from "express";
import type { AppConfig } from "../../shared/catalog.ts";
import { toMeView, type Auth, type AuthedRequest } from "../auth.ts";
import { etagOf, loadStallDetail, type CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";

export interface PublicDeps {
  /** null khi chưa cấu hình Supabase/DB → /api/me trả 503 */
  auth: Auth | null;
  catalog: CatalogStore;
  sql: Sql | null;
  config: AppConfig;
}

function sendWithEtag(req: Request, res: Response, etag: string, body: unknown) {
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "no-cache"); // luôn hỏi lại, nhưng 304 thì không tải lại
  if (req.get("if-none-match") === etag) { res.status(304).end(); return; }
  res.json(body);
}

export function publicRoutes(app: Application, d: PublicDeps) {
  app.get("/api/config", (_req, res) => { res.json(d.config); });

  app.get("/api/stalls", (req, res) => {
    const { catalog, etag } = d.catalog.current;
    sendWithEtag(req, res, etag, catalog);
  });

  app.get("/api/stalls/:id", async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "id không hợp lệ" }); return; }
    if (!d.sql) { res.status(404).json({ error: "Không có sạp" }); return; }
    try {
      const detail = await loadStallDetail(d.sql, d.config.imageBaseUrl, id);
      if (!detail) { res.status(404).json({ error: "Không có sạp" }); return; }
      sendWithEtag(req, res, etagOf(detail), detail);
    } catch (e) { next(e); }
  });

  if (d.auth) {
    app.get("/api/me", d.auth.required, (req, res) => { res.json(toMeView((req as AuthedRequest).user)); });
  } else {
    app.get("/api/me", (_req, res) => { res.status(503).json({ error: "Đăng nhập chưa được cấu hình" }); });
  }
}
```

- [ ] **Step 4: Chạy test, phải qua**

Run: `npx vitest run server/api`
Expected: PASS, 4 test.

- [ ] **Step 5: Commit**

```bash
git add server/api
git commit -m "API công khai: /api/config, /api/me, /api/stalls (ETag), /api/stalls/:id"
```

---

### Task 7: Vùng đi theo catalog trong MarketRoom

**Files:** Tạo `server/world.ts`; sửa `server/MarketRoom.ts` (import ở dòng 4-8, các chỗ dùng `BOUNDS` ở dòng 42-43 và 101)

- [ ] **Step 1: Tạo `server/world.ts`**

```ts
import { BOUNDS, boundsForRows, type Bounds } from "../shared/config.ts";

/** Trạng thái thế giới dùng chung cho mọi room; cập nhật khi catalog đổi số hàng. */
export const world: { bounds: Bounds } = { bounds: { ...BOUNDS } };

export function setRows(rows: number) {
  Object.assign(world.bounds, boundsForRows(rows));
}
```

- [ ] **Step 2: Sửa `server/MarketRoom.ts`.** Bỏ `BOUNDS` khỏi import của `../shared/config.ts` và thêm:

```ts
import { world } from "./world.ts";
```

Thay cả ba chỗ dùng `BOUNDS.` bằng `world.bounds.`:

```ts
      let nx = clamp(msg.x, world.bounds.minX, world.bounds.maxX);
      let nz = clamp(msg.z, world.bounds.minZ, world.bounds.maxZ);
```

```ts
      ? { x: clamp(options.x, world.bounds.minX, world.bounds.maxX), z: clamp(options.z, world.bounds.minZ, world.bounds.maxZ) }
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: chỉ còn lỗi trong `client/src/scene.ts`.

- [ ] **Step 4: Commit**

```bash
git add server/world.ts server/MarketRoom.ts
git commit -m "MarketRoom: vùng đi lấy theo số hàng sạp của catalog"
```

---

### Task 8: Nối mọi thứ vào `server/index.ts`

**Files:** Sửa `server/index.ts`

- [ ] **Step 1: Thêm import và khởi tạo** ngay sau các import hiện có, trước `const server = defineServer(...)`:

```ts
import { env, imageBaseUrl } from "./env.ts";
import { connect, migrate } from "./db/index.ts";
import { CatalogStore, loadCatalog } from "./catalog.ts";
import { Auth, remoteJwks } from "./auth.ts";
import { publicRoutes } from "./api/public.ts";
import { setRows } from "./world.ts";

const sql = env.databaseUrl ? connect(env.databaseUrl) : null;
if (!sql) console.warn("[db] Chưa đặt DATABASE_URL → chợ chạy không có sạp (tất cả ô 'Cho thuê')");
if (sql) {
  try {
    const applied = await migrate(sql);
    if (applied.length) console.log(`[db] Đã chạy migration: ${applied.join(", ")}`);
  } catch (e) {
    console.error("[db] Migration lỗi:", (e as Error).message);
  }
}
const IMG_BASE = imageBaseUrl(env.supabaseUrl);
const catalog = new CatalogStore(sql ? () => loadCatalog(sql, IMG_BASE) : null);
catalog.onChange((c) => setRows(c.rows));
await catalog.start();

const auth = sql && env.supabaseUrl
  ? new Auth({ sql, jwks: remoteJwks(env.supabaseUrl), issuer: `${env.supabaseUrl}/auth/v1`, adminEmails: env.adminEmails })
  : null;
if (!auth) console.warn("[auth] Chưa đặt SUPABASE_URL/DATABASE_URL → tắt đăng nhập");
```

- [ ] **Step 2: Gắn API và sửa `/healthz`** bên trong `express: (app) => { ... }`. Thay handler `/healthz` cũ bằng đoạn dưới, rồi gắn `publicRoutes` ngay sau nó, **trước** `express.static`:

```ts
    app.get("/healthz", async (_req, res) => {
      let db: "ok" | "down" | "off" = "off";
      if (sql) {
        try { await sql`select 1`; db = "ok"; } catch { db = "down"; }
      }
      res.json({ ok: true, db, ccu: await ccu(), uptimeS: Math.round((Date.now() - startedAt) / 1000) });
    });
    publicRoutes(app, {
      auth, catalog, sql,
      config: { supabaseUrl: env.supabaseUrl, supabaseAnonKey: env.supabaseAnonKey, imageBaseUrl: IMG_BASE },
    });
```

- [ ] **Step 3: Chạy server không có DB, kiểm tra fallback**

Run:
```bash
PORT=2598 npx tsx server/index.ts &
sleep 4
curl -s localhost:2598/api/stalls; echo
curl -s localhost:2598/healthz; echo
curl -s -o /dev/null -w "%{http_code}\n" localhost:2598/api/me
kill %1
```
Expected:
- `{"rows":12,"stalls":[]}`
- `{"ok":true,"db":"off",...}`
- `503`

- [ ] **Step 4: Chạy server với Postgres test, kiểm tra migration**

Run:
```bash
DATABASE_URL=postgres://postgres:test@localhost:54329/postgres PORT=2598 npx tsx server/index.ts &
sleep 4
curl -s localhost:2598/healthz; echo
kill %1
```
Expected: log có `[db] Đã chạy migration: 001_init.sql` (chỉ lần đầu với DB này) và `/healthz` trả `"db":"ok"`.

- [ ] **Step 5: Commit**

```bash
git add server/index.ts
git commit -m "Server: nối DB, migration, catalog, auth và API công khai; /healthz kiểm tra DB"
```

---

### Task 9: Script tạo sạp mẫu

**Files:** Tạo `server/db/seed.ts`

- [ ] **Step 1: Tạo `server/db/seed.ts`** (danh sách tên lấy từ `STALL_NAMES` cũ)

```ts
import { connect, migrate } from "./index.ts";
import { AWNING_COLORS } from "../../shared/config.ts";

const NAMES = [
  "SẠP CỦA TRAVIS TRƯỜNG", "SẠP CỦA ANH NGÔ TUẤN", "IPHONE & ĐIỆN THOẠI", "DNIC STORE",
  "LAPTOP CŨ GIÁ TỐT", "PHỤ KIỆN MINH ANH", "TAI NGHE & LOA", "SẠP THANH NGỌC",
  "MÁY ẢNH CŨ", "ĐỒNG HỒ THÔNG MINH", "BÀN PHÍM CƠ", "SẠC & CÁP", "MACBOOK ZIN",
  "SẠP CHỊ HƯƠNG", "GAMING GEAR", "ỐP LƯNG XINH", "MÁY TÍNH BẢNG", "LINH KIỆN PC",
  "SẠP BẢO NAM", "MÀN HÌNH CŨ", "ĐIỆN THOẠI CỔ", "SẠP CÔ BA", "LOA BLUETOOTH", "CHUỘT & PAD",
];

const url = process.env.DATABASE_URL;
if (!url) { console.error("Cần DATABASE_URL"); process.exit(1); }
const sql = connect(url, { max: 1 });
await migrate(sql);
const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from stalls where deleted_at is null`;
if (n > 0) {
  console.log(`Đã có ${n} sạp, không tạo thêm.`);
} else {
  const rows = NAMES.map((name, slot) => ({ slot, name, awning_color: (slot * 7 + 3) % AWNING_COLORS.length }));
  await sql`insert into stalls ${sql(rows, "slot", "name", "awning_color")}`;
  console.log(`Đã tạo ${rows.length} sạp mẫu.`);
}
await sql.end();
```

- [ ] **Step 2: Chạy với Postgres test**

Run: `DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run db:seed` (chạy hai lần)
Expected: lần đầu in `Đã tạo 24 sạp mẫu.`, lần hai in `Đã có 24 sạp, không tạo thêm.`

- [ ] **Step 3: Commit**

```bash
git add server/db/seed.ts
git commit -m "Script db:seed tạo 24 sạp mẫu cho dev"
```

---

### Task 10: Client – API, đăng nhập, proxy khi dev

**Files:** Tạo `client/src/api.ts`, `client/src/auth.ts`; sửa `client/vite.config.ts`

- [ ] **Step 1: Proxy `/api` khi dev** – `client/vite.config.ts`

```ts
import { defineConfig } from "vite";

/** = SERVER_PORT trong shared/config.ts */
const SERVER_PORT = 2567;

export default defineConfig({
  server: {
    host: true, port: 5173, fs: { allow: [".."] },
    // Dev: API cùng origin với trang → không cần CORS. Production: server phục vụ luôn client.
    proxy: { "/api": `http://localhost:${SERVER_PORT}` },
  },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
```

- [ ] **Step 2: Tạo `client/src/auth.ts`**

```ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../../shared/catalog.ts";

let sb: SupabaseClient | null = null;

/** Khởi tạo supabase-js. Nếu URL có ?code=… (vừa đăng nhập Google xong) thì tự đổi lấy phiên. */
export async function initAuth(cfg: AppConfig): Promise<void> {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  await sb.auth.getSession();
}

export const authEnabled = () => sb !== null;

export async function accessToken(): Promise<string | null> {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInWithGoogle(): Promise<void> {
  if (!sb) return;
  await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
}

export async function signOut(): Promise<void> {
  await sb?.auth.signOut();
}

export function onAuthChange(fn: () => void): void {
  sb?.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") fn();
  });
}
```

- [ ] **Step 3: Tạo `client/src/api.ts`**

```ts
import { EMPTY_CATALOG, type AppConfig, type Catalog, type MeView } from "../../shared/catalog.ts";
import { accessToken } from "./auth.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await accessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

const NO_CONFIG: AppConfig = { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" };

export async function getConfig(): Promise<AppConfig> {
  try { return await api<AppConfig>("/api/config"); } catch { return NO_CONFIG; }
}

export async function getMe(): Promise<MeView | null> {
  if (!(await accessToken())) return null;
  try { return await api<MeView>("/api/me"); } catch { return null; }
}

const CATALOG_KEY = "cho3d.catalog";

/** Catalog từ server; lỗi thì dùng bản lưu lần trước; không có nữa thì chợ rỗng. */
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = await api<Catalog>("/api/stalls");
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(c)); } catch { /* bỏ qua */ }
    return c;
  } catch {
    try {
      const saved = localStorage.getItem(CATALOG_KEY);
      if (saved) return JSON.parse(saved) as Catalog;
    } catch { /* bỏ qua */ }
    return EMPTY_CATALOG;
  }
}
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: chỉ còn lỗi trong `client/src/scene.ts`.

- [ ] **Step 5: Commit**

```bash
git add client/vite.config.ts client/src/api.ts client/src/auth.ts
git commit -m "Client: supabase-js đăng nhập Google, gọi API kèm token, tải catalog có fallback"
```

---

### Task 11: Dựng sạp từ catalog trong `scene.ts`

**Files:** Sửa `client/src/scene.ts` (import ở dòng 3-5, `signAtlas` ở dòng 72-100, `MarketScene`/`buildMarket` ở dòng 118-160 và 252, `nearestStall` ở dòng 298-306)

- [ ] **Step 1: Đổi import ở đầu file**

```ts
import { AWNING_COLORS, STALL_SPACING, STREET_HALF_WIDTH } from "../../shared/config.ts";
import { slotPosition, type Catalog, type CatalogStall } from "../../shared/catalog.ts";
```

- [ ] **Step 2: Thêm kiểu `SlotView` và hàm `slotViews`** ngay trên `// ---------- Texture vẽ bằng canvas ----------`:

```ts
/** Một ô trong chợ: có sạp (stall) hoặc trống ("Cho thuê"). */
export interface SlotView {
  slot: number;
  code: string;
  x: number;
  z: number;
  side: -1 | 1;
  name: string;
  /** Màu mái (hex) */
  awning: number;
  stall: CatalogStall | null;
}

const VACANT_AWNING = 0xc9ccd1;

export function slotViews(catalog: Catalog): SlotView[] {
  const bySlot = new Map(catalog.stalls.map((s) => [s.slot, s]));
  const out: SlotView[] = [];
  for (let slot = 0; slot < catalog.rows * 2; slot++) {
    const p = slotPosition(slot);
    const st = bySlot.get(slot) ?? null;
    out.push({
      slot, code: p.code, x: p.x, z: p.z, side: p.side,
      name: st ? st.name : "CHO THUÊ",
      awning: st ? AWNING_COLORS[st.awningColor % AWNING_COLORS.length] : VACANT_AWNING,
      stall: st,
    });
  }
  return out;
}
```

- [ ] **Step 3: Cho atlas biển tên co giãn theo số ô.** Thay `const ATLAS_COLS = 4, ATLAS_ROWS = 8, CELL_W = 512, CELL_H = 128;` và toàn bộ hàm `signAtlas` bằng:

```ts
const ATLAS_COLS = 4, CELL_W = 512, CELL_H = 128;
const atlasRows = (n: number) => Math.ceil(n / ATLAS_COLS);

function signAtlas(slots: SlotView[]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = ATLAS_COLS * CELL_W;
  c.height = atlasRows(slots.length) * CELL_H;
  const g = c.getContext("2d")!;
  slots.forEach((s, i) => {
    const x = (i % ATLAS_COLS) * CELL_W, y = Math.floor(i / ATLAS_COLS) * CELL_H;
    g.fillStyle = s.stall ? "#1f2a3a" : "#5b6470";
    g.fillRect(x, y, CELL_W, CELL_H);
    g.strokeStyle = "#" + s.awning.toString(16).padStart(6, "0");
    g.lineWidth = 10;
    g.strokeRect(x + 6, y + 6, CELL_W - 12, CELL_H - 12);
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = 58;
    do { g.font = `700 ${size}px "Be Vietnam Pro", system-ui, sans-serif`; size -= 2; }
    while (g.measureText(s.name).width > CELL_W - 50 && size > 20);
    g.fillText(s.name, x + CELL_W / 2, y + CELL_H / 2 - 10);
    g.font = `600 22px "Be Vietnam Pro", system-ui, sans-serif`;
    g.fillStyle = g.strokeStyle;
    g.fillText(s.code, x + CELL_W / 2, y + CELL_H - 26);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
```

- [ ] **Step 4: Sửa `MarketScene` và đầu `buildMarket`.** Thay từ `export interface MarketScene {` đến hết dòng tạo `ground` bằng:

```ts
export interface MarketScene {
  /** Các đối tượng chỉ để trang trí, tắt khi chất lượng thấp. */
  decor: THREE.Object3D[];
  slots: SlotView[];
}

export async function buildMarket(scene: THREE.Scene, catalog: Catalog): Promise<MarketScene> {
  // Chờ font để chữ trên biển hiệu đúng kiểu.
  try { await document.fonts.load('700 40px "Be Vietnam Pro"'); } catch { /* bỏ qua */ }

  const rand = rng(42);
  const decor: THREE.Object3D[] = [];
  const slots = slotViews(catalog);
  const streetLen = (catalog.rows - 1) * STALL_SPACING;

  // Nền gạch (dài theo dãy)
  const groundLen = streetLen + 90;
  const tiles = tileTexture();
  tiles.repeat.set(60, groundLen / 2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, groundLen), new THREE.MeshLambertMaterial({ map: tiles }));
```

Giữ nguyên các dòng `ground.rotation.x …`, `ground.position.set(0, 0, streetLen / 2)` và `scene.add(ground)` ngay sau đó.

- [ ] **Step 5: Sửa vòng lặp sạp.** Thay `for (const st of STALLS) {` bằng `for (const st of slots) {`. Giữ nguyên dòng `const { x, z, side: s } = st;` vì `SlotView` có đủ các trường đó. `stripes`/`flaps` dùng `st.awning`, vẫn đúng vì đó là màu hex.

Thay ba dòng tính UV (`const cell = st.id;` và hai dòng `u0…`, `v1…`) bằng:

```ts
    const cell = st.slot;
    const rowsN = atlasRows(slots.length);
    const u0 = (cell % ATLAS_COLS) / ATLAS_COLS, u1 = u0 + 1 / ATLAS_COLS;
    const v1 = 1 - Math.floor(cell / ATLAS_COLS) / rowsN, v0 = v1 - 1 / rowsN;
```

Thay khối `// Hàng hóa trên quầy` (từ `const n = 3 + …` đến hết vòng `for`) bằng đoạn dưới. Ô trống không bày hàng, nhưng **vẫn gọi `rand()` cùng số lần, theo đúng thứ tự cũ** (laptop, iz, góc xoay, màu). Nhờ vậy cây, chậu và đèn ở các sạp khác không bị xáo khi một ô đổi trạng thái.

```ts
    // Hàng hóa trên quầy (bước 4 sẽ thay bằng mô hình theo loại sản phẩm)
    const n = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const laptop = rand() < 0.4;
      const iz = z - W / 2 + 0.8 + (i + rand() * 0.5) * ((W - 1.6) / n);
      const ry = rand() * 0.6 - 0.3;
      const color = [0x2b2f36, 0xc8ccd2, 0x9fb7d9, 0xe7b9a5, 0x3a3f47][Math.floor(rand() * 5)];
      if (!st.stall) continue;
      items.push({
        p: [front + s * 0.5, laptop ? 1.12 : 1.14, iz],
        r: [0, ry, 0],
        s: laptop ? [0.5, 0.04, 0.7] : [0.16, 0.02, 0.3],
        c: color,
      });
    }
```

- [ ] **Step 6: Sửa chỗ tạo biển tên và giá trị trả về**

```ts
  const signs = new THREE.Mesh(mergeGeometries(signGeos)!, new THREE.MeshBasicMaterial({ map: signAtlas(slots) }));
```

Ở cuối `buildMarket`: `return { decor, slots };`

- [ ] **Step 7: Sửa `nearestStall`**

```ts
/** Ô gần nhất để hiển thị "Bạn đang ở". */
export function nearestStall(slots: SlotView[], x: number, z: number): SlotView {
  let best = slots[0], bd = Infinity;
  for (const s of slots) {
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
```

- [ ] **Step 8: Typecheck**

Run: `npm run typecheck`
Expected: lỗi chỉ còn trong `client/src/main.ts`, ở hai lời gọi `buildMarket(scene)` và `nearestStall(my.x, my.z)` theo kiểu cũ. Task 12 sẽ sửa.

- [ ] **Step 9: Commit**

```bash
git add client/src/scene.ts
git commit -m "Cảnh chợ dựng từ catalog: ô trống 'Cho thuê', atlas biển tên co giãn, dãy dài theo số hàng"
```

---

### Task 12: `main.ts` – tải catalog, vùng đi động, đăng nhập trên HUD

**Files:** Sửa `client/src/main.ts`, `client/index.html`, `client/src/style.css`

- [ ] **Step 1: HTML.** Trong `client/index.html`, thêm vào trong `<div class="top-right">`, ngay trước nút `outfitBtn`:

```html
      <button type="button" class="outfit-btn hidden" id="loginBtn">Đăng nhập Google</button>
      <span class="user-box hidden" id="userBox">
        <span id="userName"></span>
        <button type="button" class="outfit-btn" id="logoutBtn">Đăng xuất</button>
      </span>
```

- [ ] **Step 2: CSS.** Thêm vào cuối `client/src/style.css`:

```css
.hidden { display: none !important; }
.user-box { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); white-space: nowrap; }
@media (max-width: 560px) { #userName { display: none; } }
```

- [ ] **Step 3: Import trong `main.ts`.** Trong import từ `../../shared/config.ts`, bỏ `BOUNDS` và thêm `boundsForRows`. Thêm các import:

```ts
import { getConfig, getMe, loadCatalog } from "./api.ts";
import { authEnabled, initAuth, onAuthChange, signInWithGoogle, signOut } from "./auth.ts";
import type { MeView } from "../../shared/catalog.ts";
```

- [ ] **Step 4: Tải config và catalog trước khi dựng cảnh.** Thay dòng `const market = await buildMarket(scene);` bằng:

```ts
const appConfig = await getConfig();
await initAuth(appConfig);
const catalog = await loadCatalog();
const bounds = boundsForRows(catalog.rows);
const market = await buildMarket(scene, catalog);
```

- [ ] **Step 5: Thay `BOUNDS` bằng `bounds`** ở hai chỗ (đoạn click-to-move và đoạn di chuyển bằng phím):

```ts
    if (hit) moveTarget = { x: clamp(hit.x, bounds.minX, bounds.maxX), z: clamp(hit.z, bounds.minZ, bounds.maxZ) };
```

```ts
    my.x = clamp(my.x + vx * dt, bounds.minX, bounds.maxX);
    my.z = clamp(my.z + vz * dt, bounds.minZ, bounds.maxZ);
```

- [ ] **Step 6: Sửa dòng "Bạn đang ở"**

```ts
  const st = nearestStall(market.slots, my.x, my.z);
```

- [ ] **Step 7: Khối đăng nhập.** Thêm ngay trên `// ---------- Vào phòng ----------`:

```ts
// ---------- Đăng nhập ----------
let meInfo: MeView | null = null;

async function renderAuth() {
  if (!authEnabled()) return; // server chưa cấu hình Supabase → ẩn hết
  meInfo = await getMe();
  $("loginBtn").classList.toggle("hidden", meInfo !== null);
  $("userBox").classList.toggle("hidden", meInfo === null);
  $("userName").textContent = meInfo?.displayName ?? "";
  // Gợi ý tên trong form vào chợ bằng tên Google nếu người dùng chưa nhập gì.
  const input = $("nameInput") as HTMLInputElement;
  if (meInfo && !input.value) input.value = meInfo.displayName.slice(0, 24);
}
$("loginBtn").addEventListener("click", () => { void signInWithGoogle(); });
$("logoutBtn").addEventListener("click", async () => { await signOut(); await renderAuth(); });
onAuthChange(() => { void renderAuth(); });
void renderAuth();
```

- [ ] **Step 8: Typecheck và build**

Run: `npm run typecheck && npm run build`
Expected: không có lỗi; build tạo `client/dist`.

- [ ] **Step 9: Chạy toàn bộ test**

Run: `npm test`
Expected: tất cả PASS (27 test, 6 file).

- [ ] **Step 10: Commit**

```bash
git add client/index.html client/src/style.css client/src/main.ts
git commit -m "Client: dựng chợ theo catalog, vùng đi động, nút đăng nhập/đăng xuất Google"
```

---

### Task 13: Kiểm tra trên trình duyệt (chưa cần Supabase thật)

- [ ] **Step 1: Chạy với Postgres test đã seed**

```bash
DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run server &
npm run client &
```

- [ ] **Step 2: Mở `http://localhost:5173/?name=Test` bằng Chrome DevTools MCP và kiểm tra:**
  - 24 sạp có tên giống trước đây; biển tên đọc được; HUD "Bạn đang ở" hiện đúng tên sạp.
  - Không có nút "Đăng nhập Google", vì chưa đặt `SUPABASE_URL`.
  - Không có lỗi trong console. FPS và draw call trên bảng Độ mượt tương đương trước khi sửa (khoảng 50–55 draw call).

- [ ] **Step 3: Thử ô trống và dãy dài ra**

```bash
docker exec market3d-pg psql -U postgres -c "update stalls set deleted_at = now() where slot = 2; insert into stalls (slot, name) values (30, 'SẠP CUỐI DÃY');"
```

Server chỉ đọc catalog lúc khởi động (bước 2 mới tải lại khi có thay đổi), nên khởi động lại server rồi tải lại trang. Kiểm tra:
- Ô A02 hiện "CHO THUÊ", mái xám, không có hàng.
- Dãy có 16 hàng; ô B16 có "SẠP CUỐI DÃY"; đi bộ được tới cuối dãy, không bị chặn ở hàng 12.

- [ ] **Step 4: Chạy bot để chắc không ảnh hưởng hiệu năng**

Run: `npm run bots -- --count 50 --duration 30`
Expected: tất cả tiêu chí ✅, băng thông tương đương trước.

- [ ] **Step 5: Tắt server và client** (`kill %1 %2`).

---

### Task 14: Supabase thật, Render và tài liệu

**Files:** Tạo `docs/supabase-setup.md`; sửa `render.yaml`, `README.md`, `.gitignore`

- [ ] **Step 1: Tạo `docs/supabase-setup.md`**

```markdown
# Cài Supabase cho Chợ 3D

## 1. Tạo project
1. https://supabase.com → New project → region **Southeast Asia (Singapore)**.
2. Project Settings → API: chép **Project URL** (`SUPABASE_URL`) và **anon / publishable key** (`SUPABASE_ANON_KEY`).
3. Project Settings → Database → Connection string → **Session pooler** (cổng 5432): chép vào `DATABASE_URL`, thay `[YOUR-PASSWORD]` bằng mật khẩu DB.
4. Project Settings → JWT Keys: bảo đảm project dùng **khóa ký bất đối xứng (JWT signing keys)**. Server kiểm tra token qua JWKS, không dùng JWT secret cũ. Project tạo trước 2025 có thể cần bấm "Migrate JWT secret" rồi "Rotate keys".

## 2. Google OAuth
1. Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → **Web application**.
2. Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Supabase → Authentication → Sign In / Providers → **Google** → bật, dán Client ID và Client Secret.
4. Supabase → Authentication → URL Configuration:
   - Site URL: `https://<tên-service>.onrender.com`
   - Redirect URLs: thêm `http://localhost:5173/**` và `https://<tên-service>.onrender.com/**`
5. Authentication → Sign In / Providers → **Email**: tắt. Server chỉ chấp nhận token đăng nhập Google.

## 3. Biến môi trường
Local: tạo `.env.local` (không commit) rồi chạy `set -a; . ./.env.local; set +a; npm run dev`.
Render: Dashboard → service → Environment.

| Biến | Ví dụ |
|---|---|
| `DATABASE_URL` | `postgresql://postgres.<ref>:<mật khẩu>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | `eyJ…` hoặc `sb_publishable_…` |
| `ADMIN_EMAILS` | `ban@gmail.com` |

Server tự chạy migration khi khởi động. Muốn có 24 sạp mẫu: `DATABASE_URL=… npm run db:seed`.
```

- [ ] **Step 2: Bảo đảm `.env.local` không bị commit.** Thêm một dòng vào `.gitignore`:

```
.env*
```

- [ ] **Step 3: `render.yaml`.** Thêm vào `envVars`. `sync: false` nghĩa là Render hỏi giá trị khi tạo service và không lưu giá trị trong repo.

```yaml
      - key: DATABASE_URL
        sync: false
      - key: SUPABASE_URL
        sync: false
      - key: SUPABASE_ANON_KEY
        sync: false
      - key: ADMIN_EMAILS
        sync: false
```

- [ ] **Step 4: `README.md`.**
  - Trong phần "Deploy lên Render", thêm một dòng: "Cần Supabase cho sạp và đăng nhập: xem `docs/supabase-setup.md`."
  - Trong phần "Cấu trúc", thêm các file mới: `server/env.ts`, `server/db/`, `server/catalog.ts`, `server/auth.ts`, `server/api/public.ts`, `server/world.ts`, `shared/catalog.ts`, `client/src/api.ts`, `client/src/auth.ts`.
  - Thêm mục "Test": `npm run test:db` (một lần, cần Docker), rồi `npm test`.

- [ ] **Step 5: Commit**

```bash
git add docs/supabase-setup.md .gitignore render.yaml README.md
git commit -m "Tài liệu cài Supabase + Google OAuth; biến môi trường trên Render"
```

- [ ] **Step 6: Kiểm tra với Supabase thật (cần người dùng làm `docs/supabase-setup.md` trước)**
  1. `set -a; . ./.env.local; set +a; npm run db:seed && npm run dev`
  2. Mở `http://localhost:5173`, bấm **Đăng nhập Google**, đăng nhập. Sau khi quay về trang: HUD hiện tên Google và nút "Đăng xuất"; form vào chợ đã điền sẵn tên.
  3. Trong Supabase → Table editor → `users`: có một dòng với email của bạn, `role = admin` (vì email nằm trong `ADMIN_EMAILS`).
  4. Bấm Đăng xuất → nút "Đăng nhập Google" hiện lại.

---

## Các bước sau (mỗi bước một kế hoạch riêng, viết sau khi bước trước xong)

- **Bước 2 – Admin:** `requireRole`; API `/api/admin/stalls`, `/api/admin/users`, `/api/admin/aoi`; message `catalog` vào room để client tải lại; trang `/admin` bằng Preact với tab Sạp, Người dùng, **Cài đặt (bật/tắt AOI, số người, bán kính, dùng lại `server/aoiSettings.ts`)**; nút **Admin** trên HUD; xóa `server/admin.ts` và `ADMIN_TOKEN`.
- **Bước 3 – Người bán:** `ImageStore`, signed upload, trang `/seller`, nút **Quản lý sạp**.
- **Bước 4 – Người mua:** mô hình theo loại sản phẩm, bảng menu, raycast, popup.
- **Bước 5 – Người bán trong chợ:** `onAuth`, `stall`/`pose`/`presence`, ngồi và đứng.
- **Bước 6 – Banner:** upload, duyệt, hiển thị có giới hạn.
