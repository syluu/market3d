# Hệ thống sạp – Bước 3: Trang người bán và upload ảnh – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người bán (đăng nhập Google, có sạp) có trang `/seller/` để quản lý sản phẩm (tên, giá, mô tả, loại, tối đa 10 ảnh, bày trên quầy) và ảnh menu (tối đa 5). Ảnh được nén trên trình duyệt rồi upload thẳng lên Supabase Storage qua signed URL. Mọi thay đổi hiện ngay trong chợ 3D (đồ trên quầy, version của sạp). Trên HUD của chợ có nút **Quản lý sạp**.

**Architecture:**
- Server thêm `ImageStore` (`server/imageStore.ts`): một interface, một bản Supabase dùng khóa service role, và một bản trong RAM cho test. Khi khởi động, server tạo hoặc cập nhật hai bucket `public-images` và `pending`.
- Hàm DB cho người bán nằm trong `server/seller/*.ts` (sản phẩm, sạp và menu, upload, dọn ảnh mồ côi). Mọi thao tác ghi đều khóa dòng sạp (`for update`), nên các giới hạn (5 món trên quầy, 10 ảnh, 5 ảnh menu) đúng cả khi bấm nhanh liên tục.
- Router `/api/seller/*` và `/api/uploads/*` (`server/api/seller.ts`) chạy sau `auth.required` và `requireStall`, có giới hạn tốc độ trong RAM. Ghi xong thì `await catalog.reload()`; ETag đổi nên phòng chơi được báo như ở bước 2.
- Luồng upload: trình duyệt nén ảnh thành WebP (1600 px và 400 px) → `POST /api/uploads` nhận đường dẫn và hai signed URL → `PUT` hai file bằng `XMLHttpRequest` để có tiến độ → `POST /api/uploads/confirm`. Server kiểm tra hai file có thật và ≤ 2 MB rồi mới ghi vào DB.
- Trang `/seller/` là một trang Vite riêng, viết bằng Preact + `htm` giống `/admin/`. Trang dùng lại `client/src/admin/html.ts` và `client/src/admin/admin.css`.

**Tech Stack:** như bước 2. Không thêm package: `@supabase/supabase-js` 2.119.2 đã có (Storage API nằm trong `@supabase/storage-js` 2.119.2 đi kèm).

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md` mục 4 (bảng `products`, đường dẫn ảnh, bucket), 6 (API người bán, giới hạn tốc độ), 9 (`/seller`, luồng upload, dọn file mồ côi), 10 (xử lý lỗi), 11 (kiểm thử), 12 (bước 3).

**Khác spec:**
- Sắp xếp sản phẩm và ảnh dùng nút ↑ ↓ / ‹ › thay cho kéo thả. Dùng được trên điện thoại và không cần thêm thư viện.
- Trang `/seller/` **không** có phần Trang phục. Trang phục đã sửa được ngay trong chợ (nút Trang phục) và được lưu theo tài khoản qua `PATCH /api/me`.
- Banner (upload `kind: 'banner'`, phần Banner trên trang) để sang bước 6, cùng phần duyệt banner. `GET /api/seller/stall` đã trả `bannerStatus` để bước 6 dùng.
- Thêm giới hạn **100 sản phẩm mỗi sạp** (`PRODUCTS_MAX`). Spec không nêu, nhưng cần chặn để danh sách và dung lượng Storage không phình vô hạn.
- Sản phẩm mới phải **Lưu** trước rồi mới thêm ảnh, vì đường dẫn ảnh chứa `productId`.
- `POST /api/uploads` (xin vé) tính vào giới hạn 30 lần/phút. `POST /api/uploads/confirm` tính vào giới hạn ghi 60 lần/phút, để một ảnh chỉ tốn một lượt "upload".
- Dọn file mồ côi bước này chỉ quét bucket `public-images` (prefix `stalls/`). Bucket `pending` chỉ chứa banner nên để sang bước 6. Thêm hai lớp an toàn: đặt `IMAGE_CLEANUP=0` để tắt, và job tự bỏ qua nếu định xóa hơn một nửa số file (nhiều khả năng DB và Storage thuộc hai project khác nhau).
- Trang là `client/seller/index.html` (giống `client/admin/index.html`), không phải `client/seller.html`.
- Migration `005_seller_limits.sql` thêm ràng buộc ở DB (giá ≤ 1e9, ≤ 10 ảnh mỗi sản phẩm, ≤ 5 ảnh menu), như một lớp chặn thứ hai sau API.

**Sửa nốt hai chỗ còn lại của bước "bắt buộc đăng nhập":**
- Màn hình hẹp (< 560 px) vẫn hiện tên người dùng (rút gọn bằng "…") để còn bấm đổi tên được. Trước đây tên bị ẩn hẳn.
- `/api/me` trả 403 (tài khoản bị khóa) hoặc 409 (email đã gắn với tài khoản khác): thẻ "Vào chợ" hiện nút **Đăng xuất** thay cho nút Đăng nhập Google. Đăng nhập lại cũng không giải quyết được hai lỗi này.

**Phối hợp với kế hoạch đơn hàng (làm song song):**
- Migration của bước này đặt tên `005_seller_limits.sql`, không trùng tên với `004_orders.sql` của kế hoạch đơn hàng. Hai migration không phụ thuộc nhau. Nếu cả hai cùng nhắm số 005, đổi số của file làm sau, miễn là tên file khác nhau.
- Hàm `requireStall` trong `server/auth.ts` giữ đúng tên và chữ ký mà kế hoạch đơn hàng dùng. Nếu kế hoạch đó đã thêm trước thì giữ bản có kiểm tra vai trò ở Task 6, không thêm lần thứ hai.
- `sellerApiRoutes` trả về router `/api/seller`. Route người bán của kế hoạch đơn hàng nên gắn vào router này, thay vì tạo router thứ hai cũng gắn ở `/api/seller` (như vậy JWT bị kiểm tra hai lần cho mỗi request).
- Trang `/seller/` có `type Tab`, mảng `TABS` và hàm `view(tab)` cùng khuôn với trang admin, để kế hoạch đơn hàng thêm tab được.
- Bước này **không** tạo `client/src/stallPopup.ts`; file đó thuộc bước 4.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `shared/seller.ts` (+ test) | Tạo | Giới hạn, kiểu dữ liệu API người bán, `thumbPath`, `formatVnd` |
| `server/db/migrations/005_seller_limits.sql` | Tạo | Ràng buộc giá, số ảnh sản phẩm, số ảnh menu |
| `server/db/migrate.test.ts` | Sửa | Test ràng buộc 005 |
| `server/validate.ts` | Sửa | Export `asObject` |
| `server/seller/validate.ts` (+ test) | Tạo | Kiểm tra body: sản phẩm, danh sách id, menu, upload |
| `server/imageStore.ts` (+ test) | Tạo | Interface `ImageStore`, `SupabaseImageStore`, tạo/cập nhật bucket |
| `server/test/imageStore.ts` | Tạo | `MemoryImageStore` cho test |
| `server/test/seller.ts` | Tạo | Dữ liệu mẫu cho test: 2 người bán có sạp, 1 người dùng |
| `server/seller/products.ts` (+ test) | Tạo | Tạo, sửa, xóa, sắp xếp sản phẩm; khóa sạp; tăng version |
| `server/seller/stall.ts` | Tạo | `getSellerView`, `setMenu` (test chung file với products) |
| `server/seller/paths.ts` (+ test) | Tạo | Đường dẫn ảnh, kiểm tra ảnh thuộc sạp, thêm bản `_s` |
| `server/seller/uploads.ts` (+ test) | Tạo | Cấp vé upload, xác nhận upload |
| `server/seller/cleanup.ts` (+ test) | Tạo | Dọn ảnh mồ côi (hàm thuần) và lịch chạy |
| `server/rateLimit.ts` (+ test) | Tạo | Giới hạn tốc độ theo người dùng, trả 429 |
| `server/api/handle.ts` | Tạo | `handle()` dùng chung: lỗi nghiệp vụ → 400/404/409 |
| `server/api/admin.ts` | Sửa | Dùng `handle` từ `handle.ts` |
| `server/auth.ts` | Sửa | Thêm `requireStall` |
| `server/api/seller.ts` (+ test) | Tạo | Router `/api/seller/*` và `/api/uploads/*` |
| `server/env.ts`, `server/index.ts` | Sửa | `SUPABASE_SERVICE_ROLE_KEY`, `IMAGE_CLEANUP`; gắn router, bucket, job dọn ảnh |
| `client/src/ui/imageResize.ts` (+ test) | Tạo | Nén ảnh thành WebP 1600/400 px |
| `client/src/ui/upload.ts` | Tạo | PUT có tiến độ (XHR), luồng vé → PUT → confirm |
| `client/vite.config.ts` | Sửa | Thêm trang `seller/index.html` |
| `client/seller/index.html` | Tạo | Trang Quản lý sạp |
| `client/src/seller/{main,app,stall,products,productForm,images,menu}.ts`, `seller.css` | Tạo | Giao diện người bán |
| `client/index.html`, `client/src/main.ts`, `client/src/style.css` | Sửa | Nút Quản lý sạp; tên ở màn hẹp; nút Đăng xuất khi bị khóa |
| `README.md`, `docs/supabase-setup.md`, `render.yaml` | Sửa | Tài liệu, biến môi trường mới |

Mọi lệnh dưới đây chạy từ thư mục gốc repo. Postgres test (`market3d-pg`, cổng 54329) phải đang chạy (`npm run test:db` nếu chưa). **Không test nào gọi Supabase thật**: Storage dùng `MemoryImageStore` hoặc `fetch` giả.

---

### Task 1: Kiểu dữ liệu người bán và migration 005

**Files:** Tạo `shared/seller.ts`, `shared/seller.test.ts`, `server/db/migrations/005_seller_limits.sql`. Sửa `server/db/migrate.test.ts`.

- [ ] **Step 1: Viết test trước** – `shared/seller.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { formatVnd, thumbPath } from "./seller.ts";

describe("shared/seller", () => {
  it("thumbPath: <uuid>.webp → <uuid>_s.webp", () => {
    expect(thumbPath("stalls/1/menu/ab-cd.webp")).toBe("stalls/1/menu/ab-cd_s.webp");
  });
  it("formatVnd theo vi-VN", () => {
    expect(formatVnd(25000)).toBe("25.000 ₫");
    expect(formatVnd(0)).toBe("0 ₫");
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run shared/seller.test.ts`
Expected: FAIL vì không tìm thấy `./seller.ts`.

- [ ] **Step 3: Tạo `shared/seller.ts`**

```ts
import type { CategoryId } from "./catalog.ts";

export const PRODUCT_NAME_MAX = 80;
export const PRODUCT_DESC_MAX = 2000;
/** Giá (đồng) là số nguyên 0…1 tỷ. */
export const PRICE_MAX = 1_000_000_000;
/** Spec không nêu; chặn để danh sách và Storage không phình vô hạn. */
export const PRODUCTS_MAX = 100;
export const PRODUCT_IMAGES_MAX = 10;
export const MENU_IMAGES_MAX = 5;
/** Số món tối đa bày trên quầy mỗi sạp. */
export const COUNTER_MAX = 5;
/** Giới hạn mỗi file (khớp file_size_limit của bucket). */
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const IMAGE_FULL_PX = 1600;
export const IMAGE_THUMB_PX = 400;
export const IMAGE_QUALITY = 0.82;

/** Mỗi ảnh là hai file `<uuid>.webp` và `<uuid>_s.webp`. DB chỉ lưu đường dẫn bản lớn. */
export const thumbPath = (path: string) => path.replace(/\.webp$/, "_s.webp");

export function formatVnd(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(n) + " ₫";
}

export interface SellerProduct {
  id: number;
  name: string;
  price: number;
  description: string;
  category: CategoryId;
  /** Đường dẫn trong bucket public-images; phần tử đầu là ảnh chính. */
  imagePaths: string[];
  onCounter: boolean;
}

export type BannerStatus = "none" | "pending" | "approved" | "rejected";

export interface SellerStall {
  id: number;
  slot: number;
  code: string;
  name: string;
  awningColor: number;
  version: number;
  menuPaths: string[];
  bannerStatus: BannerStatus;
  bannerRejectReason: string | null;
}

/** GET /api/seller/stall */
export interface SellerView {
  stall: SellerStall;
  products: SellerProduct[];
  /** false = server chưa có SUPABASE_SERVICE_ROLE_KEY → không upload được ảnh. */
  uploads: boolean;
}

/** Body tạo/sửa sản phẩm sau khi kiểm tra. imagePaths chỉ dùng khi sửa (đổi thứ tự, bớt ảnh). */
export interface ProductInput {
  name?: string;
  price?: number;
  description?: string;
  category?: CategoryId;
  onCounter?: boolean;
  imagePaths?: string[];
}

export type UploadTarget = { kind: "product"; productId: number } | { kind: "menu" };
export type UploadConfirm = UploadTarget & { path: string };

/** POST /api/uploads → vé upload: đường dẫn + signed URL cho bản lớn và bản nhỏ. */
export interface UploadTicket {
  path: string;
  uploadUrl: string;
  thumbUploadUrl: string;
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run shared/seller.test.ts`
Expected: PASS (2 test).

- [ ] **Step 5: Thêm test ràng buộc DB.** Thêm vào cuối khối `describe("migrate", …)` trong `server/db/migrate.test.ts`:

```ts
  it("005: chặn giá > 1 tỷ, > 10 ảnh mỗi sản phẩm, > 5 ảnh menu", async () => {
    const [s] = await db.sql<{ id: number }[]>`insert into stalls (slot, name) values (7, 'G') returning id`;
    await expect(db.sql`insert into products (stall_id, name, price, category) values (${s.id}, 'x', 1000000001, 'other')`)
      .rejects.toThrow(/products_price_max/);
    const eleven = Array.from({ length: 11 }, (_, i) => `a${i}.webp`);
    await expect(db.sql`insert into products (stall_id, name, price, category, image_paths)
      values (${s.id}, 'x', 1, 'other', ${eleven}::text[])`).rejects.toThrow(/products_images_max/);
    await expect(db.sql`update stalls set menu_paths = ${eleven.slice(0, 6)}::text[] where id = ${s.id}`)
      .rejects.toThrow(/stalls_menu_max/);
  });
```

- [ ] **Step 6: Chạy, phải thất bại**

Run: `npx vitest run server/db/migrate.test.ts`
Expected: FAIL ở test "005" vì các câu lệnh không bị chặn.

- [ ] **Step 7: Tạo `server/db/migrations/005_seller_limits.sql`**

```sql
-- Bước 3: chặn thêm ở DB các giới hạn mà API người bán đã kiểm tra (khớp shared/seller.ts).
alter table products add constraint products_price_max check (price <= 1000000000);
alter table products add constraint products_images_max check (cardinality(image_paths) <= 10);
alter table stalls add constraint stalls_menu_max check (cardinality(menu_paths) <= 5);
```

- [ ] **Step 8: Chạy, phải qua**

Run: `npx vitest run server/db/migrate.test.ts shared/seller.test.ts`
Expected: PASS (3 + 2 test).

- [ ] **Step 9: Commit**

```bash
git add shared/seller.ts shared/seller.test.ts server/db/migrations/005_seller_limits.sql server/db/migrate.test.ts
git commit -m "Người bán: kiểu dữ liệu API, giới hạn; migration 005 ràng buộc giá và số ảnh"
```

---

### Task 2: Kiểm tra đầu vào của API người bán

**Files:** Sửa `server/validate.ts`. Tạo `server/seller/validate.ts`, `server/seller/validate.test.ts`.

Quy tắc:
- Tên sản phẩm: gom khoảng trắng, 1–80 ký tự.
- Giá: số nguyên 0–1.000.000.000.
- Mô tả: đổi `\r\n` thành `\n`, cắt khoảng trắng hai đầu, tối đa 2000 ký tự.
- Loại phải nằm trong `CATEGORIES`. `onCounter` phải là boolean.
- Tạo sản phẩm thì bắt buộc có tên, giá và loại, và không nhận `imagePaths` (ảnh thêm qua `/api/uploads`). Sửa sản phẩm phải có ít nhất một trường.
- `imagePaths` tối đa 10 phần tử, `paths` của menu tối đa 5, `ids` tối đa 100. Không phần tử nào được trùng.
- `kind` của upload chỉ nhận `product` (kèm `productId`) hoặc `menu`. `banner` bị từ chối vì để sang bước 6.

- [ ] **Step 1: Export `asObject`.** Trong `server/validate.ts`, đổi dòng

```ts
function asObject(body: unknown): Record<string, unknown> {
```

thành

```ts
export function asObject(body: unknown): Record<string, unknown> {
```

- [ ] **Step 2: Viết test trước** – `server/seller/validate.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { parseIdList, parseMenuPaths, parseProductInput, parseUploadConfirm, parseUploadTarget } from "./validate.ts";
import { ValidationError } from "../validate.ts";

describe("parseProductInput", () => {
  it("create: đủ trường, gom khoảng trắng trong tên", () => {
    expect(parseProductInput({ name: "  Trà   sữa ", price: 25000, category: "drink" }, "create"))
      .toEqual({ name: "Trà sữa", price: 25000, category: "drink" });
  });

  it("create: thiếu tên, giá hoặc loại → lỗi", () => {
    expect(() => parseProductInput({ price: 1, category: "food" }, "create")).toThrow(/Thiếu tên/);
    expect(() => parseProductInput({ name: "A", category: "food" }, "create")).toThrow(/Thiếu giá/);
    expect(() => parseProductInput({ name: "A", price: 1 }, "create")).toThrow(/Thiếu loại/);
  });

  it("giới hạn: tên 80, mô tả 2000, giá nguyên 0–1e9, loại trong CATEGORIES", () => {
    const ok = { name: "A", price: 0, category: "other" };
    const max = { ...ok, name: "x".repeat(80), price: 1_000_000_000, description: "d".repeat(2000) };
    expect(parseProductInput(max, "create").price).toBe(1_000_000_000);
    for (const bad of [
      { name: "x".repeat(81) }, { name: "   " }, { name: 5 },
      { price: -1 }, { price: 1_000_000_001 }, { price: 1.5 }, { price: "100" },
      { description: "d".repeat(2001) }, { category: "car" }, { onCounter: "yes" },
    ]) {
      expect(() => parseProductInput({ ...ok, ...bad }, "create")).toThrow(ValidationError);
    }
  });

  it("mô tả: đổi \\r\\n thành \\n, cắt khoảng trắng hai đầu", () => {
    expect(parseProductInput({ description: " a\r\nb " }, "update")).toEqual({ description: "a\nb" });
  });

  it("imagePaths: chỉ khi sửa, tối đa 10, không trùng; sửa rỗng → lỗi", () => {
    expect(parseProductInput({ imagePaths: ["a.webp", "b.webp"] }, "update")).toEqual({ imagePaths: ["a.webp", "b.webp"] });
    expect(() => parseProductInput({ imagePaths: ["a", "a"] }, "update")).toThrow(/trùng/);
    expect(() => parseProductInput({ imagePaths: Array.from({ length: 11 }, (_, i) => `${i}`) }, "update"))
      .toThrow(ValidationError);
    expect(() => parseProductInput({ name: "A", price: 1, category: "food", imagePaths: [] }, "create"))
      .toThrow(ValidationError);
    expect(() => parseProductInput({}, "update")).toThrow(/Không có gì/);
  });
});

describe("danh sách và upload", () => {
  it("parseIdList: id nguyên dương, không trùng", () => {
    expect(parseIdList({ ids: [3, 1, 2] })).toEqual([3, 1, 2]);
    for (const b of [{ ids: [1, 1] }, { ids: [0] }, { ids: "1,2" }, {}]) {
      expect(() => parseIdList(b)).toThrow(ValidationError);
    }
  });

  it("parseMenuPaths: tối đa 5 ảnh", () => {
    expect(parseMenuPaths({ paths: [] })).toEqual([]);
    expect(() => parseMenuPaths({ paths: ["1", "2", "3", "4", "5", "6"] })).toThrow(ValidationError);
  });

  it("parseUploadTarget / parseUploadConfirm", () => {
    expect(parseUploadTarget({ kind: "product", productId: 7 })).toEqual({ kind: "product", productId: 7 });
    expect(parseUploadTarget({ kind: "menu", productId: 7 })).toEqual({ kind: "menu" });
    expect(() => parseUploadTarget({ kind: "banner" })).toThrow(ValidationError);
    expect(() => parseUploadTarget({ kind: "product" })).toThrow(ValidationError);
    expect(parseUploadConfirm({ kind: "menu", path: "stalls/1/menu/x.webp" }))
      .toEqual({ kind: "menu", path: "stalls/1/menu/x.webp" });
    expect(() => parseUploadConfirm({ kind: "menu" })).toThrow(ValidationError);
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/seller/validate.test.ts`
Expected: FAIL vì không tìm thấy `./validate.ts`.

- [ ] **Step 4: Tạo `server/seller/validate.ts`**

```ts
import { isCategory } from "../../shared/catalog.ts";
import {
  MENU_IMAGES_MAX, PRICE_MAX, PRODUCT_DESC_MAX, PRODUCT_IMAGES_MAX, PRODUCT_NAME_MAX, PRODUCTS_MAX,
  type ProductInput, type UploadConfirm, type UploadTarget,
} from "../../shared/seller.ts";
import { asObject, ValidationError } from "../validate.ts";

const PATH_MAX = 200;
const ID_MAX = 999_999_999;

function intIn(v: unknown, min: number, max: number, msg: string): number {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new ValidationError(msg);
  return v as number;
}

/** Mảng tối đa `max` phần tử, không trùng; mỗi phần tử kiểm tra bằng `item`. */
function uniqueList<T>(v: unknown, max: number, item: (x: unknown) => T, what: string): T[] {
  if (!Array.isArray(v) || v.length > max) throw new ValidationError(`${what} phải là danh sách tối đa ${max} phần tử`);
  const out = v.map(item);
  if (new Set(out).size !== out.length) throw new ValidationError(`${what} bị trùng`);
  return out;
}

const pathItem = (x: unknown): string => {
  if (typeof x !== "string" || !x || x.length > PATH_MAX) throw new ValidationError("Đường dẫn ảnh không hợp lệ");
  return x;
};

export function parseProductInput(body: unknown, mode: "create" | "update"): ProductInput {
  const b = asObject(body);
  const out: ProductInput = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string") throw new ValidationError("Tên sản phẩm không hợp lệ");
    const n = b.name.replace(/\s+/g, " ").trim();
    if (!n || n.length > PRODUCT_NAME_MAX) throw new ValidationError(`Tên sản phẩm cần 1–${PRODUCT_NAME_MAX} ký tự`);
    out.name = n;
  }
  if (b.price !== undefined) out.price = intIn(b.price, 0, PRICE_MAX, `Giá phải là số nguyên từ 0 đến ${PRICE_MAX}`);
  if (b.description !== undefined) {
    if (typeof b.description !== "string") throw new ValidationError("Mô tả không hợp lệ");
    const d = b.description.replace(/\r\n?/g, "\n").trim();
    if (d.length > PRODUCT_DESC_MAX) throw new ValidationError(`Mô tả tối đa ${PRODUCT_DESC_MAX} ký tự`);
    out.description = d;
  }
  if (b.category !== undefined) {
    if (!isCategory(b.category)) throw new ValidationError("Loại sản phẩm không hợp lệ");
    out.category = b.category;
  }
  if (b.onCounter !== undefined) {
    if (typeof b.onCounter !== "boolean") throw new ValidationError("onCounter phải là true/false");
    out.onCounter = b.onCounter;
  }
  if (b.imagePaths !== undefined) {
    if (mode === "create") throw new ValidationError("Thêm ảnh bằng /api/uploads sau khi tạo sản phẩm");
    out.imagePaths = uniqueList(b.imagePaths, PRODUCT_IMAGES_MAX, pathItem, "Danh sách ảnh");
  }
  if (mode === "create") {
    if (out.name === undefined) throw new ValidationError("Thiếu tên sản phẩm");
    if (out.price === undefined) throw new ValidationError("Thiếu giá");
    if (out.category === undefined) throw new ValidationError("Thiếu loại sản phẩm");
  } else if (Object.keys(out).length === 0) {
    throw new ValidationError("Không có gì để cập nhật");
  }
  return out;
}

/** PUT /api/seller/products/order → { ids } */
export function parseIdList(body: unknown): number[] {
  return uniqueList(asObject(body).ids, PRODUCTS_MAX, (x) => intIn(x, 1, ID_MAX, "id không hợp lệ"), "Danh sách sản phẩm");
}

/** PUT /api/seller/menu → { paths } */
export function parseMenuPaths(body: unknown): string[] {
  return uniqueList(asObject(body).paths, MENU_IMAGES_MAX, pathItem, "Danh sách ảnh menu");
}

/** POST /api/uploads → { kind: 'product', productId } | { kind: 'menu' }. Banner để bước 6. */
export function parseUploadTarget(body: unknown): UploadTarget {
  const b = asObject(body);
  if (b.kind === "product") return { kind: "product", productId: intIn(b.productId, 1, ID_MAX, "productId không hợp lệ") };
  if (b.kind === "menu") return { kind: "menu" };
  throw new ValidationError("kind phải là product hoặc menu");
}

/** POST /api/uploads/confirm → như trên, kèm path. Thư mục của path được kiểm tra ở uploads.ts. */
export function parseUploadConfirm(body: unknown): UploadConfirm {
  const target = parseUploadTarget(body);
  return { ...target, path: pathItem(asObject(body).path) };
}
```

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run server/seller/validate.test.ts server/validate.test.ts`
Expected: PASS (seller/validate: 8 test; validate.test không đổi).

- [ ] **Step 6: Commit**

```bash
git add server/validate.ts server/seller/validate.ts server/seller/validate.test.ts
git commit -m "Người bán: kiểm tra đầu vào sản phẩm, menu, sắp xếp, upload"
```

---

### Task 3: `ImageStore`, bản Supabase và bản trong RAM

**Files:** Tạo `server/imageStore.ts`, `server/imageStore.test.ts`, `server/test/imageStore.ts`.

API Storage đã đối chiếu với `node_modules/@supabase/storage-js/dist/index.d.mts` (bản 2.119.2):
- `createSignedUploadUrl(path)` trả `{ signedUrl, token, path }`. URL có hạn 2 giờ và không cho ghi đè (trừ khi truyền `upsert`). Mã nguồn ở `index.mjs`: `async createSignedUploadUrl`.
- `info(path)` trả `size` (`FileObjectV2`). `exists(path)` trả `false` khi Storage báo không có key (`NoSuchKey`, hoặc 404 không kèm mã lỗi), còn lỗi khác thì throw (`index.mjs`: `async exists`).
- `list(prefix, { limit, offset, sortBy })` chỉ liệt kê một cấp. Thư mục có `id === null`, file có `metadata.size` và `created_at`. Muốn duyệt hết phải gọi đệ quy. `listV2` đang ghi `@experimental` nên không dùng.
- `remove(paths)` gửi một lệnh `DELETE` cho nhiều file. `copy(from, to, { destinationBucket })` chép được sang bucket khác (bước 6 cần để duyệt banner).
- `getBucket`, `createBucket(id, { public, fileSizeLimit, allowedMimeTypes })`, `updateBucket(id, { … })`.
- Hàm `createClient(url, key, { global: { fetch } })` cho truyền `fetch` riêng, nên test dùng `fetch` giả và không gọi mạng.

- [ ] **Step 1: Viết test trước** – `server/imageStore.test.ts` (kiểm tra bản Supabase gọi đúng REST API, dùng `fetch` giả)

```ts
import { describe, expect, it } from "vitest";
import { SupabaseImageStore } from "./imageStore.ts";

const BASE = "https://x.supabase.co";
interface Call { method: string; path: string; body: any }
type Reply = { status?: number; json: unknown };

/** fetch giả cho Storage API: ghi lại từng request, trả JSON theo hàm route. */
function fakeFetch(route: (c: Call) => Reply) {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const c: Call = {
      method: init.method ?? "GET",
      path: url.pathname + url.search,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(c);
    const r = route(c);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { calls, store: new SupabaseImageStore(BASE, "service-test-key", fetch as typeof globalThis.fetch) };
}

const ok = (json: unknown): Reply => ({ json });
const NOT_FOUND: Reply = { status: 404, json: { statusCode: "404", error: "not_found", message: "Object not found" } };

describe("SupabaseImageStore", () => {
  it("createSignedUpload: trả URL ký sẵn đầy đủ", async () => {
    const { store } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/upload/sign/public-images/stalls/1/menu/a.webp"
        ? ok({ url: "/object/upload/sign/public-images/stalls/1/menu/a.webp?token=tok" })
        : NOT_FOUND);
    expect(await store.createSignedUpload("public-images", "stalls/1/menu/a.webp"))
      .toEqual({ url: `${BASE}/storage/v1/object/upload/sign/public-images/stalls/1/menu/a.webp?token=tok` });
  });

  it("size: có file → số byte; không có → null; lỗi khác → throw", async () => {
    const { store } = fakeFetch((c) => {
      if (c.path === "/storage/v1/object/info/public-images/a.webp") return ok({ id: "1", name: "a.webp", size: 1234 });
      if (c.path === "/storage/v1/object/info/public-images/boom.webp") {
        return { status: 500, json: { statusCode: "500", error: "internal", message: "boom" } };
      }
      return NOT_FOUND;
    });
    expect(await store.size("public-images", "a.webp")).toBe(1234);
    expect(await store.size("public-images", "none.webp")).toBeNull();
    await expect(store.size("public-images", "boom.webp")).rejects.toThrow();
  });

  it("list: duyệt đệ quy các thư mục, trả đường dẫn đầy đủ", async () => {
    const tree: Record<string, unknown[]> = {
      stalls: [{ name: "1", id: null, created_at: null, metadata: null }],
      "stalls/1": [{ name: "menu", id: null, created_at: null, metadata: null }],
      "stalls/1/menu": [{ name: "a.webp", id: "f1", created_at: "2026-11-01T00:00:00Z", metadata: { size: 10 } }],
    };
    const { store } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/list/public-images" ? ok(tree[c.body.prefix] ?? []) : NOT_FOUND);
    expect(await store.list("public-images", "stalls/"))
      .toEqual([{ path: "stalls/1/menu/a.webp", size: 10, createdAt: new Date("2026-11-01T00:00:00Z") }]);
  });

  it("remove: một lệnh DELETE, danh sách rỗng thì không gọi; copy sang bucket khác", async () => {
    const { store, calls } = fakeFetch(() => ok([]));
    await store.remove("public-images", []);
    expect(calls).toEqual([]);
    await store.remove("public-images", ["a.webp", "a_s.webp"]);
    await store.copy("pending", "x.webp", "public-images", "y.webp");
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["DELETE", "/storage/v1/object/public-images", { prefixes: ["a.webp", "a_s.webp"] }],
      ["POST", "/storage/v1/object/copy", expect.objectContaining({
        bucketId: "pending", sourceKey: "x.webp", destinationKey: "y.webp", destinationBucket: "public-images",
      })],
    ]);
  });

  it("ensureBuckets: bucket có rồi thì cập nhật, chưa có thì tạo (2 MB, webp/jpeg/png)", async () => {
    const { store, calls } = fakeFetch((c) =>
      c.method === "GET" && c.path === "/storage/v1/bucket/pending" ? NOT_FOUND : ok({ name: "x" }));
    await store.ensureBuckets();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /storage/v1/bucket/public-images", "PUT /storage/v1/bucket/public-images",
      "GET /storage/v1/bucket/pending", "POST /storage/v1/bucket",
    ]);
    const limits = { file_size_limit: 2097152, allowed_mime_types: ["image/webp", "image/jpeg", "image/png"] };
    expect(calls[1].body).toMatchObject({ public: true, ...limits });
    expect(calls[3].body).toMatchObject({ id: "pending", public: false, ...limits });
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/imageStore.test.ts`
Expected: FAIL vì không tìm thấy `./imageStore.ts`.

- [ ] **Step 3: Tạo `server/imageStore.ts`**

```ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_MAX_BYTES } from "../shared/seller.ts";

export const PUBLIC_BUCKET = "public-images";
export const PENDING_BUCKET = "pending";
export type Bucket = typeof PUBLIC_BUCKET | typeof PENDING_BUCKET;

const ALLOWED_MIME = ["image/webp", "image/jpeg", "image/png"];
const PAGE = 1000;

export interface StoredObject { path: string; size: number; createdAt: Date }

/** Kho ảnh. Bản thật là Supabase Storage (khóa service role, chỉ ở server); test dùng MemoryImageStore. */
export interface ImageStore {
  /** URL để trình duyệt PUT file (hạn 2 giờ, không ghi đè file đã có). Token nằm sẵn trong URL. */
  createSignedUpload(bucket: Bucket, path: string): Promise<{ url: string }>;
  /** Kích thước file (byte); null nếu không có file. */
  size(bucket: Bucket, path: string): Promise<number | null>;
  copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string): Promise<void>;
  /** Xóa nhiều file; file không tồn tại thì bỏ qua. */
  remove(bucket: Bucket, paths: string[]): Promise<void>;
  /** Mọi file dưới prefix (duyệt cả thư mục con). */
  list(bucket: Bucket, prefix: string): Promise<StoredObject[]>;
}

export class SupabaseImageStore implements ImageStore {
  private sb: SupabaseClient;

  /** fetchImpl chỉ dùng trong test (fetch giả). */
  constructor(supabaseUrl: string, serviceKey: string, fetchImpl?: typeof fetch) {
    this.sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
    });
  }

  private bucket(b: Bucket) { return this.sb.storage.from(b); }

  /** Tạo bucket nếu chưa có, hoặc đặt lại public/giới hạn cỡ/kiểu file nếu đã có. Gọi lúc server khởi động. */
  async ensureBuckets(): Promise<void> {
    for (const [id, isPublic] of [[PUBLIC_BUCKET, true], [PENDING_BUCKET, false]] as const) {
      const opts = { public: isPublic, fileSizeLimit: IMAGE_MAX_BYTES, allowedMimeTypes: ALLOWED_MIME };
      const found = await this.sb.storage.getBucket(id);
      const { error } = found.error
        ? await this.sb.storage.createBucket(id, opts)
        : await this.sb.storage.updateBucket(id, opts);
      if (error) throw new Error(`Bucket ${id}: ${error.message}`);
    }
  }

  async createSignedUpload(bucket: Bucket, path: string) {
    const { data, error } = await this.bucket(bucket).createSignedUploadUrl(path);
    if (error) throw error;
    return { url: data.signedUrl };
  }

  async size(bucket: Bucket, path: string): Promise<number | null> {
    const { data, error } = await this.bucket(bucket).info(path);
    // size có thể thiếu ở Storage cũ → 0; bucket đã chặn file > 2 MB nên vẫn an toàn.
    if (!error) return data.size ?? 0;
    // exists(): false khi Storage báo không có file; lỗi khác (mạng, khóa sai…) thì throw.
    const ex = await this.bucket(bucket).exists(path);
    if (ex.data === false) return null;
    throw error;
  }

  async copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string): Promise<void> {
    const { error } = await this.bucket(fromBucket).copy(from, to, { destinationBucket: toBucket });
    if (error) throw error;
  }

  async remove(bucket: Bucket, paths: string[]): Promise<void> {
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await this.bucket(bucket).remove(paths.slice(i, i + PAGE));
      if (error) throw error;
    }
  }

  async list(bucket: Bucket, prefix: string): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await this.bucket(bucket).list(dir, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw error;
        for (const f of data) {
          const path = dir ? `${dir}/${f.name}` : f.name;
          if (f.id === null) await walk(path); // thư mục
          else out.push({ path, size: f.metadata?.size ?? 0, createdAt: new Date(f.created_at ?? 0) });
        }
        if (data.length < PAGE) break;
      }
    };
    await walk(prefix.replace(/\/+$/, ""));
    return out;
  }
}
```

> Nếu typecheck báo lỗi kiểu ở `data.size` hoặc `f.metadata?.size`, mở `node_modules/@supabase/storage-js/dist/index.d.mts` (`interface FileObjectV2`, `interface FileObject`, `type Camelize`) và sửa đúng tên trường. Không ép `as any`.

- [ ] **Step 4: Tạo `server/test/imageStore.ts`** (bản giả cho test các task sau)

```ts
import type { Bucket, ImageStore, StoredObject } from "../imageStore.ts";

/** ImageStore trong RAM cho test: không gọi Supabase. `put` giả lập trình duyệt PUT file qua signed URL. */
export class MemoryImageStore implements ImageStore {
  private files = new Map<string, { size: number; createdAt: Date }>();
  private key = (b: Bucket, p: string) => `${b}/${p}`;

  put(bucket: Bucket, path: string, size = 1000, createdAt = new Date()) {
    this.files.set(this.key(bucket, path), { size, createdAt });
  }

  has(bucket: Bucket, path: string): boolean {
    return this.files.has(this.key(bucket, path));
  }

  async createSignedUpload(bucket: Bucket, path: string) {
    return { url: `https://storage.test/upload/sign/${bucket}/${path}?token=t` };
  }

  async size(bucket: Bucket, path: string) {
    return this.files.get(this.key(bucket, path))?.size ?? null;
  }

  async copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string) {
    const f = this.files.get(this.key(fromBucket, from));
    if (!f) throw new Error(`Không có file ${fromBucket}/${from}`);
    this.files.set(this.key(toBucket, to), { ...f });
  }

  async remove(bucket: Bucket, paths: string[]) {
    for (const p of paths) this.files.delete(this.key(bucket, p));
  }

  async list(bucket: Bucket, prefix: string): Promise<StoredObject[]> {
    const head = this.key(bucket, prefix);
    return [...this.files]
      .filter(([k]) => k.startsWith(head))
      .map(([k, f]) => ({ path: k.slice(bucket.length + 1), size: f.size, createdAt: f.createdAt }));
  }
}
```

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run server/imageStore.test.ts && npm run typecheck`
Expected: PASS (5 test), typecheck sạch.

- [ ] **Step 6: Commit**

```bash
git add server/imageStore.ts server/imageStore.test.ts server/test/imageStore.ts
git commit -m "ImageStore: Supabase Storage (signed upload, info, list đệ quy, xóa, chép, bucket) và bản trong RAM cho test"
```

---

### Task 4: Hàm DB cho sản phẩm, sạp và menu

**Files:** Tạo `server/test/seller.ts`, `server/seller/products.ts`, `server/seller/stall.ts`, `server/seller/products.test.ts`

Quy tắc:
- Mọi thao tác ghi chạy trong transaction và bắt đầu bằng `lockStall` (`select … for update` trên dòng sạp). Hai request cùng sạp vì vậy chạy lần lượt, và các phép đếm giới hạn không bị vượt.
- Mọi thao tác ghi đều tăng `stalls.version`.
- Sản phẩm của sạp khác, hoặc đã bị xóa, thì báo `NotFoundError` (404). Không tiết lộ rằng sản phẩm đó có tồn tại.
- `imagePaths` khi sửa chỉ được **đổi thứ tự hoặc bớt** ảnh đang có. Ảnh mới chỉ vào qua `confirmUpload`. Hàm trả về danh sách ảnh bị bỏ để router xóa file.
- Xóa sản phẩm là xóa mềm: đặt `on_counter = false` và trả về `image_paths` để xóa file.
- Sắp xếp phải gửi **đúng và đủ** id các sản phẩm đang có của sạp.

- [ ] **Step 1: Tạo `server/test/seller.ts`** (dữ liệu mẫu dùng chung cho test bước 3)

```ts
import type { Sql } from "../db/index.ts";

export const SELLER = "00000000-0000-0000-0000-0000000005e1";
export const SELLER2 = "00000000-0000-0000-0000-0000000005e2";
export const USER = "00000000-0000-0000-0000-0000000005e3";

/** Xóa sạch rồi tạo: SELLER có sạp ô 0 (A01), SELLER2 có sạp ô 1 (B01), USER không có sạp. */
export async function seedSellers(sql: Sql): Promise<{ stall: number; stall2: number }> {
  await sql`delete from products`;
  await sql`delete from stalls`;
  await sql`delete from users`;
  await sql`insert into users (id, email, display_name, role) values
    (${SELLER}, 'ban@x.vn', 'Chị Bán', 'seller'),
    (${SELLER2}, 'ban2@x.vn', 'Anh Bán', 'seller'),
    (${USER}, 'khach@x.vn', 'Khách', 'user')`;
  const [a] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (0, 'SẠP MỘT', ${SELLER}, 'ban@x.vn') returning id`;
  const [b] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (1, 'SẠP HAI', ${SELLER2}, 'ban2@x.vn') returning id`;
  return { stall: a.id, stall2: b.id };
}
```

- [ ] **Step 2: Viết test trước** – `server/seller/products.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createProduct, deleteProduct, reorderProducts, updateProduct } from "./products.ts";
import { getSellerView, setMenu } from "./stall.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { PRODUCTS_MAX } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { ({ stall, stall2 } = await seedSellers(db.sql)); });

const version = async (id: number) =>
  (await db.sql<{ version: number }[]>`select version from stalls where id = ${id}`)[0].version;
const item = (name: string, onCounter = false) => ({ name, price: 10000, category: "food" as const, onCounter });
const names = async () => (await getSellerView(db.sql, stall, true)).products.map((p) => p.name);

describe("sản phẩm", () => {
  it("tạo: thêm vào cuối danh sách, tăng version sạp", async () => {
    await createProduct(db.sql, stall, item("A"));
    const b = await createProduct(db.sql, stall, { ...item("B"), description: "ngon" });
    expect(b).toMatchObject({ name: "B", price: 10000, category: "food", description: "ngon", imagePaths: [], onCounter: false });
    expect(await names()).toEqual(["A", "B"]);
    expect(await version(stall)).toBe(3);
  });

  it("tối đa 5 món trên quầy, khi tạo và khi sửa", async () => {
    const first = await createProduct(db.sql, stall, item("Q0", true));
    for (let i = 1; i < 5; i++) await createProduct(db.sql, stall, item("Q" + i, true));
    await expect(createProduct(db.sql, stall, item("Q5", true))).rejects.toBeInstanceOf(ConflictError);
    const x = await createProduct(db.sql, stall, item("X"));
    await expect(updateProduct(db.sql, stall, x.id, { onCounter: true })).rejects.toThrow(/5 món/);
    // Món đang trên quầy vẫn sửa được (kể cả gửi lại onCounter: true).
    await updateProduct(db.sql, stall, first.id, { onCounter: true, name: "Q0b" });
    // Sạp khác không bị ảnh hưởng.
    await createProduct(db.sql, stall2, item("Y", true));
  });

  it("sửa: chỉ đổi trường gửi lên; imagePaths chỉ được bớt hoặc đổi thứ tự", async () => {
    const p = await createProduct(db.sql, stall, item("A"));
    await db.sql`update products set image_paths = ${["i/1.webp", "i/2.webp", "i/3.webp"]}::text[] where id = ${p.id}`;
    const r = await updateProduct(db.sql, stall, p.id, { price: 5, imagePaths: ["i/3.webp", "i/1.webp"] });
    expect(r.product).toMatchObject({ name: "A", price: 5, imagePaths: ["i/3.webp", "i/1.webp"] });
    expect(r.removed).toEqual(["i/2.webp"]);
    await expect(updateProduct(db.sql, stall, p.id, { imagePaths: ["i/9.webp"] })).rejects.toBeInstanceOf(ValidationError);
  });

  it("không sửa/xóa được sản phẩm của sạp khác hoặc đã xóa", async () => {
    const p = await createProduct(db.sql, stall2, item("B"));
    await expect(updateProduct(db.sql, stall, p.id, { price: 1 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteProduct(db.sql, stall, p.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await deleteProduct(db.sql, stall2, p.id)).toEqual([]);
    await expect(deleteProduct(db.sql, stall2, p.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("xóa: xóa mềm, bỏ khỏi quầy, trả ảnh để xóa file", async () => {
    const p = await createProduct(db.sql, stall, item("A", true));
    await db.sql`update products set image_paths = ${["i/1.webp"]}::text[] where id = ${p.id}`;
    expect(await deleteProduct(db.sql, stall, p.id)).toEqual(["i/1.webp"]);
    const [row] = await db.sql<{ deleted_at: Date | null; on_counter: boolean }[]>`
      select deleted_at, on_counter from products where id = ${p.id}`;
    expect(row.deleted_at).not.toBeNull();
    expect(row.on_counter).toBe(false);
    expect(await names()).toEqual([]);
  });

  it("sắp xếp: phải gửi đúng đủ id của sạp", async () => {
    const a = await createProduct(db.sql, stall, item("A"));
    const b = await createProduct(db.sql, stall, item("B"));
    const c = await createProduct(db.sql, stall, item("C"));
    await reorderProducts(db.sql, stall, [c.id, a.id, b.id]);
    expect(await names()).toEqual(["C", "A", "B"]);
    await expect(reorderProducts(db.sql, stall, [a.id, b.id])).rejects.toBeInstanceOf(ValidationError);
    const other = await createProduct(db.sql, stall2, item("Z"));
    await expect(reorderProducts(db.sql, stall, [a.id, b.id, other.id])).rejects.toBeInstanceOf(ValidationError);
  });

  it(`tối đa ${PRODUCTS_MAX} sản phẩm mỗi sạp`, async () => {
    await db.sql`insert into products (stall_id, name, price, category)
      select ${stall}, 'p' || g, 1, 'other' from generate_series(1, ${PRODUCTS_MAX}) g`;
    await expect(createProduct(db.sql, stall, item("X"))).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("sạp và menu", () => {
  it("getSellerView: thông tin sạp, mã ô, cờ upload", async () => {
    expect(await getSellerView(db.sql, stall, false)).toMatchObject({
      uploads: false, products: [],
      stall: { id: stall, slot: 0, code: "A01", name: "SẠP MỘT", menuPaths: [], bannerStatus: "none", bannerRejectReason: null },
    });
  });

  it("setMenu: chỉ bớt hoặc đổi thứ tự, trả ảnh bị bỏ, tăng version", async () => {
    await db.sql`update stalls set menu_paths = ${["m/1.webp", "m/2.webp"]}::text[] where id = ${stall}`;
    const v0 = await version(stall);
    expect(await setMenu(db.sql, stall, ["m/2.webp"])).toEqual({ menuPaths: ["m/2.webp"], removed: ["m/1.webp"] });
    expect(await version(stall)).toBe(v0 + 1);
    await expect(setMenu(db.sql, stall, ["m/9.webp"])).rejects.toBeInstanceOf(ValidationError);
  });
});
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/seller/products.test.ts`
Expected: FAIL vì không tìm thấy `./products.ts`.

- [ ] **Step 4: Tạo `server/seller/products.ts`**

```ts
import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import type { CategoryId } from "../../shared/catalog.ts";
import { COUNTER_MAX, PRODUCTS_MAX, type ProductInput, type SellerProduct } from "../../shared/seller.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

export type Tx = postgres.TransactionSql<{}>;

export interface ProductRow {
  id: number; name: string; price: number; description: string; category: CategoryId;
  image_paths: string[]; on_counter: boolean;
}

export const toSellerProduct = (r: ProductRow): SellerProduct => ({
  id: r.id, name: r.name, price: r.price, description: r.description, category: r.category,
  imagePaths: r.image_paths, onCounter: r.on_counter,
});

/**
 * Khóa dòng sạp đến hết transaction. Các thao tác ghi của cùng một sạp nhờ vậy chạy lần lượt,
 * nên phép đếm giới hạn (5 món trên quầy, 10 ảnh…) không bị vượt khi bấm nhanh liên tục.
 */
export async function lockStall(tx: Tx, stallId: number): Promise<void> {
  const [s] = await tx`select id from stalls where id = ${stallId} and deleted_at is null for update`;
  if (!s) throw new NotFoundError("Không có sạp");
}

export async function bumpVersion(tx: Tx, stallId: number): Promise<void> {
  await tx`update stalls set version = version + 1 where id = ${stallId}`;
}

async function assertCounterRoom(tx: Tx, stallId: number, exceptId: number) {
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from products
    where stall_id = ${stallId} and deleted_at is null and on_counter and id <> ${exceptId}`;
  if (n >= COUNTER_MAX) throw new ConflictError(`Đã có ${COUNTER_MAX} món bày trên quầy. Bỏ bớt một món trước.`);
}

async function findProduct(tx: Tx, stallId: number, id: number): Promise<ProductRow> {
  const [p] = await tx<ProductRow[]>`
    select * from products where id = ${id} and stall_id = ${stallId} and deleted_at is null`;
  if (!p) throw new NotFoundError("Không có sản phẩm");
  return p;
}

export type NewProduct = ProductInput & Required<Pick<ProductInput, "name" | "price" | "category">>;

export async function createProduct(sql: Sql, stallId: number, input: NewProduct): Promise<SellerProduct> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const [{ n, next }] = await tx<{ n: number; next: number }[]>`
      select count(*)::int as n, (coalesce(max(sort_order), -1) + 1)::int as next
      from products where stall_id = ${stallId} and deleted_at is null`;
    if (n >= PRODUCTS_MAX) throw new ConflictError(`Mỗi sạp tối đa ${PRODUCTS_MAX} sản phẩm`);
    if (input.onCounter) await assertCounterRoom(tx, stallId, 0);
    const [row] = await tx<ProductRow[]>`
      insert into products (stall_id, name, price, description, category, on_counter, sort_order)
      values (${stallId}, ${input.name}, ${input.price}, ${input.description ?? ""}, ${input.category},
              ${input.onCounter ?? false}, ${next})
      returning *`;
    await bumpVersion(tx, stallId);
    return toSellerProduct(row);
  });
}

/** Sửa sản phẩm. Trả kèm danh sách ảnh bị bỏ (để xóa file sau khi DB đã ghi xong). */
export async function updateProduct(
  sql: Sql, stallId: number, id: number, input: ProductInput,
): Promise<{ product: SellerProduct; removed: string[] }> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const cur = await findProduct(tx, stallId, id);
    if (input.onCounter && !cur.on_counter) await assertCounterRoom(tx, stallId, id);
    let removed: string[] = [];
    if (input.imagePaths) {
      const next = input.imagePaths;
      if (next.some((p) => !cur.image_paths.includes(p))) {
        throw new ValidationError("Danh sách ảnh có ảnh không thuộc sản phẩm này. Tải lại trang rồi thử lại.");
      }
      removed = cur.image_paths.filter((p) => !next.includes(p));
      await tx`update products set image_paths = ${next}::text[] where id = ${id}`;
    }
    const fields: Record<string, unknown> = {};
    if (input.name !== undefined) fields.name = input.name;
    if (input.price !== undefined) fields.price = input.price;
    if (input.description !== undefined) fields.description = input.description;
    if (input.category !== undefined) fields.category = input.category;
    if (input.onCounter !== undefined) fields.on_counter = input.onCounter;
    if (Object.keys(fields).length) {
      await tx`update products set ${tx(fields, ...Object.keys(fields))} where id = ${id}`;
    }
    await bumpVersion(tx, stallId);
    return { product: toSellerProduct(await findProduct(tx, stallId, id)), removed };
  });
}

/** Xóa mềm. Trả về ảnh của sản phẩm để xóa file. */
export async function deleteProduct(sql: Sql, stallId: number, id: number): Promise<string[]> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const [row] = await tx<{ image_paths: string[] }[]>`
      update products set deleted_at = now(), on_counter = false
      where id = ${id} and stall_id = ${stallId} and deleted_at is null
      returning image_paths`;
    if (!row) throw new NotFoundError("Không có sản phẩm");
    await bumpVersion(tx, stallId);
    return row.image_paths;
  });
}

/** Thứ tự mới: ids phải đúng và đủ các sản phẩm đang có của sạp. */
export async function reorderProducts(sql: Sql, stallId: number, ids: number[]): Promise<void> {
  await sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const rows = await tx<{ id: number }[]>`select id from products where stall_id = ${stallId} and deleted_at is null`;
    const cur = new Set(rows.map((r) => r.id));
    if (ids.length !== cur.size || ids.some((x) => !cur.has(x))) {
      throw new ValidationError("Danh sách sản phẩm không khớp. Tải lại trang rồi thử lại.");
    }
    await tx`
      update products p set sort_order = v.ord::int - 1
      from unnest(${ids}::int[]) with ordinality as v(id, ord)
      where p.id = v.id and p.stall_id = ${stallId}`;
    await bumpVersion(tx, stallId);
  });
}
```

- [ ] **Step 5: Tạo `server/seller/stall.ts`**

```ts
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { BannerStatus, SellerView } from "../../shared/seller.ts";
import { NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { toSellerProduct, type ProductRow } from "./products.ts";

interface StallRow {
  id: number; slot: number; name: string; awning_color: number; version: number;
  menu_paths: string[]; banner_status: BannerStatus; banner_reject_reason: string | null;
}

/** GET /api/seller/stall: sạp, sản phẩm (theo thứ tự), ảnh menu, trạng thái banner. */
export async function getSellerView(sql: Sql, stallId: number, uploads: boolean): Promise<SellerView> {
  const [s] = await sql<StallRow[]>`
    select id, slot, name, awning_color, version, menu_paths, banner_status, banner_reject_reason
    from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  const rows = await sql<ProductRow[]>`
    select * from products where stall_id = ${stallId} and deleted_at is null order by sort_order, id`;
  return {
    stall: {
      id: s.id, slot: s.slot, code: slotPosition(s.slot).code, name: s.name, awningColor: s.awning_color,
      version: s.version, menuPaths: s.menu_paths, bannerStatus: s.banner_status, bannerRejectReason: s.banner_reject_reason,
    },
    products: rows.map(toSellerProduct),
    uploads,
  };
}

/** Thứ tự mới hoặc bớt ảnh menu (ảnh mới chỉ vào qua confirmUpload). Trả kèm ảnh bị bỏ để xóa file. */
export async function setMenu(sql: Sql, stallId: number, paths: string[]): Promise<{ menuPaths: string[]; removed: string[] }> {
  return sql.begin(async (tx) => {
    const [s] = await tx<{ menu_paths: string[] }[]>`
      select menu_paths from stalls where id = ${stallId} and deleted_at is null for update`;
    if (!s) throw new NotFoundError("Không có sạp");
    if (paths.some((p) => !s.menu_paths.includes(p))) {
      throw new ValidationError("Danh sách ảnh menu có ảnh không thuộc sạp. Tải lại trang rồi thử lại.");
    }
    await tx`update stalls set menu_paths = ${paths}::text[], version = version + 1 where id = ${stallId}`;
    return { menuPaths: paths, removed: s.menu_paths.filter((p) => !paths.includes(p)) };
  });
}
```

- [ ] **Step 6: Chạy, phải qua**

Run: `npx vitest run server/seller/products.test.ts && npm run typecheck`
Expected: PASS (9 test), typecheck sạch.

> Nếu typecheck báo lỗi kiểu trả về của `sql.begin(...)` (ví dụ `UnwrapPromiseArray<…>`), khai báo kiểu cho callback (`async (tx): Promise<SellerProduct> => …`). Không ép `as any`.

- [ ] **Step 7: Commit**

```bash
git add server/test/seller.ts server/seller/products.ts server/seller/stall.ts server/seller/products.test.ts
git commit -m "Người bán: tạo/sửa/xóa/sắp xếp sản phẩm, tối đa 5 món trên quầy; xem sạp, sửa menu"
```

---

### Task 5: Đường dẫn ảnh, cấp vé upload và xác nhận upload

**Files:** Tạo `server/seller/paths.ts`, `server/seller/paths.test.ts`, `server/seller/uploads.ts`, `server/seller/uploads.test.ts`

Quy tắc:
- Đường dẫn ảnh do **server** tạo: `stalls/{stallId}/products/{productId}/{uuid}.webp` hoặc `stalls/{stallId}/menu/{uuid}.webp`. Bản nhỏ là `…_s.webp`.
- Khi confirm, đường dẫn phải nằm **đúng thư mục** của sạp người gọi, đúng sản phẩm (hoặc menu), và tên file phải là `uuid.webp`. Không nhận `../`, sạp khác, hay bản `_s`.
- Hai file phải có thật trong bucket và mỗi file ≤ 2 MB. Nếu quá cỡ, server xóa luôn hai file.
- Ảnh mới được thêm vào **cuối** danh sách. Gọi confirm lần nữa với cùng đường dẫn thì không thêm trùng.
- Giới hạn (10 ảnh mỗi sản phẩm, 5 ảnh menu) được kiểm tra khi cấp vé (để khỏi upload vô ích) và kiểm tra lại khi confirm (nhiều vé có thể được cấp cùng lúc).

- [ ] **Step 1: Viết test trước** – `server/seller/paths.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { isOwnImagePath, newImagePath, withThumbs } from "./paths.ts";
import { thumbPath } from "../../shared/seller.ts";

describe("đường dẫn ảnh", () => {
  it("newImagePath: đúng thư mục, tên uuid.webp", () => {
    expect(newImagePath(3, { kind: "product", productId: 12 })).toMatch(/^stalls\/3\/products\/12\/[0-9a-f-]{36}\.webp$/);
    expect(newImagePath(3, { kind: "menu" })).toMatch(/^stalls\/3\/menu\/[0-9a-f-]{36}\.webp$/);
  });

  it("isOwnImagePath: chặn sạp khác, sản phẩm khác, bản _s, ../", () => {
    const p = newImagePath(3, { kind: "product", productId: 12 });
    const file = p.slice(-41); // <uuid 36 ký tự>.webp
    expect(isOwnImagePath(p, 3, { kind: "product", productId: 12 })).toBe(true);
    expect(isOwnImagePath(p, 4, { kind: "product", productId: 12 })).toBe(false);
    expect(isOwnImagePath(p, 3, { kind: "product", productId: 13 })).toBe(false);
    expect(isOwnImagePath(p, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(thumbPath(p), 3, { kind: "product", productId: 12 })).toBe(false);
    expect(isOwnImagePath(`stalls/3/menu/../../4/menu/${file}`, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(`stalls/33/menu/${file}`, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(`stalls/3/menu/${file}`, 3, { kind: "menu" })).toBe(true);
  });

  it("withThumbs: thêm bản _s cho mỗi ảnh", () => {
    expect(withThumbs(["a/b.webp"])).toEqual(["a/b.webp", "a/b_s.webp"]);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/seller/paths.test.ts`
Expected: FAIL vì không tìm thấy `./paths.ts`.

- [ ] **Step 3: Tạo `server/seller/paths.ts`**

```ts
import { randomUUID } from "node:crypto";
import { thumbPath, type UploadTarget } from "../../shared/seller.ts";

/** Thư mục ảnh, ví dụ `stalls/3/products/12` hoặc `stalls/3/menu`. */
export function imageDir(stallId: number, t: UploadTarget): string {
  return t.kind === "product" ? `stalls/${stallId}/products/${t.productId}` : `stalls/${stallId}/menu`;
}

export function newImagePath(stallId: number, t: UploadTarget): string {
  return `${imageDir(stallId, t)}/${randomUUID()}.webp`;
}

const FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** Đường dẫn client gửi lên có đúng thư mục của sạp + sản phẩm/menu này không (chống ghi ảnh sang sạp khác). */
export function isOwnImagePath(path: string, stallId: number, t: UploadTarget): boolean {
  const dir = imageDir(stallId, t) + "/";
  return path.startsWith(dir) && FILE_RE.test(path.slice(dir.length));
}

/** Mỗi ảnh là hai file trong Storage. */
export const withThumbs = (paths: string[]) => paths.flatMap((p) => [p, thumbPath(p)]);
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run server/seller/paths.test.ts`
Expected: PASS (3 test).

- [ ] **Step 5: Viết test trước** – `server/seller/uploads.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmUpload, createUpload } from "./uploads.ts";
import { createProduct } from "./products.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { IMAGE_MAX_BYTES, thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, store: MemoryImageStore, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new MemoryImageStore();
});

const newProduct = async (s = stall) => (await createProduct(db.sql, s, { name: "A", price: 1, category: "food" })).id;
/** Giả lập trình duyệt đã PUT xong hai file theo vé. */
const putBoth = (path: string) => {
  store.put(PUBLIC_BUCKET, path, 5000);
  store.put(PUBLIC_BUCKET, thumbPath(path), 900);
};

describe("createUpload", () => {
  it("cấp đường dẫn trong thư mục của sạp và hai signed URL", async () => {
    const pid = await newProduct();
    const t = await createUpload(db.sql, store, stall, { kind: "product", productId: pid });
    expect(t.path).toMatch(new RegExp(`^stalls/${stall}/products/${pid}/[0-9a-f-]{36}\\.webp$`));
    expect(t.uploadUrl).toContain(t.path);
    expect(t.thumbUploadUrl).toContain(thumbPath(t.path));
  });

  it("sản phẩm của sạp khác → NotFound; menu đã đủ 5 ảnh → Conflict", async () => {
    const other = await newProduct(stall2);
    await expect(createUpload(db.sql, store, stall, { kind: "product", productId: other })).rejects.toBeInstanceOf(NotFoundError);
    await db.sql`update stalls set menu_paths = ${["1", "2", "3", "4", "5"].map((x) => `m/${x}.webp`)}::text[] where id = ${stall}`;
    await expect(createUpload(db.sql, store, stall, { kind: "menu" })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("confirmUpload", () => {
  it("đủ hai file → thêm vào cuối danh sách; gọi lại không thêm trùng; tăng version", async () => {
    const target = { kind: "product" as const, productId: await newProduct() };
    const t1 = await createUpload(db.sql, store, stall, target);
    const t2 = await createUpload(db.sql, store, stall, target);
    putBoth(t1.path);
    putBoth(t2.path);
    const [{ version: v0 }] = await db.sql<{ version: number }[]>`select version from stalls where id = ${stall}`;
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t1.path })).toEqual({ imagePaths: [t1.path] });
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t2.path })).toEqual({ imagePaths: [t1.path, t2.path] });
    expect(await confirmUpload(db.sql, store, stall, { ...target, path: t2.path })).toEqual({ imagePaths: [t1.path, t2.path] });
    const [{ version }] = await db.sql<{ version: number }[]>`select version from stalls where id = ${stall}`;
    expect(version).toBe(v0 + 2);
  });

  it("thiếu file → lỗi; file > 2 MB → lỗi và xóa cả hai file", async () => {
    const t = await createUpload(db.sql, store, stall, { kind: "menu" });
    store.put(PUBLIC_BUCKET, t.path, 1000); // chưa có bản _s
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toThrow(/chưa upload xong/);
    store.put(PUBLIC_BUCKET, thumbPath(t.path), IMAGE_MAX_BYTES + 1);
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toThrow(/2 MB/);
    expect(store.has(PUBLIC_BUCKET, t.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(t.path))).toBe(false);
  });

  it("đường dẫn của sạp khác hoặc sai thư mục → ValidationError", async () => {
    const t = await createUpload(db.sql, store, stall2, { kind: "menu" });
    putBoth(t.path);
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path })).rejects.toBeInstanceOf(ValidationError);
    const pid = await newProduct();
    const moved = t.path.replace(`stalls/${stall2}/`, `stalls/${stall}/`); // đúng sạp nhưng là thư mục menu
    await expect(confirmUpload(db.sql, store, stall, { kind: "product", productId: pid, path: moved }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("giới hạn được kiểm tra lại khi confirm (nhiều vé cấp cùng lúc)", async () => {
    const tickets = [];
    for (let i = 0; i < 6; i++) tickets.push(await createUpload(db.sql, store, stall, { kind: "menu" }));
    for (const t of tickets) putBoth(t.path);
    for (const t of tickets.slice(0, 5)) await confirmUpload(db.sql, store, stall, { kind: "menu", path: t.path });
    await expect(confirmUpload(db.sql, store, stall, { kind: "menu", path: tickets[5].path })).rejects.toBeInstanceOf(ConflictError);
    const pid = await newProduct();
    await db.sql`update products set image_paths = ${Array.from({ length: 10 }, (_, i) => `x/${i}.webp`)}::text[] where id = ${pid}`;
    await expect(createUpload(db.sql, store, stall, { kind: "product", productId: pid })).rejects.toThrow(/10 ảnh/);
  });
});
```

- [ ] **Step 6: Chạy, phải thất bại**

Run: `npx vitest run server/seller/uploads.test.ts`
Expected: FAIL vì không tìm thấy `./uploads.ts`.

- [ ] **Step 7: Tạo `server/seller/uploads.ts`**

```ts
import type { Sql } from "../db/index.ts";
import {
  IMAGE_MAX_BYTES, MENU_IMAGES_MAX, PRODUCT_IMAGES_MAX, thumbPath,
  type UploadConfirm, type UploadTarget, type UploadTicket,
} from "../../shared/seller.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { bumpVersion, lockStall, type Tx } from "./products.ts";
import { isOwnImagePath, newImagePath } from "./paths.ts";

const maxOf = (t: UploadTarget) => (t.kind === "product" ? PRODUCT_IMAGES_MAX : MENU_IMAGES_MAX);
const limitError = (t: UploadTarget) => new ConflictError(
  t.kind === "product" ? `Mỗi sản phẩm tối đa ${PRODUCT_IMAGES_MAX} ảnh` : `Menu tối đa ${MENU_IMAGES_MAX} ảnh`,
);

/** Ảnh hiện có của sản phẩm (phải thuộc sạp) hoặc của menu. */
async function currentPaths(q: Sql | Tx, stallId: number, t: UploadTarget): Promise<string[]> {
  if (t.kind === "product") {
    const [p] = await q<{ image_paths: string[] }[]>`
      select image_paths from products where id = ${t.productId} and stall_id = ${stallId} and deleted_at is null`;
    if (!p) throw new NotFoundError("Không có sản phẩm");
    return p.image_paths;
  }
  const [s] = await q<{ menu_paths: string[] }[]>`
    select menu_paths from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  return s.menu_paths;
}

/** Cấp vé upload: đường dẫn mới trong thư mục của sạp và hai signed URL (bản lớn, bản _s). */
export async function createUpload(sql: Sql, store: ImageStore, stallId: number, t: UploadTarget): Promise<UploadTicket> {
  // Kiểm tra sớm để khỏi upload vô ích; confirm sẽ kiểm tra lại.
  if ((await currentPaths(sql, stallId, t)).length >= maxOf(t)) throw limitError(t);
  const path = newImagePath(stallId, t);
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PUBLIC_BUCKET, path),
    store.createSignedUpload(PUBLIC_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/** Trình duyệt đã PUT xong hai file: kiểm tra rồi thêm ảnh vào cuối danh sách. Gọi lại với cùng path thì không thêm trùng. */
export async function confirmUpload(
  sql: Sql, store: ImageStore, stallId: number, c: UploadConfirm,
): Promise<{ imagePaths: string[] }> {
  if (!isOwnImagePath(c.path, stallId, c)) throw new ValidationError("Đường dẫn ảnh không thuộc sạp của bạn");
  const files = [c.path, thumbPath(c.path)];
  const sizes = await Promise.all(files.map((f) => store.size(PUBLIC_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Ảnh chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PUBLIC_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const cur = await currentPaths(tx, stallId, c);
    if (cur.includes(c.path)) return { imagePaths: cur };
    if (cur.length >= maxOf(c)) throw limitError(c);
    const next = [...cur, c.path];
    if (c.kind === "product") await tx`update products set image_paths = ${next}::text[] where id = ${c.productId}`;
    else await tx`update stalls set menu_paths = ${next}::text[] where id = ${stallId}`;
    await bumpVersion(tx, stallId);
    return { imagePaths: next };
  });
}
```

- [ ] **Step 8: Chạy, phải qua**

Run: `npx vitest run server/seller/paths.test.ts server/seller/uploads.test.ts && npm run typecheck`
Expected: PASS (3 + 6 test), typecheck sạch.

- [ ] **Step 9: Commit**

```bash
git add server/seller/paths.ts server/seller/paths.test.ts server/seller/uploads.ts server/seller/uploads.test.ts
git commit -m "Upload ảnh: đường dẫn theo sạp, cấp signed URL, xác nhận (kiểm tra file ≤ 2 MB, giới hạn số ảnh)"
```

---

### Task 6: `requireStall`, `handle` dùng chung, giới hạn tốc độ

**Files:**
- Sửa: `server/auth.ts`, `server/api/admin.ts`
- Tạo: `server/api/handle.ts`, `server/rateLimit.ts`, `server/rateLimit.test.ts`

- [ ] **Step 1: Viết test trước** – `server/rateLimit.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rateLimit.ts";

describe("RateLimiter", () => {
  it("cho qua tới giới hạn rồi chặn; mỗi người đếm riêng; sang phút mới thì mở lại", () => {
    let t = 0;
    const l = new RateLimiter(3, 60_000, () => t);
    expect([l.take("a"), l.take("a"), l.take("a"), l.take("a")]).toEqual([true, true, true, false]);
    expect(l.take("b")).toBe(true);
    t = 59_999;
    expect(l.take("a")).toBe(false);
    t = 60_000;
    expect(l.take("a")).toBe(true);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/rateLimit.test.ts`
Expected: FAIL vì không tìm thấy `./rateLimit.ts`.

- [ ] **Step 3: Tạo `server/rateLimit.ts`**

```ts
import type { NextFunction, Request, Response } from "express";
import type { AuthedRequest } from "./auth.ts";

/** Đếm theo cửa sổ cố định (mặc định 1 phút) cho mỗi khóa (user id). Chỉ trong RAM: server khởi động lại thì đếm lại. */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();

  constructor(readonly limit: number, private windowMs = 60_000, private now: () => number = Date.now) {}

  /** true = cho qua; false = đã quá giới hạn trong cửa sổ hiện tại. */
  take(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (h && t - h.start < this.windowMs) return ++h.n <= this.limit;
    if (this.hits.size >= 10_000) this.sweep(t);
    this.hits.set(key, { start: t, n: 1 });
    return this.limit >= 1;
  }

  /** Bỏ các khóa đã hết cửa sổ để Map không phình mãi. */
  private sweep(t: number) {
    for (const [k, h] of this.hits) if (t - h.start >= this.windowMs) this.hits.delete(k);
  }
}

/** Middleware (sau `auth.required`): quá giới hạn → 429 JSON. */
export function rateLimit(l: RateLimiter) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = (req as Partial<AuthedRequest>).user?.id ?? req.ip ?? "?";
    if (l.take(key)) { next(); return; }
    res.setHeader("Retry-After", "60");
    res.status(429).json({ error: "Bạn thao tác quá nhanh, đợi một phút rồi thử lại" });
  };
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run server/rateLimit.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Tạo `server/api/handle.ts`** (chuyển nguyên `handle` từ `admin.ts` ra để router người bán dùng chung)

```ts
import type { NextFunction, Request, Response } from "express";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Bọc handler async: lỗi nghiệp vụ → 400/404/409, lỗi khác → apiFallbacks (500). */
export const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof ValidationError) res.status(400).json({ error: e.message });
    else if (e instanceof NotFoundError) res.status(404).json({ error: e.message });
    else if (e instanceof ConflictError) res.status(409).json({ error: e.message });
    else next(e);
  }
};
```

- [ ] **Step 6: Sửa `server/api/admin.ts` để dùng `handle.ts`.**
  - Đổi dòng 1 thành `import express, { type Application } from "express";`
  - Xóa dòng `import { ConflictError, NotFoundError } from "../admin/errors.ts";`
  - Thêm `import { handle } from "./handle.ts";` ngay dưới dòng import `../validate.ts`.
  - Xóa `type Handler = …`, cùng comment `/** Bọc handler: … */` và toàn bộ khối `const handle = … };`.
  - Giữ `ValidationError` trong import `../validate.ts`, vì route AOI vẫn dùng.

- [ ] **Step 7: Thêm `requireStall` vào cuối `server/auth.ts`**

```ts
/** Sau `auth.required`: chỉ cho qua người bán (hoặc admin) đang có sạp. */
export function requireStall(req: Request, res: Response, next: NextFunction) {
  const u = (req as Partial<AuthedRequest>).user;
  if (!u || u.stallId === null || (u.role !== "seller" && u.role !== "admin")) {
    res.status(403).json({ error: "Bạn chưa có sạp" });
    return;
  }
  next();
}
```

- [ ] **Step 8: Kiểm tra**

Run: `npm run typecheck && npx vitest run server/api/admin.test.ts server/rateLimit.test.ts`
Expected: typecheck sạch; admin.test vẫn PASS (5 test); rateLimit PASS.

- [ ] **Step 9: Commit**

```bash
git add server/rateLimit.ts server/rateLimit.test.ts server/api/handle.ts server/api/admin.ts server/auth.ts
git commit -m "Server: giới hạn tốc độ theo người dùng (429), requireStall, handle() dùng chung cho router API"
```

---

### Task 7: Router `/api/seller` và `/api/uploads`

**Files:** Tạo `server/api/seller.ts`, `server/api/seller.test.ts`

Hành vi:
- Cả hai router chạy `auth.required` → `requireStall`. Không token thì 401, không có sạp thì 403.
- `/api/seller`: request khác GET bị tính vào giới hạn ghi (60 lần/phút).
- `/api/uploads`: không có `ImageStore` (thiếu khóa) thì trả 503. Xin vé tính vào giới hạn upload (30 lần/phút), confirm tính vào giới hạn ghi.
- Ghi xong thì `await catalog.reload()` rồi mới trả lời. Xóa file (ảnh bị bỏ, sản phẩm bị xóa) chạy **sau** khi DB đã ghi xong. Nếu xóa file lỗi thì chỉ ghi log, vì job dọn ảnh mồ côi sẽ xóa sau.

- [ ] **Step 1: Viết test trước** – `server/api/seller.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { sellerApiRoutes } from "./seller.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, SELLER2, USER, seedSellers } from "../test/seller.ts";

type Who = "seller" | "seller2" | "user";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore, stall = 0;
let base = "", noImages = "";
const servers: Server[] = [];
const H = {} as Record<Who, Record<string, string>>;

async function listen(app: express.Express): Promise<string> {
  const s = app.listen(0);
  servers.push(s);
  await new Promise((r) => s.once("listening", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set() });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  store = new MemoryImageStore();
  const big = { uploads: new RateLimiter(1000), writes: new RateLimiter(1000) };
  const app = express();
  sellerApiRoutes(app, { auth, sql: db.sql, catalog, images: store, limits: big });
  apiFallbacks(app);
  base = await listen(app);
  // App thứ hai: chưa có khóa Storage; giới hạn ghi 2 lần/phút để thử 429.
  const app2 = express();
  sellerApiRoutes(app2, { auth, sql: db.sql, catalog, images: null, limits: { uploads: new RateLimiter(30), writes: new RateLimiter(2) } });
  apiFallbacks(app2);
  noImages = await listen(app2);
  const json = { "Content-Type": "application/json" };
  H.seller = { ...json, Authorization: "Bearer " + await signer.token(SELLER, "ban@x.vn") };
  H.seller2 = { ...json, Authorization: "Bearer " + await signer.token(SELLER2, "ban2@x.vn") };
  H.user = { ...json, Authorization: "Bearer " + await signer.token(USER, "khach@x.vn") };
});
beforeEach(async () => {
  ({ stall } = await seedSellers(db.sql));
  await catalog.reload();
});
afterAll(async () => { for (const s of servers) s.close(); catalog.stop(); await db.drop(); });

const call = (who: Who, method: string, path: string, body?: unknown, at = base) =>
  fetch(at + path, { method, headers: H[who], body: body === undefined ? undefined : JSON.stringify(body) });
async function json(who: Who, method: string, path: string, body?: unknown) {
  const r = await call(who, method, path, body);
  expect(r.ok, `${method} ${path} → ${r.status}`).toBe(true);
  return r.status === 204 ? undefined : r.json();
}
const myStall = () => catalog.current.catalog.stalls.find((s) => s.id === stall)!;

describe("quyền truy cập", () => {
  it("không token 401; người không có sạp 403; người bán xem được sạp của mình", async () => {
    expect((await fetch(base + "/api/seller/stall")).status).toBe(401);
    expect((await call("user", "GET", "/api/seller/stall")).status).toBe(403);
    expect((await call("user", "POST", "/api/uploads", { kind: "menu" })).status).toBe(403);
    expect(await json("seller", "GET", "/api/seller/stall"))
      .toMatchObject({ uploads: true, stall: { id: stall, code: "A01" }, products: [] });
  });
});

describe("sản phẩm", () => {
  it("bày trên quầy → catalog có món ngay; sửa tăng version; xóa", async () => {
    const p = await json("seller", "POST", "/api/seller/products", { name: "Trà sữa", price: 25000, category: "drink", onCounter: true });
    expect(p).toMatchObject({ name: "Trà sữa", onCounter: true });
    expect(myStall().counter).toEqual([{ productId: p.id, category: "drink" }]);
    const v1 = myStall().version;
    expect(await json("seller", "PATCH", `/api/seller/products/${p.id}`, { onCounter: false })).toMatchObject({ onCounter: false });
    expect(myStall().counter).toEqual([]);
    expect(myStall().version).toBe(v1 + 1);
    expect((await call("seller", "DELETE", `/api/seller/products/${p.id}`)).status).toBe(204);
    expect((await json("seller", "GET", "/api/seller/stall")).products).toEqual([]);
  });

  it("400 dữ liệu sai, 404 sản phẩm sạp khác, 409 quá 5 món trên quầy", async () => {
    expect((await call("seller", "POST", "/api/seller/products", { name: "A", price: -1, category: "food" })).status).toBe(400);
    expect((await call("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "xe" })).status).toBe(400);
    const other = await json("seller2", "POST", "/api/seller/products", { name: "B", price: 1, category: "food" });
    expect((await call("seller", "PATCH", `/api/seller/products/${other.id}`, { price: 2 })).status).toBe(404);
    for (let i = 0; i < 5; i++) {
      await json("seller", "POST", "/api/seller/products", { name: "Q" + i, price: 1, category: "toy", onCounter: true });
    }
    const r = await call("seller", "POST", "/api/seller/products", { name: "Q5", price: 1, category: "toy", onCounter: true });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/5 món/);
  });

  it("sắp xếp: 204; danh sách thiếu id → 400", async () => {
    const a = await json("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "food" });
    const b = await json("seller", "POST", "/api/seller/products", { name: "B", price: 1, category: "food" });
    expect((await call("seller", "PUT", "/api/seller/products/order", { ids: [b.id, a.id] })).status).toBe(204);
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.products.map((p: { name: string }) => p.name)).toEqual(["B", "A"]);
    expect((await call("seller", "PUT", "/api/seller/products/order", { ids: [a.id] })).status).toBe(400);
  });
});

describe("upload ảnh", () => {
  /** Xin vé, giả lập trình duyệt PUT hai file, rồi confirm. */
  async function upload(who: Who, target: Record<string, unknown>) {
    const t = await json(who, "POST", "/api/uploads", target);
    store.put(PUBLIC_BUCKET, t.path, 5000);
    store.put(PUBLIC_BUCKET, thumbPath(t.path), 900);
    return { t, res: await json(who, "POST", "/api/uploads/confirm", { ...target, path: t.path }) };
  }

  it("ảnh sản phẩm: vé → PUT → confirm; PATCH bớt ảnh thì xóa file; xóa sản phẩm thì xóa hết", async () => {
    const p = await json("seller", "POST", "/api/seller/products", { name: "A", price: 1, category: "food" });
    const target = { kind: "product", productId: p.id };
    const a = await upload("seller", target);
    const b = await upload("seller", target);
    expect(b.res).toEqual({ imagePaths: [a.t.path, b.t.path] });
    await json("seller", "PATCH", `/api/seller/products/${p.id}`, { imagePaths: [b.t.path] });
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.t.path))).toBe(false);
    expect(store.has(PUBLIC_BUCKET, b.t.path)).toBe(true);
    await call("seller", "DELETE", `/api/seller/products/${p.id}`);
    expect(store.has(PUBLIC_BUCKET, b.t.path)).toBe(false);
  });

  it("confirm ảnh của sạp khác → 400; chưa PUT → 400; kind banner → 400", async () => {
    const t = await json("seller2", "POST", "/api/uploads", { kind: "menu" });
    store.put(PUBLIC_BUCKET, t.path);
    store.put(PUBLIC_BUCKET, thumbPath(t.path));
    expect((await call("seller", "POST", "/api/uploads/confirm", { kind: "menu", path: t.path })).status).toBe(400);
    const mine = await json("seller", "POST", "/api/uploads", { kind: "menu" });
    expect((await call("seller", "POST", "/api/uploads/confirm", { kind: "menu", path: mine.path })).status).toBe(400);
    expect((await call("seller", "POST", "/api/uploads", { kind: "banner" })).status).toBe(400);
  });

  it("menu: thêm ảnh; PUT /menu bớt ảnh thì xóa file", async () => {
    const a = await upload("seller", { kind: "menu" });
    const b = await upload("seller", { kind: "menu" });
    expect(await json("seller", "PUT", "/api/seller/menu", { paths: [b.t.path] })).toEqual({ menuPaths: [b.t.path] });
    expect(store.has(PUBLIC_BUCKET, a.t.path)).toBe(false);
    expect((await json("seller", "GET", "/api/seller/stall")).stall.menuPaths).toEqual([b.t.path]);
  });
});

describe("thiếu khóa Storage và giới hạn tốc độ", () => {
  it("upload 503 nhưng sản phẩm vẫn sửa được; quá 2 lần ghi/phút → 429; GET không bị tính", async () => {
    expect((await call("seller", "POST", "/api/uploads", { kind: "menu" }, noImages)).status).toBe(503);
    const r = await call("seller", "GET", "/api/seller/stall", undefined, noImages);
    expect((await r.json()).uploads).toBe(false);
    for (let i = 0; i < 2; i++) {
      const c = await call("seller", "POST", "/api/seller/products", { name: "A" + i, price: 1, category: "food" }, noImages);
      expect(c.status).toBe(201);
    }
    const over = await call("seller", "POST", "/api/seller/products", { name: "A2", price: 1, category: "food" }, noImages);
    expect(over.status).toBe(429);
    expect((await call("seller", "GET", "/api/seller/stall", undefined, noImages)).status).toBe(200);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/api/seller.test.ts`
Expected: FAIL vì không tìm thấy `./seller.ts`.

- [ ] **Step 3: Tạo `server/api/seller.ts`**

```ts
import express, { type Application, type NextFunction, type Request, type Response, type Router } from "express";
import { requireStall, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { parseId } from "../validate.ts";
import { handle } from "./handle.ts";
import { createProduct, deleteProduct, reorderProducts, updateProduct } from "../seller/products.ts";
import { getSellerView, setMenu } from "../seller/stall.ts";
import { confirmUpload, createUpload } from "../seller/uploads.ts";
import { withThumbs } from "../seller/paths.ts";
import {
  parseIdList, parseMenuPaths, parseProductInput, parseUploadConfirm, parseUploadTarget,
} from "../seller/validate.ts";

export interface SellerDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** null = chưa có SUPABASE_SERVICE_ROLE_KEY → /api/uploads trả 503, sản phẩm vẫn sửa được. */
  images: ImageStore | null;
  /** Test truyền giới hạn riêng. Mặc định mỗi người: 30 lần xin vé upload/phút, 60 thao tác ghi/phút. */
  limits?: { uploads: RateLimiter; writes: RateLimiter };
}

const stallOf = (req: Request) => (req as AuthedRequest).user.stallId!;

/** Gắn /api/seller/* và /api/uploads/*. Trả về router /api/seller để bước sau gắn thêm route vào. */
export function sellerApiRoutes(app: Application, d: SellerDeps): Router {
  const writes = rateLimit(d.limits?.writes ?? new RateLimiter(60));
  const uploads = rateLimit(d.limits?.uploads ?? new RateLimiter(30));

  /** Ghi xong thì nạp lại catalog trước khi trả lời: đồ trên quầy và version của sạp đổi ngay. */
  const changed = () => d.catalog.reload();

  /** Xóa file sau khi DB đã ghi xong. Lỗi chỉ ghi log (job dọn ảnh mồ côi sẽ xóa sau). */
  const dropFiles = async (paths: string[]) => {
    if (!d.images || paths.length === 0) return;
    try { await d.images.remove(PUBLIC_BUCKET, withThumbs(paths)); }
    catch (e) { console.warn("[seller] Không xóa được ảnh:", (e as Error).message); }
  };

  // ---- /api/seller ----
  const r = express.Router();
  r.use(
    d.auth.required, requireStall,
    (req: Request, res: Response, next: NextFunction) => { if (req.method === "GET") next(); else writes(req, res, next); },
    express.json({ limit: "16kb" }),
  );

  r.get("/stall", handle(async (req, res) => {
    res.json(await getSellerView(d.sql, stallOf(req), d.images !== null));
  }));

  r.post("/products", handle(async (req, res) => {
    const input = parseProductInput(req.body, "create");
    const p = await createProduct(d.sql, stallOf(req), { ...input, name: input.name!, price: input.price!, category: input.category! });
    await changed();
    res.status(201).json(p);
  }));

  r.put("/products/order", handle(async (req, res) => {
    await reorderProducts(d.sql, stallOf(req), parseIdList(req.body));
    await changed();
    res.status(204).end();
  }));

  r.patch("/products/:id", handle(async (req, res) => {
    const id = parseId(String(req.params.id));
    const { product, removed } = await updateProduct(d.sql, stallOf(req), id, parseProductInput(req.body, "update"));
    await changed();
    await dropFiles(removed);
    res.json(product);
  }));

  r.delete("/products/:id", handle(async (req, res) => {
    const removed = await deleteProduct(d.sql, stallOf(req), parseId(String(req.params.id)));
    await changed();
    await dropFiles(removed);
    res.status(204).end();
  }));

  r.put("/menu", handle(async (req, res) => {
    const { menuPaths, removed } = await setMenu(d.sql, stallOf(req), parseMenuPaths(req.body));
    await changed();
    await dropFiles(removed);
    res.json({ menuPaths });
  }));

  app.use("/api/seller", r);

  // ---- /api/uploads ----
  const u = express.Router();
  u.use(
    d.auth.required, requireStall,
    (_req: Request, res: Response, next: NextFunction) => {
      if (!d.images) { res.status(503).json({ error: "Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
      next();
    },
    express.json({ limit: "4kb" }),
  );

  u.post("/", uploads, handle(async (req, res) => {
    res.status(201).json(await createUpload(d.sql, d.images!, stallOf(req), parseUploadTarget(req.body)));
  }));

  u.post("/confirm", writes, handle(async (req, res) => {
    const out = await confirmUpload(d.sql, d.images!, stallOf(req), parseUploadConfirm(req.body));
    await changed();
    res.json(out);
  }));

  app.use("/api/uploads", u);
  return r;
}
```

- [ ] **Step 4: Chạy, phải qua; chạy toàn bộ test**

Run: `npx vitest run server/api/seller.test.ts && npx vitest run && npm run typecheck`
Expected: seller.test PASS (8 test); toàn bộ PASS; typecheck sạch.

- [ ] **Step 5: Commit**

```bash
git add server/api/seller.ts server/api/seller.test.ts
git commit -m "API /api/seller và /api/uploads: sản phẩm, sắp xếp, menu, upload ảnh; 503 khi thiếu khóa Storage; 429"
```

---

### Task 8: Dọn ảnh mồ côi và gắn mọi thứ vào server

**Files:**
- Tạo: `server/seller/cleanup.ts`, `server/seller/cleanup.test.ts`
- Sửa: `server/env.ts`, `server/index.ts`

Quy tắc dọn ảnh:
- Chỉ quét bucket `public-images`, prefix `stalls/`.
- "Đang dùng" gồm: ảnh của sản phẩm chưa xóa thuộc sạp chưa gỡ, ảnh menu và banner đã duyệt của sạp chưa gỡ, tính cả bản `_s`.
- Chỉ xóa file cũ hơn 24 giờ, vì file mới có thể là ảnh đang upload mà chưa confirm.
- Liệt kê Storage **trước**, đọc DB **sau**. Nhờ vậy ảnh được confirm trong lúc job đang chạy vẫn được tính là đang dùng.
- Nếu định xóa hơn 20 file **và** hơn một nửa số file đã quét, job bỏ qua và ghi cảnh báo. Trường hợp này thường là DB và Storage thuộc hai project khác nhau, xóa tiếp sẽ mất ảnh thật.

- [ ] **Step 1: Viết test trước** – `server/seller/cleanup.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanupOrphans } from "./cleanup.ts";
import { PUBLIC_BUCKET } from "../imageStore.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, store: MemoryImageStore, stall = 0, stall2 = 0;
const OLD = new Date(Date.now() - 2 * 24 * 3600_000);
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new MemoryImageStore();
});

describe("cleanupOrphans", () => {
  it("xóa file cũ không ai dùng; giữ file đang dùng (cả _s), file mới, file ngoài stalls/", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/a.webp"]}::text[])`;
    await db.sql`update stalls set menu_paths = ${["stalls/1/menu/m.webp"]}::text[], banner_path = 'stalls/1/banner/b.webp'
      where id = ${stall}`;
    const keep = [
      "stalls/1/products/1/a.webp", "stalls/1/products/1/a_s.webp", "stalls/1/menu/m.webp", "stalls/1/menu/m_s.webp",
      "stalls/1/banner/b.webp", "stalls/1/banner/b_s.webp",
    ];
    for (const k of keep) store.put(PUBLIC_BUCKET, k, 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan_s.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/menu/new.webp", 10, new Date()); // vừa upload, chưa confirm
    store.put(PUBLIC_BUCKET, "other/x.webp", 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed.sort()).toEqual(["stalls/1/products/1/orphan.webp", "stalls/1/products/1/orphan_s.webp"]);
    for (const k of keep) expect(store.has(PUBLIC_BUCKET, k)).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "stalls/1/menu/new.webp")).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "other/x.webp")).toBe(true);
  });

  it("ảnh của sản phẩm đã xóa hoặc của sạp đã gỡ là mồ côi", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths, deleted_at)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/d.webp"]}::text[], now())`;
    await db.sql`update stalls set menu_paths = ${["stalls/2/menu/g.webp"]}::text[], deleted_at = now() where id = ${stall2}`;
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/d.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/2/menu/g.webp", 10, OLD);
    expect((await cleanupOrphans(db.sql, store)).removed.sort())
      .toEqual(["stalls/1/products/1/d.webp", "stalls/2/menu/g.webp"]);
  });

  it("định xóa quá nửa số file (và > 20 file) → bỏ qua, không xóa gì", async () => {
    for (let i = 0; i < 30; i++) store.put(PUBLIC_BUCKET, `stalls/9/menu/${i}.webp`, 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed).toEqual([]);
    expect(r.skipped).toMatch(/bỏ qua/);
    expect(store.has(PUBLIC_BUCKET, "stalls/9/menu/0.webp")).toBe(true);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/seller/cleanup.test.ts`
Expected: FAIL vì không tìm thấy `./cleanup.ts`.

- [ ] **Step 3: Tạo `server/seller/cleanup.ts`**

```ts
import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { withThumbs } from "./paths.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface CleanupResult {
  scanned: number;
  removed: string[];
  /** Có giá trị khi job tự bỏ qua để an toàn. */
  skipped?: string;
}

/** Mọi ảnh DB còn dùng (kèm bản _s): sản phẩm chưa xóa của sạp chưa gỡ, ảnh menu, banner đã duyệt. */
export async function referencedImages(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`
    select unnest(p.image_paths) as path from products p join stalls s on s.id = p.stall_id
      where p.deleted_at is null and s.deleted_at is null
    union all
    select unnest(menu_paths) from stalls where deleted_at is null
    union all
    select banner_path from stalls where deleted_at is null and banner_path is not null`;
  return new Set(withThumbs(rows.map((r) => r.path)));
}

/**
 * Xóa file trong public-images/stalls/ cũ hơn minAgeMs mà DB không tham chiếu.
 * Liệt kê Storage TRƯỚC rồi mới đọc DB: ảnh confirm trong lúc chạy vẫn được tính là đang dùng.
 * An toàn: định xóa > 20 file và > một nửa số file thì dừng (thường do DB và Storage khác project).
 */
export async function cleanupOrphans(sql: Sql, store: ImageStore, now = Date.now(), minAgeMs = DAY): Promise<CleanupResult> {
  const files = await store.list(PUBLIC_BUCKET, "stalls/");
  const used = await referencedImages(sql);
  const orphans = files
    .filter((f) => now - f.createdAt.getTime() > minAgeMs && !used.has(f.path))
    .map((f) => f.path);
  if (orphans.length > 20 && orphans.length > files.length / 2) {
    return { scanned: files.length, removed: [], skipped: `định xóa ${orphans.length}/${files.length} file, quá nhiều nên bỏ qua để an toàn` };
  }
  if (orphans.length) await store.remove(PUBLIC_BUCKET, orphans);
  return { scanned: files.length, removed: orphans };
}

/** Chạy lần đầu sau delayMs (mặc định 5 phút sau khi khởi động), rồi cứ 24 giờ một lần. Lỗi chỉ ghi log. */
export function startOrphanCleanup(sql: Sql, store: ImageStore, delayMs = 5 * 60_000): () => void {
  const run = async () => {
    try {
      const r = await cleanupOrphans(sql, store);
      if (r.skipped) console.warn(`[cleanup] ${r.skipped}`);
      else if (r.removed.length) console.log(`[cleanup] Đã xóa ${r.removed.length}/${r.scanned} ảnh mồ côi`);
    } catch (e) {
      console.warn("[cleanup] Lỗi khi dọn ảnh:", (e as Error).message);
    }
  };
  let interval: ReturnType<typeof setInterval> | null = null;
  const first = setTimeout(() => {
    void run();
    interval = setInterval(() => { void run(); }, DAY);
    interval.unref();
  }, delayMs);
  first.unref();
  return () => { clearTimeout(first); if (interval) clearInterval(interval); };
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run server/seller/cleanup.test.ts`
Expected: PASS (3 test).

- [ ] **Step 5: `server/env.ts`.** Thêm hai trường vào object `env`, ngay sau `supabaseAnonKey`:

```ts
  /** Khóa service role / Secret key của Supabase. CHỈ dùng ở server cho Storage, không bao giờ gửi xuống client. */
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  /** IMAGE_CLEANUP=0 tắt job dọn ảnh mồ côi mỗi 24 giờ. */
  imageCleanup: process.env.IMAGE_CLEANUP !== "0",
```

Không thêm khóa này vào `config` của `/api/config`. Object đó liệt kê trường cụ thể, nên khóa không thể lọt xuống client.

- [ ] **Step 6: `server/index.ts`.**

Thêm import:

```ts
import { SupabaseImageStore } from "./imageStore.ts";
import { sellerApiRoutes } from "./api/seller.ts";
import { startOrphanCleanup } from "./seller/cleanup.ts";
```

Thêm ngay sau dòng `if (auth && env.allowGuests) console.warn(...)`:

```ts
// Ảnh sản phẩm/menu: cần khóa service role (chỉ ở server). Thiếu khóa → /api/uploads trả 503, sản phẩm vẫn sửa được.
let images: SupabaseImageStore | null = null;
if (env.supabaseUrl && env.supabaseServiceRoleKey) {
  const store = new SupabaseImageStore(env.supabaseUrl, env.supabaseServiceRoleKey);
  images = store;
  const ensure = (): void => {
    store.ensureBuckets().then(
      () => console.log("[storage] Bucket public-images và pending đã sẵn sàng"),
      (e) => {
        console.warn(`[storage] Chưa tạo/cập nhật được bucket (${(e as Error).message}), thử lại sau 60s`);
        setTimeout(ensure, 60_000).unref();
      },
    );
  };
  ensure();
  if (sql && env.imageCleanup) startOrphanCleanup(sql, store);
} else {
  console.warn("[storage] Chưa đặt SUPABASE_SERVICE_ROLE_KEY → tắt upload ảnh (sản phẩm vẫn sửa được)");
}
```

Trong `express: (app) => { … }`, thay khối `if (auth && sql) { adminApiRoutes(…) } else { … }` bằng:

```ts
    if (auth && sql) {
      adminApiRoutes(app, {
        auth, sql, catalog,
        stats: async () => ({ online: await ccu(), visibleAvg: roomStats.aoiVisibleAvg }),
      });
      sellerApiRoutes(app, { auth, sql, catalog, images });
    } else {
      app.use(["/api/admin", "/api/seller", "/api/uploads"], (_req, res) => {
        res.status(503).json({ error: "Cần DATABASE_URL và SUPABASE_URL" });
      });
    }
```

- [ ] **Step 7: Kiểm tra**

Run: `npm run typecheck && npx vitest run`
Expected: typecheck sạch, toàn bộ PASS.

Chạy thử server không có Supabase (chạy nền, xong thì tắt):

```bash
LOG="${TMPDIR:-/tmp}/m3d-server.log"
DATABASE_URL=postgres://postgres:test@localhost:54329/postgres ./node_modules/.bin/tsx server/index.ts > "$LOG" 2>&1 &
PID=$!
sleep 4
curl -s -w " %{http_code}\n" -X POST localhost:2567/api/uploads
curl -s -w " %{http_code}\n" localhost:2567/api/seller/stall
grep -c "SUPABASE_SERVICE_ROLE_KEY" "$LOG"
kill $PID
```

Expected: hai dòng `{"error":"Cần DATABASE_URL và SUPABASE_URL"} 503`; `grep` in `1` (dòng cảnh báo `[storage]`).

- [ ] **Step 8: Commit**

```bash
git add server/seller/cleanup.ts server/seller/cleanup.test.ts server/env.ts server/index.ts
git commit -m "Server: gắn /api/seller, /api/uploads; tạo bucket khi khởi động; dọn ảnh mồ côi mỗi 24 giờ"
```

---

### Task 9: Client: nén ảnh và upload có tiến độ

**Files:** Tạo `client/src/ui/imageResize.ts`, `client/src/ui/imageResize.test.ts`, `client/src/ui/upload.ts`

Ghi chú về upload: `PUT` lên signed URL bắt chước đúng cách `uploadToSignedUrl` của supabase-js làm trong trình duyệt (`node_modules/@supabase/storage-js/dist/index.mjs`: `uploadToSignedUrl`, `prepareUploadFormData`). Body là `FormData` gồm trường `cacheControl` và file (tên trường rỗng), kèm header `x-upsert: false`. Dùng `XMLHttpRequest` thay `fetch` để có `upload.onprogress`. Gửi thêm header `apikey` là khóa công khai (anon/publishable), giống supabase-js.

- [ ] **Step 1: Viết test trước** – `client/src/ui/imageResize.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { fitSize } from "./imageResize.ts";

describe("fitSize", () => {
  it("thu nhỏ theo cạnh dài, giữ tỉ lệ; ảnh nhỏ giữ nguyên; không bao giờ về 0", () => {
    expect(fitSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(3000, 4000, 400)).toEqual({ w: 300, h: 400 });
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
    expect(fitSize(10000, 1, 400)).toEqual({ w: 400, h: 1 });
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/ui/imageResize.test.ts`
Expected: FAIL vì không tìm thấy `./imageResize.ts`.

- [ ] **Step 3: Tạo `client/src/ui/imageResize.ts`**

```ts
import { IMAGE_FULL_PX, IMAGE_MAX_BYTES, IMAGE_QUALITY, IMAGE_THUMB_PX } from "../../../shared/seller.ts";

export interface ResizedImage { full: Blob; thumb: Blob }

/** Kích thước mới để cạnh dài ≤ max, giữ tỉ lệ; ảnh nhỏ hơn thì giữ nguyên (không phóng to). */
export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

async function toWebp(src: ImageBitmap, max: number): Promise<Blob> {
  const { w, h } = fitSize(src.width, src.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", IMAGE_QUALITY));
  canvas.width = canvas.height = 0; // trả bộ nhớ canvas sớm (quan trọng trên điện thoại)
  if (!blob || blob.type !== "image/webp") {
    throw new Error("Trình duyệt này không xuất được ảnh WebP. Hãy dùng Chrome, Edge hoặc Firefox bản mới.");
  }
  if (blob.size > IMAGE_MAX_BYTES) throw new Error("Ảnh sau khi nén vẫn lớn hơn 2 MB");
  return blob;
}

/** Đọc ảnh (xoay theo EXIF), xuất WebP chất lượng 0.82: bản lớn cạnh dài 1600 px, bản nhỏ 400 px. */
export async function resizeImage(file: Blob): Promise<ResizedImage> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Không đọc được ảnh (định dạng không hỗ trợ?)");
  }
  try {
    return { full: await toWebp(bmp, IMAGE_FULL_PX), thumb: await toWebp(bmp, IMAGE_THUMB_PX) };
  } finally {
    bmp.close();
  }
}
```

- [ ] **Step 4: Chạy, phải qua**

Run: `npx vitest run client/src/ui/imageResize.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Tạo `client/src/ui/upload.ts`**

```ts
import type { UploadTarget, UploadTicket } from "../../../shared/seller.ts";
import { api } from "../api.ts";
import { resizeImage } from "./imageResize.ts";

let publicKey = "";

/** Khóa công khai (anon/publishable) gửi kèm khi PUT lên Storage, giống supabase-js. Gọi một lần khi mở trang. */
export function configureUploads(anonKey: string): void {
  publicKey = anonKey;
}

/** PUT một file lên signed upload URL của Supabase Storage. onProgress nhận số byte đã gửi. */
export function putFile(url: string, blob: Blob, onProgress: (sent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    // Tên file là uuid, nội dung không bao giờ đổi → cache 1 năm ở CDN và trình duyệt.
    form.append("cacheControl", "31536000");
    form.append("", blob);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = 120_000;
    xhr.setRequestHeader("x-upsert", "false");
    if (publicKey) xhr.setRequestHeader("apikey", publicKey);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload lỗi (HTTP ${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Mất kết nối khi upload"));
    xhr.ontimeout = () => reject(new Error("Upload quá lâu, thử lại"));
    xhr.send(form);
  });
}

/**
 * Nén ảnh → xin vé (POST /api/uploads) → PUT bản nhỏ rồi bản lớn → xác nhận (POST /api/uploads/confirm).
 * onProgress nhận 0…1. Trả về danh sách ảnh mới của sản phẩm/menu.
 */
export async function uploadImage(target: UploadTarget, file: File, onProgress: (f: number) => void): Promise<string[]> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify(target) });
  const total = img.thumb.size + img.full.size;
  const report = (sent: number) => onProgress(Math.min(1, sent / total));
  await putFile(t.thumbUploadUrl, img.thumb, report);
  await putFile(t.uploadUrl, img.full, (n) => report(img.thumb.size + n));
  const r = await api<{ imagePaths: string[] }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ ...target, path: t.path }),
  });
  onProgress(1);
  return r.imagePaths;
}
```

- [ ] **Step 6: Kiểm tra**

Run: `npm run typecheck`
Expected: sạch.

- [ ] **Step 7: Commit**

```bash
git add client/src/ui/imageResize.ts client/src/ui/imageResize.test.ts client/src/ui/upload.ts
git commit -m "Client: nén ảnh WebP 1600/400 px, upload lên signed URL có tiến độ (XHR)"
```

---

### Task 10: Trang `/seller/` (Preact + htm)

**Files:**
- Sửa: `client/vite.config.ts`
- Tạo: `client/seller/index.html`, `client/src/seller/main.ts`, `client/src/seller/app.ts`, `client/src/seller/stall.ts`, `client/src/seller/products.ts`, `client/src/seller/productForm.ts`, `client/src/seller/images.ts`, `client/src/seller/menu.ts`, `client/src/seller/seller.css`

Dùng chung với trang admin: `html`, `errMsg`, `val` từ `client/src/admin/html.ts`, và toàn bộ `client/src/admin/admin.css`. Hai file này được import tại chỗ, **không chuyển đi nơi khác**, vì kế hoạch đơn hàng đang import `../admin/html.ts`. `seller.css` chỉ thêm phần riêng của trang người bán.

- [ ] **Step 1: Build thêm trang** – `client/vite.config.ts`. Trong `rollupOptions.input`, thêm dòng sau `admin: …`:

```ts
        seller: fileURLToPath(new URL("./seller/index.html", import.meta.url)),
```

- [ ] **Step 2: `client/seller/index.html`** (chép phần `<head>` từ `client/admin/index.html`, giữ nguyên dòng `<link rel="icon" …>`)

```html
<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Quản lý sạp – Chợ 3D</title>
  <!-- dòng <link rel="icon" …> chép nguyên từ client/admin/index.html -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@500;600;700&display=swap" rel="stylesheet">
</head>
<body class="seller">
  <div id="root"></div>
  <script type="module" src="../src/seller/main.ts"></script>
</body>
</html>
```

- [ ] **Step 3: `client/src/seller/main.ts`**

```ts
import { render } from "preact";
import { html } from "../admin/html.ts";
import { App } from "./app.ts";
import { getConfig } from "../api.ts";
import { initAuth } from "../auth.ts";
import { configureUploads } from "../ui/upload.ts";
import "../admin/admin.css";
import "./seller.css";

const cfg = await getConfig();
try { await initAuth(cfg); } catch (e) { console.warn("[seller] Khởi tạo đăng nhập lỗi:", e); }
configureUploads(cfg.supabaseAnonKey);
render(html`<${App} imageBase=${cfg.imageBaseUrl} />`, document.getElementById("root")!);
```

- [ ] **Step 4: `client/src/seller/app.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ApiError, api, getMe } from "../api.ts";
import { authEnabled, onAuthChange, signInWithGoogle, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import type { SellerView } from "../../../shared/seller.ts";
import { StallTab } from "./stall.ts";
import { ProductsTab } from "./products.ts";
import { MenuTab } from "./menu.ts";

type Tab = "stall" | "products" | "menu";
const TABS: [Tab, string][] = [["stall", "Sạp của tôi"], ["products", "Sản phẩm"], ["menu", "Menu"]];

export function App(p: { imageBase: string }) {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [data, setData] = useState<SellerView | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("products");

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  const reload = async () => {
    try {
      setData(await api<SellerView>("/api/seller/stall"));
      setErr("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setMe(null); return; } // hết phiên → nút đăng nhập
      setErr(errMsg(e));
    }
  };
  useEffect(() => { if (me && me.stallId !== null) void reload(); }, [me?.id, me?.stallId]);

  const logout = async () => { await signOut(); setMe(null); setData(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản lý sạp</h1><p>Server chưa cấu hình đăng nhập (SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Đăng nhập bằng email Google mà admin đã gán cho sạp của bạn.</p>
      <button class="primary" onClick=${() => { void signInWithGoogle(); }}>Đăng nhập Google</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (me.stallId === null) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Tài khoản <b>${me.email}</b> chưa được gán sạp nào. Nhờ admin gán sạp cho email này.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }

  const view = (t: Tab) => {
    if (!data) return html`<p class="muted">Đang tải…</p>`;
    switch (t) {
      case "stall": return html`<${StallTab} data=${data} />`;
      case "products": return html`<${ProductsTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
      case "menu": return html`<${MenuTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
    }
  };

  return html`
    <header class="top">
      <b class="brand">Quản lý sạp</b>
      <nav>${TABS.map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => setTab(id)}>${label}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      ${me.role === "admin" && html`<a href="/admin/">Admin</a>`}
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    <main>
      ${err && html`<p class="err">${err} <button onClick=${() => { void reload(); }}>Thử lại</button></p>`}
      ${view(tab)}
    </main>`;
}
```

- [ ] **Step 5: `client/src/seller/stall.ts`**

```ts
import { html } from "../admin/html.ts";
import { COUNTER_MAX, type SellerView } from "../../../shared/seller.ts";

export function StallTab(p: { data: SellerView }) {
  const { stall, products } = p.data;
  const onCounter = products.filter((x) => x.onCounter).length;
  return html`
    <div class="card wide">
      <h3>${stall.name}</h3>
      <p>Ô <b>${stall.code}</b> · ${products.length} sản phẩm · ${onCounter}/${COUNTER_MAX} món bày trên quầy · ${stall.menuPaths.length} ảnh menu</p>
      <p class="muted"><small>
        Tên sạp, ô và màu mái do admin đặt. Tên hiển thị và trang phục của bạn đổi ngay trong chợ
        (bấm vào tên trên thanh trên cùng, nút Trang phục).
      </small></p>
      <div class="row"><a class="btn primary" href="/">Vào chợ</a></div>
    </div>`;
}
```

- [ ] **Step 6: `client/src/seller/images.ts`** (dùng cho cả ảnh sản phẩm và ảnh menu)

```ts
import { useRef, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { thumbPath, type UploadTarget } from "../../../shared/seller.ts";
import { uploadImage } from "../ui/upload.ts";

interface Job { id: number; file: File; status: "wait" | "run" | "error"; pct: number; error: string }
let jobSeq = 0;

export interface ImageManagerProps {
  paths: string[];
  max: number;
  target: UploadTarget;
  imageBase: string;
  uploadsEnabled: boolean;
  /** Lưu danh sách ảnh mới (đổi thứ tự hoặc bớt ảnh). Lỗi thì throw. */
  onSetPaths: (paths: string[]) => Promise<void>;
  /** Một ảnh vừa upload và xác nhận xong. */
  onUploaded: () => void;
}

/** Ảnh đã có (‹ › đổi thứ tự, ✕ xóa) và hàng đợi upload (tiến độ, thử lại từng ảnh). Upload lần lượt từng ảnh. */
export function ImageManager(p: ImageManagerProps) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Props mới nhất cho các job đang chạy nền (tránh closure cũ).
  const latest = useRef(p);
  latest.current = p;
  const chain = useRef<Promise<void>>(Promise.resolve());

  const patch = (id: number, x: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...x } : j)));
  const run = async (job: Job) => {
    patch(job.id, { status: "run", pct: 0, error: "" });
    try {
      await uploadImage(latest.current.target, job.file, (f) => patch(job.id, { pct: Math.round(f * 100) }));
      setJobs((js) => js.filter((j) => j.id !== job.id));
      latest.current.onUploaded();
    } catch (e) {
      patch(job.id, { status: "error", error: errMsg(e) });
    }
  };
  const enqueue = (job: Job) => {
    patch(job.id, { status: "wait", error: "" });
    chain.current = chain.current.then(() => run(job));
  };

  const free = p.max - p.paths.length - jobs.length;
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, Math.max(0, free));
    input.value = "";
    const added: Job[] = files.map((file) => ({ id: ++jobSeq, file, status: "wait", pct: 0, error: "" }));
    setJobs((js) => [...js, ...added]);
    for (const j of added) enqueue(j);
  };
  const drop = (id: number) => setJobs((js) => js.filter((j) => j.id !== id));

  const save = async (next: string[]) => {
    setBusy(true);
    setErr("");
    try { await p.onSetPaths(next); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => {
    const n = [...p.paths];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    void save(n);
  };
  const remove = (i: number) => { if (confirm("Xóa ảnh này?")) void save(p.paths.filter((_, k) => k !== i)); };

  return html`
    <div class="images">
      ${p.paths.map((path, i) => html`<figure key=${path} class="thumb">
        <img src=${p.imageBase + thumbPath(path)} alt="" loading="lazy" />
        ${i === 0 && p.target.kind === "product" && html`<span class="tag">Ảnh chính</span>`}
        <div class="thumb-act">
          <button type="button" disabled=${busy || i === 0} aria-label="Lên trước" onClick=${() => move(i, -1)}>‹</button>
          <button type="button" disabled=${busy || i === p.paths.length - 1} aria-label="Ra sau" onClick=${() => move(i, 1)}>›</button>
          <button type="button" class="danger" disabled=${busy} aria-label="Xóa ảnh" onClick=${() => remove(i)}>✕</button>
        </div>
      </figure>`)}
      ${jobs.map((j) => html`<figure key=${"job" + j.id} class="thumb job">
        <span class="job-name">${j.file.name}</span>
        ${j.status === "error"
          ? html`<span class="err">${j.error}</span>
              <div class="thumb-act">
                <button type="button" onClick=${() => enqueue(j)}>Thử lại</button>
                <button type="button" onClick=${() => drop(j.id)}>Bỏ</button>
              </div>`
          : html`<progress max="100" value=${j.status === "run" ? j.pct : undefined}></progress>
              <small class="muted">${j.status === "run" ? j.pct + "%" : "Đang chờ…"}</small>`}
      </figure>`)}
    </div>
    ${!p.uploadsEnabled
      ? html`<p class="muted"><small>Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY).</small></p>`
      : free > 0 && html`<label class="pick">+ Thêm ảnh (còn ${free})
          <input type="file" accept="image/*" multiple hidden onChange=${pick} /></label>`}
    ${err && html`<p class="err">${err}</p>`}`;
}
```

- [ ] **Step 7: `client/src/seller/productForm.ts`**

```ts
import { useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { api } from "../api.ts";
import { CATEGORIES, type CategoryId } from "../../../shared/catalog.ts";
import {
  COUNTER_MAX, PRICE_MAX, PRODUCT_DESC_MAX, PRODUCT_IMAGES_MAX, PRODUCT_NAME_MAX, type SellerProduct,
} from "../../../shared/seller.ts";
import { ImageManager } from "./images.ts";

interface Draft { name: string; price: string; description: string; category: CategoryId; onCounter: boolean }

const toDraft = (x: SellerProduct | null): Draft => x
  ? { name: x.name, price: String(x.price), description: x.description, category: x.category, onCounter: x.onCounter }
  : { name: "", price: "", description: "", category: "other", onCounter: false };

export function ProductForm(p: {
  product: SellerProduct | null;
  imageBase: string;
  uploadsEnabled: boolean;
  /** Sạp đã đủ 5 món trên quầy */
  counterFull: boolean;
  onSaved: (x: SellerProduct) => Promise<void>;
  onImagesChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState<Draft>(() => toDraft(p.product));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const set = (x: Partial<Draft>) => setD({ ...d, ...x });
  const lockCounter = p.counterFull && !p.product?.onCounter;

  const save = async (e: Event) => {
    e.preventDefault();
    const price = Number(d.price);
    if (d.price.trim() === "" || !Number.isInteger(price) || price < 0 || price > PRICE_MAX) {
      setMsg({ text: "Giá phải là số nguyên từ 0 đến 1.000.000.000 (đồng)", ok: false });
      return;
    }
    setBusy(true);
    setMsg(null);
    const body = JSON.stringify({ name: d.name, price, description: d.description, category: d.category, onCounter: d.onCounter });
    try {
      const saved = p.product
        ? await api<SellerProduct>(`/api/seller/products/${p.product.id}`, { method: "PATCH", body })
        : await api<SellerProduct>("/api/seller/products", { method: "POST", body });
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN"), ok: true });
      await p.onSaved(saved);
    } catch (err) {
      setMsg({ text: errMsg(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const setImages = async (paths: string[]) => {
    await api(`/api/seller/products/${p.product!.id}`, { method: "PATCH", body: JSON.stringify({ imagePaths: paths }) });
    await p.onImagesChanged();
  };

  return html`
    <form class="card wide" onSubmit=${save}>
      <h3>${p.product ? "Sửa sản phẩm" : "Thêm sản phẩm"}</h3>
      <label>Tên sản phẩm
        <input required maxLength=${PRODUCT_NAME_MAX} value=${d.name} onInput=${(e: Event) => set({ name: val(e) })} />
      </label>
      <div class="row2">
        <label>Giá (đồng)
          <input required type="number" inputMode="numeric" min="0" max=${PRICE_MAX} step="1" value=${d.price}
            onInput=${(e: Event) => set({ price: val(e) })} />
        </label>
        <label>Loại
          <select value=${d.category} onChange=${(e: Event) => set({ category: val(e) as CategoryId })}>
            ${CATEGORIES.map((c) => html`<option value=${c.id}>${c.label}</option>`)}
          </select>
        </label>
      </div>
      <label>Mô tả <small class="muted">(tối đa ${PRODUCT_DESC_MAX} ký tự)</small>
        <textarea rows="4" maxLength=${PRODUCT_DESC_MAX} value=${d.description}
          onInput=${(e: Event) => set({ description: (e.currentTarget as HTMLTextAreaElement).value })}></textarea>
      </label>
      <label class="check">
        <input type="checkbox" checked=${d.onCounter} disabled=${lockCounter}
          onChange=${(e: Event) => set({ onCounter: (e.currentTarget as HTMLInputElement).checked })} />
        Bày trên quầy
        ${lockCounter && html`<small class="muted">(đã đủ ${COUNTER_MAX} món, bỏ bớt một món trước)</small>`}
      </label>
      <div class="field">Ảnh <small class="muted">(tối đa ${PRODUCT_IMAGES_MAX}, ảnh đầu tiên là ảnh chính)</small>
        ${p.product
          ? html`<${ImageManager} paths=${p.product.imagePaths} max=${PRODUCT_IMAGES_MAX}
              target=${{ kind: "product", productId: p.product.id }}
              imageBase=${p.imageBase} uploadsEnabled=${p.uploadsEnabled}
              onSetPaths=${setImages} onUploaded=${() => { void p.onImagesChanged(); }} />`
          : html`<p class="muted"><small>Lưu sản phẩm trước, rồi thêm ảnh.</small></p>`}
      </div>
      <div class="row">
        <button class="primary" disabled=${busy}>${busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" onClick=${p.onClose}>Đóng</button>
        ${msg && html`<span class=${msg.ok ? "ok" : "err"}>${msg.text}</span>`}
      </div>
    </form>`;
}
```

- [ ] **Step 8: `client/src/seller/products.ts`**

```ts
import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { api } from "../api.ts";
import { CATEGORIES } from "../../../shared/catalog.ts";
import { COUNTER_MAX, formatVnd, thumbPath, type SellerProduct, type SellerView } from "../../../shared/seller.ts";
import { ProductForm } from "./productForm.ts";

const CATEGORY_LABEL = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));

export function ProductsTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  /** null = không mở form; "new" = thêm mới; số = đang sửa sản phẩm đó */
  const [editId, setEditId] = useState<number | "new" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const list = p.data.products;
  const onCounter = list.filter((x) => x.onCounter).length;
  const editing = typeof editId === "number" ? list.find((x) => x.id === editId) ?? null : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try { await fn(); await p.reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = list.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    void run(() => api("/api/seller/products/order", { method: "PUT", body: JSON.stringify({ ids }) }));
  };
  const remove = (x: SellerProduct) => {
    if (!confirm(`Xóa "${x.name}"? Ảnh của sản phẩm cũng bị xóa.`)) return;
    if (editId === x.id) setEditId(null);
    void run(() => api(`/api/seller/products/${x.id}`, { method: "DELETE" }));
  };

  return html`
    <div class="bar">
      <span><b>${list.length}</b> sản phẩm · ${onCounter}/${COUNTER_MAX} món bày trên quầy</span>
      <span class="grow"></span>
      <button class="primary" disabled=${editId === "new"} onClick=${() => setEditId("new")}>+ Thêm sản phẩm</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${(editId === "new" || editing) && html`<${ProductForm} key=${String(editId)} product=${editing}
      imageBase=${p.imageBase} uploadsEnabled=${p.data.uploads} counterFull=${onCounter >= COUNTER_MAX}
      onSaved=${async (x: SellerProduct) => { await p.reload(); setEditId(x.id); }}
      onImagesChanged=${p.reload}
      onClose=${() => setEditId(null)} />`}
    ${list.length === 0
      ? html`<p class="muted">Chưa có sản phẩm nào. Bấm "+ Thêm sản phẩm".</p>`
      : html`<table>
          <thead><tr><th></th><th>Sản phẩm</th><th>Giá</th><th>Loại</th><th></th></tr></thead>
          <tbody>
            ${list.map((x, i) => html`<tr key=${x.id} class=${x.id === editId ? "editing" : ""}>
              <td class="pic">${x.imagePaths[0]
                ? html`<img src=${p.imageBase + thumbPath(x.imagePaths[0])} alt="" loading="lazy" />`
                : html`<span class="noimg"></span>`}</td>
              <td>${x.name} ${x.onCounter && html`<span class="tag">Trên quầy</span>`}<br />
                <small class="muted">${x.imagePaths.length} ảnh</small></td>
              <td>${formatVnd(x.price)}</td>
              <td>${CATEGORY_LABEL.get(x.category)}</td>
              <td class="act">
                <button disabled=${busy || i === 0} aria-label="Lên trên" onClick=${() => move(i, -1)}>↑</button>
                <button disabled=${busy || i === list.length - 1} aria-label="Xuống dưới" onClick=${() => move(i, 1)}>↓</button>
                <button onClick=${() => setEditId(x.id)}>Sửa</button>
                <button class="danger" disabled=${busy} onClick=${() => remove(x)}>Xóa</button>
              </td>
            </tr>`)}
          </tbody>
        </table>`}`;
}
```

- [ ] **Step 9: `client/src/seller/menu.ts`**

```ts
import { html } from "../admin/html.ts";
import { api } from "../api.ts";
import { MENU_IMAGES_MAX, type SellerView, type UploadTarget } from "../../../shared/seller.ts";
import { ImageManager } from "./images.ts";

const MENU: UploadTarget = { kind: "menu" };

export function MenuTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  const setPaths = async (paths: string[]) => {
    await api("/api/seller/menu", { method: "PUT", body: JSON.stringify({ paths }) });
    await p.reload();
  };
  return html`
    <div class="card wide">
      <h3>Ảnh menu</h3>
      <p class="muted"><small>Tối đa ${MENU_IMAGES_MAX} ảnh, theo thứ tự ở đây. Người mua bấm vào bảng menu ở sạp để xem.</small></p>
      <${ImageManager} paths=${p.data.stall.menuPaths} max=${MENU_IMAGES_MAX} target=${MENU}
        imageBase=${p.imageBase} uploadsEnabled=${p.data.uploads}
        onSetPaths=${setPaths} onUploaded=${() => { void p.reload(); }} />
    </div>`;
}
```

- [ ] **Step 10: `client/src/seller/seller.css`**

```css
/* Thêm cho trang /seller (dùng chung admin.css). */
a.btn { display: inline-block; padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--text); text-decoration: none; }
a.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.card.wide { max-width: 760px; }
textarea { font: inherit; padding: 6px 8px; border: 1px solid var(--line); border-radius: 8px; width: 100%; resize: vertical; }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.tag { display: inline-block; font-size: 12px; padding: 1px 6px; border-radius: 6px; background: #e8f1fd; color: var(--accent); }
td.pic { width: 56px; }
td.pic img, .noimg { display: block; width: 48px; height: 48px; border-radius: 6px; object-fit: cover; background: #eee; }
tr.editing td { background: #f3f8ff; }
.images { display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.thumb { position: relative; margin: 0; width: 112px; padding: 4px; border: 1px solid var(--line); border-radius: 8px; background: #fff; display: flex; flex-direction: column; gap: 4px; }
.thumb img { width: 100%; height: 96px; object-fit: cover; border-radius: 6px; }
.thumb .tag { position: absolute; top: 8px; left: 8px; }
.thumb-act { display: flex; gap: 4px; }
.thumb-act button { flex: 1; padding: 2px 0; }
.thumb.job { justify-content: center; min-height: 140px; font-size: 12px; }
.job-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.thumb progress { width: 100%; }
label.pick { display: inline-block; padding: 6px 12px; border: 1px dashed var(--accent); border-radius: 8px; color: var(--accent); cursor: pointer; }
/* admin.css ẩn cột 3 trên màn hẹp; ở trang này cột 3 là Giá nên ẩn cột Loại (4) thay vào đó. */
@media (max-width: 640px) {
  body.seller th:nth-child(3), body.seller td:nth-child(3) { display: table-cell; }
  body.seller th:nth-child(4), body.seller td:nth-child(4) { display: none; }
  .row2 { grid-template-columns: 1fr; }
}
```

- [ ] **Step 11: Kiểm tra**

Run: `npm run typecheck && npm run build && ls client/dist/seller/index.html`
Expected: sạch; có `client/dist/seller/index.html`.

> Nếu typecheck báo lỗi kiểu ở `html\`…\`` (ví dụ prop của component), sửa đúng kiểu props. Chỉ ép `as any` ở đúng chỗ nếu không còn cách khác, và ghi comment lý do.

- [ ] **Step 12: Commit**

```bash
git add client/vite.config.ts client/seller client/src/seller
git commit -m "Trang /seller (Preact + htm): sạp của tôi, sản phẩm (sắp xếp, ảnh, bày quầy), menu; upload có tiến độ và thử lại"
```

---

### Task 11: HUD: nút Quản lý sạp, tên ở màn hẹp, Đăng xuất khi bị khóa

**Files:** Sửa `client/index.html`, `client/src/main.ts`, `client/src/style.css`

- [ ] **Step 1: `client/index.html`.**

Trong `<span class="user-box hidden" id="userBox">`, thêm ngay trước dòng `<a class="outfit-btn hidden" id="adminLink" …>`:

```html
        <a class="outfit-btn hidden" id="sellerLink" href="/seller/">Quản lý sạp</a>
```

Trong thẻ `#joinForm`, thêm ngay sau dòng `<button type="button" id="joinLoginBtn" class="hidden">Đăng nhập Google</button>`:

```html
      <button type="button" id="joinLogoutBtn" class="hidden">Đăng xuất</button>
```

- [ ] **Step 2: `client/src/main.ts`: trạng thái bị khóa.**
  - Đổi `import { api, getConfig, loadCatalog } from "./api.ts";` thành `import { api, ApiError, getConfig, loadCatalog } from "./api.ts";`.
  - Ngay dưới dòng `let meError = "";`, thêm:

```ts
/** /api/me trả 403 (bị khóa) hoặc 409 (email gắn với tài khoản khác): đăng nhập lại cũng không vào được → mời đăng xuất. */
let meBlocked = false;
```

  - Thay toàn bộ hàm `loadMe` bằng:

```ts
async function loadMe() {
  meError = "";
  meBlocked = false;
  if (!(await accessToken())) { meInfo = null; return; }
  try {
    meInfo = await api<MeView>("/api/me");
  } catch (e) {
    meInfo = null;
    meError = (e as Error).message;
    meBlocked = e instanceof ApiError && (e.status === 403 || e.status === 409);
  }
}
```

- [ ] **Step 3: `renderUserBox`.** Thay toàn bộ hàm bằng:

```ts
function renderUserBox() {
  $("loginBtn").classList.toggle("hidden", !authEnabled() || meInfo !== null || meBlocked);
  $("userBox").classList.toggle("hidden", meInfo === null);
  $("userName").textContent = meInfo?.displayName ?? "";
  $("sellerLink").classList.toggle("hidden", meInfo?.stallId == null);
  $("adminLink").classList.toggle("hidden", meInfo?.role !== "admin");
}
```

- [ ] **Step 4: Thẻ "Vào chợ" có trạng thái `blocked`.**
  - Đổi comment và kiểu `JoinView`:

```ts
/**
 * guest: chưa cấu hình Supabase → tự nhập tên như trước.
 * checking: đang kiểm tra đăng nhập · login: cần đăng nhập Google
 * blocked: tài khoản bị khóa / email trùng → chỉ cho đăng xuất
 * confirm: đã đăng nhập lần đầu → hỏi có đổi tên không · joining: đang vào phòng.
 */
type JoinView = "guest" | "checking" | "login" | "blocked" | "confirm" | "joining";
```

  - Trong `showJoin`, thêm vào object `status` dòng `blocked: "Tài khoản này không vào được chợ",`. Thêm ngay sau dòng `$("joinLoginBtn").classList.toggle(...)`:

```ts
  $("joinLogoutBtn").classList.toggle("hidden", view !== "blocked");
```

  - Trong `proceedLoggedIn`, đổi dòng `if (!meInfo) { showJoin("login", meError); return; }` thành:

```ts
  if (!meInfo) { showJoin(meBlocked ? "blocked" : "login", meError); return; }
```

  - Thêm handler ngay dưới dòng `$("logoutBtn").addEventListener(...)`:

```ts
$("joinLogoutBtn").addEventListener("click", async () => { await signOut(); location.reload(); });
```

- [ ] **Step 5: `client/src/style.css`: tên ở màn hẹp.** Thay dòng

```css
@media (max-width: 560px) { #userName { display: none; } }
```

bằng:

```css
/* Màn hẹp: vẫn hiện tên (rút gọn "…") để bấm đổi tên được. */
@media (max-width: 560px) { #userName { display: inline-block; max-width: 72px; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; } }
```

- [ ] **Step 6: Kiểm tra**

Run: `npm run typecheck && npm run build`
Expected: sạch.

- [ ] **Step 7: Commit**

```bash
git add client/index.html client/src/main.ts client/src/style.css
git commit -m "HUD: nút Quản lý sạp; tên vẫn hiện (rút gọn) trên màn hẹp; tài khoản bị khóa thì mời đăng xuất"
```

---

### Task 12: Tài liệu và biến môi trường

**Files:** Sửa `README.md`, `docs/supabase-setup.md`, `render.yaml`

- [ ] **Step 1: `render.yaml`.** Thêm ngay sau khối `- key: SUPABASE_ANON_KEY` / `sync: false`:

```yaml
      # Khóa service role / Secret key: chỉ server dùng cho Storage (upload ảnh). Không bao giờ gửi xuống client.
      - key: SUPABASE_SERVICE_ROLE_KEY
        sync: false
```

- [ ] **Step 2: `docs/supabase-setup.md`.**

Trong bảng ở mục "3. Biến môi trường", thêm một dòng ngay sau `SUPABASE_ANON_KEY`:

```markdown
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_…` (hoặc khóa `service_role` dạng `eyJ…`). **Chỉ đặt ở server** |
```

Thêm mục mới ở cuối file:

```markdown
## 4. Ảnh sản phẩm và menu (Storage)

1. Lấy khóa bí mật: Supabase → **Project Settings → API Keys**.
   - Tab **API Keys** → mục **Secret keys** → bấm hiện rồi chép khóa `sb_secret_…`.
   - Project cũ dùng tab **Legacy API Keys** → khóa **`service_role`** (`eyJ…`).
   - Dùng một trong hai.
2. Đặt `SUPABASE_SERVICE_ROLE_KEY=…` vào `.env.local` khi chạy local, và vào Render → service → **Environment** khi deploy.
   Khóa này bỏ qua mọi quyền trong project, nên **không** dán vào chat, không commit, không đặt trong code client.
   Server chỉ dùng khóa này để gọi Storage, và `/api/config` không bao giờ trả khóa này xuống client.
3. Khi khởi động, server tự tạo (hoặc cập nhật) hai bucket:
   - `public-images` (công khai): ảnh sản phẩm, ảnh menu, banner đã duyệt.
   - `pending` (riêng tư): banner chờ duyệt (bước 6).
   - Cả hai giới hạn 2 MB mỗi file và chỉ nhận `image/webp`, `image/jpeg`, `image/png`.
   - Log khi xong: `[storage] Bucket public-images và pending đã sẵn sàng`.
4. Thiếu khóa: trang `/seller/` vẫn sửa được sản phẩm nhưng không upload được ảnh (`/api/uploads` trả 503).
5. Mỗi 24 giờ (lần đầu là 5 phút sau khi khởi động), server xóa ảnh trong `public-images/stalls/` cũ hơn 24 giờ mà không gắn với sản phẩm, menu hay banner nào. Đặt `IMAGE_CLEANUP=0` để tắt.
6. Lỗi thường gặp:
   - Log `[storage] Chưa tạo/cập nhật được bucket …` → khóa sai, hoặc dán nhầm anon key. Nếu đang dùng `sb_secret_…` mà vẫn lỗi 401/403, thử khóa `service_role` ở tab Legacy.
   - Upload trên trình duyệt báo `HTTP 4xx` → mở DevTools → Network, xem request `PUT …/object/upload/sign/…` để biết lý do.
```

- [ ] **Step 3: `README.md`.**

Thêm mục mới ngay sau mục `### Trang quản trị /admin/` (trước đoạn tiếp theo cùng cấp):

```markdown
### Trang quản lý sạp `/seller/`

Người bán đăng nhập Google bằng đúng email mà admin đã gán cho sạp. Thanh trên cùng của chợ có nút **Quản lý sạp**, chỉ hiện với tài khoản đang có sạp. Trang gồm:

- **Sạp của tôi:** tên sạp, mã ô, số sản phẩm, nút Vào chợ. Tên sạp, ô và màu mái do admin đặt.
- **Sản phẩm:** thêm, sửa, xóa; nút ↑ ↓ để sắp xếp. Mỗi sản phẩm gồm:
  - tên (≤ 80 ký tự), giá (đồng), mô tả (≤ 2000 ký tự), loại;
  - tối đa 10 ảnh, ảnh đầu tiên là ảnh chính;
  - ô **Bày trên quầy** (tối đa 5 món mỗi sạp).
- **Menu:** tối đa 5 ảnh. Người mua xem khi bấm vào bảng menu ở sạp.

Ảnh được nén ngay trên trình duyệt thành WebP (1600 px và 400 px), rồi upload thẳng lên Supabase Storage qua signed URL. Server chỉ kiểm tra file rồi ghi vào DB. Server cần `SUPABASE_SERVICE_ROLE_KEY` (xem [`docs/supabase-setup.md`](docs/supabase-setup.md) mục 4); thiếu khóa thì vẫn sửa được sản phẩm nhưng không upload được ảnh. Mỗi 24 giờ server xóa ảnh đã upload mà không gắn với sản phẩm hay menu nào; đặt `IMAGE_CLEANUP=0` để tắt.
```

Trong mục "Deploy lên Render", đổi câu `Render sẽ hỏi DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAILS khi tạo service từ Blueprint.` thành:

```markdown
Render sẽ hỏi `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAILS` khi tạo service từ Blueprint.
```

Trong phần "Cấu trúc", thêm các dòng (giữ cách căn cột như các dòng xung quanh):
- `imageStore.ts        Supabase Storage (signed upload, kiểm tra, xóa ảnh)`
- `rateLimit.ts         giới hạn tốc độ theo người dùng (429)`
- `seller/              hàm DB cho người bán (products, stall, uploads, cleanup)`
- `api/seller.ts        /api/seller/* và /api/uploads/* (người bán có sạp)`
- `client/seller/ + src/seller/  trang /seller (Preact + htm)`
- `src/ui/              nén ảnh và upload (dùng cho trang người bán)`

- [ ] **Step 4: Commit**

```bash
git add README.md docs/supabase-setup.md render.yaml
git commit -m "Tài liệu: trang /seller, SUPABASE_SERVICE_ROLE_KEY, bucket ảnh, dọn ảnh mồ côi"
```

---

### Task 13: Kiểm tra tổng thể

**Files:** không tạo mới. Chỉ sửa nếu phát hiện lỗi; sửa thì commit riêng, nêu rõ lỗi.

- [ ] **Step 1: Toàn bộ test, typecheck, build**

Run: `npx vitest run && npm run typecheck && npm run build && ls client/dist/seller/index.html client/dist/admin/index.html`
Expected: tất cả PASS, sạch, có cả hai file.

- [ ] **Step 2: Không lộ khóa bí mật ra client**

Run: `grep -rn "SERVICE_ROLE\|serviceRole" client/src shared; grep -c "SUPABASE_SERVICE_ROLE_KEY" client/dist -r | grep -v ":0" || echo "dist sạch"`
Expected: lệnh `grep` đầu không in gì; lệnh sau in `dist sạch`.

- [ ] **Step 3: Trình duyệt, không có Supabase** (Chrome DevTools MCP)
  - Chạy `DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run dev`.
  - Mở `http://localhost:5173/seller/`. Trang phải hiện "Quản lý sạp" và "Server chưa cấu hình đăng nhập (SUPABASE_URL)." Console không có lỗi (`list_console_messages`).
  - `curl -s -w " %{http_code}\n" -X POST localhost:2567/api/uploads` → `{"error":"Cần DATABASE_URL và SUPABASE_URL"} 503`.
  - Mở `http://localhost:5173/?name=T`. Chợ chạy như trước; hai nút Quản lý sạp và Admin bị ẩn.
  - **Màn hẹp:** `resize_page` 375×740. Dùng `evaluate_script` để bỏ class `hidden` của `#userBox` và `#sellerLink`, rồi đặt `#userName` thành `"Nguyễn Văn Một Hai Ba"`. Chụp ảnh: tên hiện rút gọn có "…", các nút không bị đẩy ra ngoài màn hình. Xong thì tải lại trang.

- [ ] **Step 4 (tùy chọn): Supabase thật.** Không đọc, in hay `cat` nội dung `.env.local`. Chỉ nạp file vào môi trường của lệnh:

```bash
set -a; . ./.env.local; set +a
test -n "${SUPABASE_SERVICE_ROLE_KEY:-}" && echo "có khóa service role" || echo "không có khóa"
```

  - Nếu **không có khóa**: bỏ qua bước này, ghi trong báo cáo là "chưa thử upload thật".
  - Nếu **có khóa**: chạy `npm run dev` trong cùng shell đó. Log server phải có dòng `[storage] Bucket public-images và pending đã sẵn sàng`, và không có dòng `Chưa tạo/cập nhật được bucket`. Tắt server sau khi xem log.
  - Upload thật cần đăng nhập Google bằng tài khoản người bán, nên **người dùng tự thử**. Đưa người dùng danh sách sau:
    1. Admin gán sạp cho email của bạn (trang `/admin/`), rồi mở chợ: nút **Quản lý sạp** hiện ra.
    2. Trên `/seller/`, thêm sản phẩm, bấm Lưu, rồi thêm 2–3 ảnh. Thanh tiến độ chạy và ảnh nhỏ hiện ra.
    3. Đổi thứ tự ảnh bằng ‹ ›, xóa một ảnh. Trong Supabase → Storage → `public-images`, hai file (`.webp` và `_s.webp`) của ảnh đó đã biến mất.
    4. Bật "Bày trên quầy" cho 5 món. Món thứ 6 bị khóa ô chọn.
    5. Thêm 1–2 ảnh menu.
    6. Gọi `GET /api/stalls/<id>`: có URL ảnh, `version` tăng sau mỗi lần sửa.
    7. Ngắt mạng giữa lúc upload (DevTools → Offline): ảnh báo lỗi và có nút **Thử lại**. Bật mạng lại, bấm Thử lại thì upload xong.

- [ ] **Step 5: Commit (chỉ khi có sửa)**

```bash
git add <các file đã sửa>
git commit -m "Sửa lỗi phát hiện khi kiểm tra tổng thể bước 3: <mô tả ngắn>"
```

---

## Tự rà soát (đã làm khi viết)

- **Phủ spec bước 3:**
  - `ImageStore` và bucket: Task 3 và 8.
  - API người bán (sạp, sản phẩm, sắp xếp, menu, upload, confirm): Task 2, 4, 5, 7.
  - Giới hạn tốc độ: Task 6.
  - Dọn ảnh mồ côi (24 giờ và một lần lúc khởi động) và xóa file khi xóa sản phẩm hoặc ảnh: Task 7 và 8.
  - Trang `/seller` và luồng upload (nén WebP 1600/400, tiến độ, thử lại từng ảnh): Task 9 và 10.
  - Nút Quản lý sạp: Task 11.
  - Trang phục và banner được ghi rõ trong "Khác spec".
- **Giới hạn ở §10 đều có test:** độ dài tên và mô tả, giá nguyên trong 0–1e9, loại hợp lệ (validate.test); 5 món trên quầy (products.test, seller.test); 10 ảnh và 5 ảnh menu (uploads.test); quyền sở hữu sạp, tức sản phẩm sạp khác trả 404 (products.test, seller.test); tiền tố đường dẫn khi confirm (paths.test, uploads.test, seller.test).
- **An toàn:**
  - Khóa service role chỉ đọc trong `env.ts` và `index.ts`. `/api/config` liệt kê trường cụ thể nên khóa không thể lọt ra. Task 13 Step 2 kiểm tra lại `client/` và `dist/`.
  - Đường dẫn ảnh do server tạo; confirm chặn `../`, sạp khác, sản phẩm khác và bản `_s`.
  - Signed URL không cho ghi đè.
  - Các thao tác ghi khóa dòng sạp, nên phép đếm giới hạn đúng khi nhiều request chạy song song.
  - Job dọn ảnh tự dừng khi định xóa hơn một nửa số file.
- **Không gọi Supabase thật trong test:** `SupabaseImageStore` được test bằng `fetch` giả truyền qua `createClient(…, { global: { fetch } })`; mọi test khác dùng `MemoryImageStore`.
- **Supabase-js đã đối chiếu với `node_modules`:**
  - Chữ ký các hàm: `createSignedUploadUrl`, `info`, `exists`, `list`, `remove`, `copy`, `getBucket`, `createBucket`, `updateBucket` (`@supabase/storage-js/dist/index.d.mts`).
  - Đường dẫn REST và body (`index.mjs`): `object/upload/sign`, `object/info`, `object/list`, `DELETE object/{bucket}` với `prefixes`, `object/copy` với `destinationBucket`, `bucket/{id}`.
  - Cách trình duyệt upload lên signed URL: `FormData` gồm `cacheControl` và file, kèm header `x-upsert`.
- **Rà placeholder:** không có TBD. Chỗ duy nhất cần người dùng làm là thử upload thật (Task 13 Step 4), vì cần đăng nhập Google.
- **Tên dùng nhất quán:**
  - Hằng và kiểu dùng chung: `SellerView`, `SellerProduct`, `SellerStall`, `ProductInput`, `UploadTarget`, `UploadConfirm`, `UploadTicket`, `thumbPath`, `formatVnd`.
  - Storage: `ImageStore`, `SupabaseImageStore`, `MemoryImageStore`, `PUBLIC_BUCKET`.
  - Hàm DB: `lockStall`, `bumpVersion`, `createProduct`, `updateProduct`, `deleteProduct`, `reorderProducts`, `getSellerView`, `setMenu`, `createUpload`, `confirmUpload`, `isOwnImagePath`, `withThumbs`, `cleanupOrphans`, `startOrphanCleanup`.
  - Server và client: `requireStall`, `RateLimiter`, `rateLimit`, `handle`, `sellerApiRoutes`, `resizeImage`, `fitSize`, `uploadImage`, `ImageManager`.
- **Rủi ro còn lại (cần người dùng xác nhận khi thử thật):**
  - Header khi `PUT` lên signed URL. Kế hoạch gửi `apikey` + `x-upsert` + `FormData`, giống supabase-js. Nếu Storage trả 401, thêm `Authorization: Bearer <anon key>` trong `putFile`.
  - Safari cũ không xuất được WebP từ canvas. Khi đó trang báo lỗi rõ ràng và gợi ý dùng trình duyệt khác.
  - Với khóa dạng mới `sb_secret_…`, supabase-js 2.119.2 tự gửi khóa đúng cách. Nếu vẫn lỗi, tài liệu hướng dẫn dùng khóa `service_role` ở tab Legacy.
