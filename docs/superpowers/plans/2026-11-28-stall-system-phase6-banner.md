# Hệ thống sạp – Bước 6: Banner quảng cáo (người bán upload, admin duyệt, hiện trong chợ 3D) – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người bán upload một banner quảng cáo (ảnh cắt giữa tỉ lệ 2:1) ở tab **Banner** của `/seller/`. Banner nằm trong bucket riêng tư `pending` cho tới khi admin duyệt ở tab **Duyệt banner** của `/admin/`. Duyệt xong, banner hiện trong chợ 3D trên một tấm bảng ở vách sau của sạp. Trình duyệt chỉ tải banner của sạp cách ≤ 40 m, tối đa 8 banner cùng lúc, và giải phóng texture ngay khi banner ra khỏi tầm hoặc bị thay.

**Architecture:**
- **Server**
  - `server/seller/banner.ts`: mọi thao tác DB + Storage của banner (gửi, hủy, gỡ, duyệt, từ chối, danh sách chờ duyệt). Mọi lệnh ghi khóa dòng sạp (`for update`). Duyệt và từ chối nhận **đường dẫn mà admin đang xem**; nếu bản đang chờ đã khác thì trả 409.
  - `server/api/banners.ts`: hai hàm gắn route vào router có sẵn: `sellerBannerRoutes` (router `/api/seller`) và `adminBannerRoutes` (router `/api/admin`). Cách này giống `adminOrderRoutes` của nhánh đơn hàng, nên `admin.ts` chỉ thêm một dòng.
  - `/api/uploads` nhận thêm `kind: 'banner'`. File vào bucket `pending` ở `stalls/{stallId}/banner/{uuid}.webp` (+ `_s`).
  - `ImageStore` thêm `createSignedUrls` (một request cho nhiều file) để xem trước ảnh trong bucket riêng tư, hạn 10 phút.
  - Job dọn ảnh mồ côi quét thêm bucket `pending`.
- **Client**
  - `client/src/ui/imageResize.ts`: thêm `centerCrop`, `bannerPlan` (hàm thuần) và `resizeBanner`. `client/src/ui/upload.ts`: thêm `uploadBanner`.
  - `/seller/`: tab **Banner** (`client/src/seller/banner.ts`). `/admin/`: tab **Duyệt banner** (`client/src/admin/banners.ts`).
  - Chợ 3D: `client/src/bannerLayout.ts` (hàm thuần: vị trí tấm bảng, chọn 8 banner gần nhất, so khác) và `client/src/banners.ts` (`BannerManager`: tải texture, tạo/gỡ mesh, thử lại khi lỗi). `main.ts` chỉ thêm 4 chỗ nhỏ.

**Tech Stack:** như bước 3–5. Không thêm package. `@supabase/storage-js` 2.119.2 đã có `createSignedUrls(paths, expiresIn)` (`POST /storage/v1/object/sign/{bucket}` với body `{ expiresIn, paths }`) và `copy(from, to, { destinationBucket })`. Không có migration mới: các cột `banner_path`, `banner_pending_path`, `banner_status`, `banner_reject_reason` đã có từ `001_init.sql`.

**Spec:** `docs/superpowers/specs/2026-11-27-stall-system-design.md` mục 2 (người bán upload, admin duyệt), 4 (các cột banner, bucket `public-images` công khai và `pending` riêng tư, đường dẫn `stalls/{stallId}/banner/{uuid}.webp`), 6 (`POST /api/uploads` với `kind: 'banner'`, API duyệt banner, signed URL 10 phút), 7 (Banner trong chợ), 9 (phần Banner ở `/seller/`, luồng upload banner 2:1 1600/400, dọn file mồ côi), 11 (kiểm tra giải phóng banner bằng `renderer.info`), 12 (bước 6).

**Điều kiện trước:** bước 5 (người bán trong chợ) đã merge vào `main`. Lúc viết kế hoạch, bước 5 nằm ở nhánh `feature/stall-phase5` (commit `a1d1ec8`). Tạo nhánh `feature/stall-phase6` từ `main` sau khi merge. Kế hoạch này dùng từ các bước trước:
- Bước 3: `ImageStore`, `MemoryImageStore`, `createUpload`/`confirmUpload`, `isOwnImagePath`, `withThumbs`, `thumbPath`, `putFile`, `resizeImage`, `fitSize`, `handle`, `requireStall`, `seedSellers`, trang `/seller/` (mảng `TABS`).
- Bước 4: `faceAisle`, `STALL_D`, `SlotLike` trong `client/src/counterLayout.ts`; `__game.goTo`/`faceTo` để thử trên trình duyệt.
- Bước 5: `STALL_DEPTH` trong `shared/seat.ts` (bước 5 cho `STALL_D` lấy từ đây).

**Khác spec:**
- **Vị trí tấm bảng:** dựng ở vách sau của sạp nhưng **nhô lên trên mép sau mái**, không treo dưới mái. Camera đi theo người chơi ở độ cao 4.4 m và nhìn xuống. Từ đó, biển tên (treo ở 1.9–3.0 m phía trước) và chính mái sạp che gần hết vách sau dưới mái: chỉ thấy được phần thấp hơn khoảng 1.9 m, mà phần đó là kệ hàng. Tấm bảng 2.8 × 1.4 m đặt sau mép sau mái 4 cm, mép dưới thấp hơn mép mái 8 cm, nên nhìn từ lối đi trông như dựng lên từ sau mái, không lơ lửng. Số đo nằm trong `bannerLayout.ts` và có test khóa lại các con số lấy từ `scene.ts`.
- **`banner_status` theo bản gửi gần nhất:** `pending` = đang có bản chờ; `rejected` = bản gần nhất bị từ chối và người bán chưa bấm "Đã hiểu"; `approved` = đang có banner hiện trong chợ; `none` = chưa có gì. Banner đã duyệt **vẫn hiện** trong lúc bản mới chờ duyệt hoặc bị từ chối. Thay banner chỉ xảy ra khi admin duyệt bản mới.
- **Gửi, hủy hoặc từ chối không tăng `version` và không nạp lại catalog**, vì catalog công khai không đổi (bản chờ duyệt không ai thấy). Chỉ **duyệt** và **gỡ banner** mới tăng `version`, nạp lại catalog và báo room. Spec ghi "mọi thao tác ghi đều tăng version"; làm vậy ở đây chỉ khiến mọi người trong chợ tải lại `/api/stalls` vô ích.
- **Duyệt/từ chối phải gửi kèm `path`** là bản admin đang xem. Bản đang chờ đã khác (người bán vừa gửi bản mới hoặc vừa hủy, hoặc admin khác vừa xử lý) thì trả **409**. Spec chỉ ghi `POST …/approve` không có body.
- **Thêm hai API cho người bán** (spec chỉ nói "Banner: ảnh hiện tại, ảnh chờ duyệt, lý do từ chối"):
  - `DELETE /api/seller/banner/pending`: hủy bản chờ duyệt, hoặc ẩn thông báo từ chối ("Đã hiểu").
  - `DELETE /api/seller/banner`: gỡ banner đang hiển thị.
- **`GET /api/seller/stall`** trả thêm `banner: SellerBanner`, trong đó bản chờ duyệt có signed URL hạn 10 phút (cả bản lớn và bản `_s`). Hai trường cũ `stall.bannerStatus` và `stall.bannerRejectReason` vẫn giữ.
- **`createSignedUrls`** (một request cho cả danh sách) thay cho `createSignedUrl` từng file: danh sách duyệt có thể có hàng chục sạp × 2 file.
- **Ảnh nhỏ thì không phóng to:** bản lớn có cạnh ngang ≤ 1600 px (ví dụ ảnh 1000×500 giữ nguyên 1000×500); bản nhỏ luôn là 400×200. Ảnh mà sau khi cắt 2:1 nhỏ hơn 400×200 thì báo lỗi "Ảnh quá nhỏ".
- **Ngưỡng có độ trễ:** banner mới chỉ được tải khi cách ≤ 40 m. Banner đang hiện thì được giữ tới 44 m và được cộng 2 m ưu tiên khi xếp hạng. Như vậy đi qua lại ở ranh giới không làm tải đi tải lại.
- **Ảnh lỗi** (404, CORS, file hỏng): bỏ qua, không báo lỗi, thử lại sau 60 giây. Trong thời gian đó, chỗ của banner lỗi nhường cho sạp gần kế tiếp.
- **Banner không phải `decor`:** vẫn hiện khi chất lượng là Thấp. Tối đa 8 mesh nên tối đa +8 draw call ở cả hai mức.
- **Chưa tải xong thì không có gì:** không dựng tấm bảng giữ chỗ. Dựng tấm giữ chỗ cho mọi sạp có banner sẽ tốn thêm một draw call.
- **`bannerUrl` khi `imageBase` rỗng** (chạy local không có Supabase): trả nguyên `banner_path`, giống ảnh sản phẩm và ảnh menu từ bước 3. Trước đây trả `null`. Nhờ vậy kiểm tra trên trình duyệt dùng được data URI ghi thẳng vào DB test. Trên Render `imageBase` luôn có, nên không đổi gì.
- **Dọn file mồ côi** quét thêm bucket `pending` (prefix `stalls/`): file cũ hơn 24 giờ mà không phải `banner_pending_path` của sạp chưa gỡ nào thì bị xóa. Kết quả trả thêm trường `pending`.
- **Thứ tự tab admin** theo spec: Sạp · Người dùng · Duyệt banner · Cài đặt (sau khi merge nhánh đơn hàng thì Đơn hàng và Doanh thu đứng sau Sạp, xem "Phối hợp").

**Giả định về bước 5** (đọc từ nhánh `feature/stall-phase5`, commit `a1d1ec8`; nếu bản merge khác đi thì neo vào chỗ tương đương):
- `client/src/main.ts` vẫn có:
  - `let market = await buildMarket(scene, catalog);` và dòng `const stallCache = new StallDetailCache(…);` ngay sau `applyQuality();`;
  - trong `reloadCatalog()`: `market = await buildMarket(scene, next);` rồi `disposeMarket(scene, old);`;
  - trong `frame()`: `updateHover();` ngay trước `renderer.render(scene, camera);`, và vị trí người chơi là `my.x`, `my.z` (khi ngồi thì là vị trí ghế).
- `market.slots` vẫn là `SlotView[]` có `slot`, `x`, `z`, `side` và `stall` (`CatalogStall | null`, có `id`, `bannerUrl`).
- Bước 5 không đặt gì ở phía trên mép sau mái: ghế đẩu ở trong sạp, người ngồi tĩnh ở ghế, bảng "Chủ sạp đang dạo chợ" là nhãn ở y = 1.5 m. Nếu sau này có gì ở đó thì sửa `BANNER_BACK`/`BANNER_Y`.
- Bước 5 thêm trường vào `__game` (`sitting`, `seats`…). Bước 6 **không** sửa `__game` mà dùng `window.__banners` riêng, để không đụng cùng khối code.
- Bước 5 sửa `server/catalog.ts` (thêm `seller_id`, `loadCatalogAndOwners`) và `server/index.ts` (`catalog.onChange`). Bước 6 chỉ sửa dòng `const url = …` trong `catalog.ts` và khối `adminApiRoutes(app, {…})` trong `index.ts`, không đụng các chỗ bước 5 sửa.
- Bước 5 không có migration. Bước 6 cũng không, nên không tranh số migration.
- `client/src/counterLayout.ts` vẫn export `STALL_D`, `faceAisle`, `SlotLike`.
- Mốc draw call ở Task 13 được đo **sau** bước 5 (đã có ghế đẩu và người ngồi tĩnh), nên phần "+≤ 8" chỉ tính riêng banner.

**Phối hợp với nhánh đơn hàng** (`feat/orders-payment`, `.worktrees/orders-payment`):
- **`server/api/admin.ts`:** nhánh đó thêm `adminOrderRoutes(r, d.sql);` ngay trước `app.use("/api/admin", r);`. Bước này thêm `adminBannerRoutes(r, …);` ở đúng chỗ đó. Khi merge, giữ cả hai dòng. `AdminDeps` của bước này chỉ thêm hai trường tùy chọn (`images?`, `imageBase?`), nên không phá test của nhánh đó.
- **`client/src/admin/app.ts`:** nhánh đó đổi sang `function view(tab, meId)` dùng `switch`. Bước này dùng **đúng khuôn đó** để khi merge chỉ còn xung đột ở dòng `type Tab`, mảng `TABS` và import. Giữ cả hai, theo thứ tự `["stalls", "Sạp"], ["orders", "Đơn hàng"], ["revenue", "Doanh thu"], ["users", "Người dùng"], ["banners", "Duyệt banner"], ["settings", "Cài đặt"]`, và gộp các `case`.
- **`client/src/seller/app.ts`:** nếu nhánh đó thêm tab người bán thì cũng chỉ xung đột ở `type Tab`/`TABS`/`switch`. Giữ cả hai.
- **`server/index.ts`:** nhánh đó thêm `orderApiRoutes(app, …)` sau `adminApiRoutes(...)`. Bước này chỉ sửa trong object truyền vào `adminApiRoutes`. Không xung đột về nội dung.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `shared/seller.ts` | Sửa | Hằng số banner, `SellerBanner`, `BannerTarget`, `UploadRequest`, `SellerView.banner` |
| `shared/admin.ts` | Sửa | `AdminBanner` |
| `server/imageStore.ts` (+ test) | Sửa | `createSignedUrls` |
| `server/test/imageStore.ts` | Sửa | `MemoryImageStore.createSignedUrls` |
| `server/seller/paths.ts` (+ test) | Sửa | `bannerDir`, `newBannerPath`, `isOwnBannerPath` |
| `server/seller/validate.ts` (+ test) | Sửa | `parseUploadRequest`, `parseUploadConfirmRequest`, `parseBannerPath`, `parseBannerReject` |
| `server/seller/banner.ts` (+ test) | Tạo | Gửi, hủy, gỡ, duyệt, từ chối, danh sách chờ duyệt, `bannerView` |
| `server/seller/stall.ts` | Sửa | `getSellerView` trả thêm `banner` |
| `server/api/banners.ts` (+ test) | Tạo | `sellerBannerRoutes`, `adminBannerRoutes` |
| `server/api/seller.ts`, `server/api/seller.test.ts` | Sửa | `/api/uploads` nhận `kind: 'banner'`; gắn route banner; sửa test cũ "kind banner → 400" |
| `server/api/admin.ts` | Sửa | `AdminDeps.images`, `imageBase`; gắn route duyệt banner |
| `server/index.ts` | Sửa | Truyền `images`, `imageBase` cho admin |
| `server/catalog.ts`, `server/catalog.test.ts` | Sửa | `bannerUrl` khi `imageBase` rỗng |
| `server/seller/cleanup.ts` (+ test) | Sửa | Quét thêm bucket `pending` |
| `client/src/ui/imageResize.ts` (+ test) | Sửa | `centerCrop`, `bannerPlan`, `resizeBanner` |
| `client/src/ui/upload.ts` | Sửa | `uploadBanner` |
| `client/src/seller/banner.ts`, `client/src/seller/app.ts` | Tạo/Sửa | Tab Banner |
| `client/src/admin/banners.ts`, `client/src/admin/app.ts`, `client/src/admin/admin.css` | Tạo/Sửa | Tab Duyệt banner; CSS dùng chung cho hai trang |
| `client/src/bannerLayout.ts` (+ test) | Tạo | Vị trí tấm bảng, `chooseBanners`, `diffBanners` |
| `client/src/banners.ts` (+ test) | Tạo | `BannerManager` |
| `client/src/main.ts` | Sửa | Tạo manager, `setSlots` khi dựng lại chợ, `update` mỗi khung hình, `window.__banners` |
| `README.md`, `docs/supabase-setup.md` | Sửa | Tài liệu |

Mọi lệnh dưới đây chạy từ thư mục gốc repo. Postgres test (`market3d-pg`, cổng 54329) phải đang chạy (`npm run test:db` nếu chưa). **Không test nào gọi Supabase thật**: Storage dùng `MemoryImageStore` hoặc `fetch` giả. Phần kiểm tra trên trình duyệt (Task 13) dùng DB test và data URI, không cần Supabase.

---

### Task 1: Kiểu dữ liệu và hằng số banner

**Files:** Sửa `shared/seller.ts`, `shared/admin.ts`

- [ ] **Step 1: `shared/seller.ts`.** Thêm ngay sau dòng `export const IMAGE_QUALITY = 0.82;`:

```ts
/** Banner: cắt giữa theo tỉ lệ rộng:cao = 2:1. Bản lớn có cạnh ngang ≤ IMAGE_FULL_PX, bản nhỏ đúng 400×200 (chợ 3D dùng bản nhỏ). */
export const BANNER_RATIO = 2;
/** Lý do từ chối banner (admin nhập, người bán đọc). */
export const BANNER_REASON_MAX = 200;
/** Hạn của signed URL xem trước banner chờ duyệt, tính bằng giây. */
export const BANNER_PREVIEW_TTL_S = 600;
```

- [ ] **Step 2:** Thêm ngay sau `export type BannerStatus = …;`:

```ts
/** Banner của sạp, cho trang người bán. */
export interface SellerBanner {
  status: BannerStatus;
  /** Banner đang hiện trong chợ (bucket public-images, client ghép imageBase). null = chưa có. */
  path: string | null;
  /** Bản chờ duyệt (bucket riêng tư): signed URL hạn 10 phút. null khi không có bản chờ, hoặc server thiếu khóa Storage. */
  pendingUrl: string | null;
  pendingThumbUrl: string | null;
  /** Lý do admin từ chối bản gần nhất (status = rejected). */
  rejectReason: string | null;
}
```

- [ ] **Step 3:** Trong `interface SellerView`, thêm ngay sau dòng `products: SellerProduct[];`:

```ts
  banner: SellerBanner;
```

- [ ] **Step 4:** Thêm ngay sau dòng `export type UploadConfirm = UploadTarget & { path: string };`:

```ts
/** Banner không gắn với sản phẩm/menu và vào bucket `pending`, nên tách khỏi UploadTarget (uploads.ts giữ nguyên). */
export type BannerTarget = { kind: "banner" };
/** POST /api/uploads và /api/uploads/confirm nhận cả ba loại. */
export type UploadRequest = UploadTarget | BannerTarget;
```

- [ ] **Step 5: `shared/admin.ts`.** Thêm vào cuối file:

```ts
/** GET /api/admin/banners: một banner đang chờ duyệt. */
export interface AdminBanner {
  stallId: number;
  code: string;
  stallName: string;
  /** Tên hiển thị của người bán (null nếu người bán chưa đăng nhập lần nào) */
  sellerName: string | null;
  sellerEmail: string | null;
  /** Đường dẫn bản chờ duyệt. Gửi lại nguyên văn khi duyệt/từ chối (khác bản đang chờ → 409). */
  path: string;
  /** Signed URL hạn 10 phút; null nếu file không còn trong Storage. */
  url: string | null;
  thumbUrl: string | null;
  /** Bản _s của banner đang hiện trong chợ (sẽ bị thay nếu duyệt), null nếu chưa có. */
  currentUrl: string | null;
}
```

- [ ] **Step 6: Typecheck.** Run: `npm run typecheck`
  Expected: **FAIL** đúng một chỗ: `server/seller/stall.ts` thiếu `banner` trong `SellerView`. Task 4 sửa chỗ này. Không có lỗi nào khác.

- [ ] **Step 7: Commit** (gộp với Task 2–4 nếu muốn typecheck sạch ở mỗi commit; nếu commit riêng, ghi rõ trong message):

```bash
git add shared/seller.ts shared/admin.ts
git commit -m "Banner: kiểu dữ liệu SellerBanner, AdminBanner, UploadRequest và hằng số (tỉ lệ 2:1, lý do ≤ 200, xem trước 10 phút)"
```

---

### Task 2: `ImageStore.createSignedUrls`

**Files:** Sửa `server/imageStore.ts`, `server/imageStore.test.ts`, `server/test/imageStore.ts`

- [ ] **Step 1: Viết test trước.** Thêm vào cuối `describe("SupabaseImageStore", …)` trong `server/imageStore.test.ts`:

```ts
  it("createSignedUrls: một request cho nhiều file, bỏ file lỗi; danh sách rỗng thì không gọi", async () => {
    const { store, calls } = fakeFetch((c) =>
      c.method === "POST" && c.path === "/storage/v1/object/sign/pending"
        ? ok([
            { path: "a.webp", signedURL: "/object/sign/pending/a.webp?token=t1", error: null },
            { path: "gone.webp", signedURL: null, error: "Either the object does not exist or you do not have access to it" },
          ])
        : NOT_FOUND);
    expect(await store.createSignedUrls("pending", [], 600)).toEqual(new Map());
    expect(calls).toEqual([]);
    const m = await store.createSignedUrls("pending", ["a.webp", "gone.webp"], 600);
    expect([...m]).toEqual([["a.webp", `${BASE}/storage/v1/object/sign/pending/a.webp?token=t1`]]);
    expect(calls[0].body).toEqual({ expiresIn: 600, paths: ["a.webp", "gone.webp"] });
  });
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/imageStore.test.ts`
Expected: FAIL vì `store.createSignedUrls is not a function`.

- [ ] **Step 3: Interface.** Trong `interface ImageStore` (`server/imageStore.ts`), thêm ngay sau dòng `copy(fromBucket: …): Promise<void>;`:

```ts
  /**
   * Signed URL để xem file trong bucket riêng tư, hạn `expiresIn` giây. Một request cho cả danh sách.
   * File không có (hoặc Storage báo lỗi riêng cho file đó) thì không có trong Map.
   */
  createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number): Promise<Map<string, string>>;
```

- [ ] **Step 4: Bản Supabase.** Trong `class SupabaseImageStore`, thêm ngay sau hàm `copy(…)`:

```ts
  async createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (paths.length === 0) return out;
    const { data, error } = await this.bucket(bucket).createSignedUrls(paths, expiresIn);
    if (error) throw error;
    for (const d of data) if (d.path && d.signedUrl && !d.error) out.set(d.path, d.signedUrl);
    return out;
  }
```

- [ ] **Step 5: Bản trong RAM.** Trong `class MemoryImageStore` (`server/test/imageStore.ts`), thêm ngay sau hàm `copy(…)`:

```ts
  async createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number) {
    const out = new Map<string, string>();
    for (const p of paths) {
      if (this.has(bucket, p)) out.set(p, `https://storage.test/object/sign/${bucket}/${p}?token=t&expiresIn=${expiresIn}`);
    }
    return out;
  }
```

- [ ] **Step 6: Chạy lại**

Run: `npx vitest run server/imageStore.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server/imageStore.ts server/imageStore.test.ts server/test/imageStore.ts
git commit -m "ImageStore: createSignedUrls (xem trước file trong bucket riêng tư, một request cho nhiều file)"
```

---

### Task 3: Đường dẫn banner và kiểm tra đầu vào

**Files:** Sửa `server/seller/paths.ts`, `server/seller/paths.test.ts`, `server/seller/validate.ts`, `server/seller/validate.test.ts`

- [ ] **Step 1: Viết test trước – đường dẫn.** Trong `server/seller/paths.test.ts`:
  - Đổi dòng import thành `import { isOwnBannerPath, isOwnImagePath, newBannerPath, newImagePath, withThumbs } from "./paths.ts";`
  - Thêm vào cuối file:

```ts
describe("đường dẫn banner", () => {
  it("newBannerPath: stalls/{id}/banner/{uuid}.webp; isOwnBannerPath chỉ nhận đúng thư mục banner của sạp", () => {
    const p = newBannerPath(3);
    expect(p).toMatch(/^stalls\/3\/banner\/[0-9a-f-]{36}\.webp$/);
    expect(isOwnBannerPath(p, 3)).toBe(true);
    expect(isOwnBannerPath(p, 4)).toBe(false);
    expect(isOwnBannerPath(p.replace("/banner/", "/menu/"), 3)).toBe(false);
    expect(isOwnBannerPath(p.replace(".webp", "_s.webp"), 3)).toBe(false);
    expect(isOwnBannerPath("stalls/3/banner/../menu/x.webp", 3)).toBe(false);
  });
});
```

- [ ] **Step 2: Viết test trước – đầu vào.** Trong `server/seller/validate.test.ts`:
  - Đổi dòng import thứ hai thành:

```ts
import {
  parseBannerPath, parseBannerReject, parseIdList, parseMenuEdit, parseProductInput, parseUploadConfirm,
  parseUploadConfirmRequest, parseUploadRequest, parseUploadTarget,
} from "./validate.ts";
import { BANNER_REASON_MAX } from "../../shared/seller.ts";
```

  - Thêm vào cuối file:

```ts
describe("banner", () => {
  it("parseUploadRequest / parseUploadConfirmRequest nhận thêm kind banner", () => {
    expect(parseUploadRequest({ kind: "banner" })).toEqual({ kind: "banner" });
    expect(parseUploadRequest({ kind: "menu" })).toEqual({ kind: "menu" });
    expect(parseUploadRequest({ kind: "product", productId: 3 })).toEqual({ kind: "product", productId: 3 });
    expect(() => parseUploadRequest({ kind: "poster" })).toThrow(ValidationError);
    expect(parseUploadConfirmRequest({ kind: "banner", path: "stalls/1/banner/a.webp" }))
      .toEqual({ kind: "banner", path: "stalls/1/banner/a.webp" });
    expect(() => parseUploadConfirmRequest({ kind: "banner" })).toThrow(ValidationError);
  });

  it("parseBannerPath / parseBannerReject: lý do gom khoảng trắng, 1–200 ký tự", () => {
    expect(parseBannerPath({ path: "x.webp" })).toBe("x.webp");
    expect(() => parseBannerPath({})).toThrow(ValidationError);
    expect(parseBannerReject({ path: "x.webp", reason: "  Ảnh   mờ \n quá " })).toEqual({ path: "x.webp", reason: "Ảnh mờ quá" });
    expect(() => parseBannerReject({ path: "x.webp" })).toThrow(ValidationError);
    expect(() => parseBannerReject({ path: "x.webp", reason: "   " })).toThrow(ValidationError);
    expect(() => parseBannerReject({ path: "x.webp", reason: "a".repeat(BANNER_REASON_MAX + 1) })).toThrow(ValidationError);
    expect(parseBannerReject({ path: "x.webp", reason: "a".repeat(BANNER_REASON_MAX) }).reason).toHaveLength(BANNER_REASON_MAX);
    expect(() => parseBannerReject({ reason: "Mờ" })).toThrow(ValidationError);
  });
});
```

  Test cũ `parseUploadTarget({ kind: "banner" })` → `ValidationError` vẫn giữ nguyên và vẫn phải PASS: `parseUploadTarget` không đổi.

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/seller/paths.test.ts server/seller/validate.test.ts`
Expected: FAIL vì thiếu `newBannerPath`, `parseUploadRequest`…

- [ ] **Step 4: `server/seller/paths.ts`.** Thêm vào cuối file:

```ts
/** Banner: `stalls/{id}/banner/{uuid}.webp` (+ `_s`), cùng đường dẫn ở bucket pending (chờ duyệt) và public-images (đã duyệt). */
export const bannerDir = (stallId: number) => `stalls/${stallId}/banner`;

export const newBannerPath = (stallId: number) => `${bannerDir(stallId)}/${randomUUID()}.webp`;

export function isOwnBannerPath(path: string, stallId: number): boolean {
  const dir = bannerDir(stallId) + "/";
  return path.startsWith(dir) && FILE_RE.test(path.slice(dir.length));
}
```

- [ ] **Step 5: `server/seller/validate.ts`.**
  - Trong khối import từ `../../shared/seller.ts`, thêm `BANNER_REASON_MAX` và `type UploadRequest`.
  - Thêm vào cuối file:

```ts
/** POST /api/uploads → thêm { kind: 'banner' } (bước 6). parseUploadTarget giữ nguyên cho uploads.ts. */
export function parseUploadRequest(body: unknown): UploadRequest {
  const b = asObject(body);
  if (b.kind === "banner") return { kind: "banner" };
  if (b.kind !== "product" && b.kind !== "menu") throw new ValidationError("kind phải là product, menu hoặc banner");
  return parseUploadTarget(b);
}

/** POST /api/uploads/confirm → như trên, kèm path. Thư mục của path được kiểm tra ở uploads.ts / banner.ts. */
export function parseUploadConfirmRequest(body: unknown): UploadRequest & { path: string } {
  return { ...parseUploadRequest(body), path: pathItem(asObject(body).path) };
}

/** POST /api/admin/banners/:id/approve → { path }: bản admin đang xem (khác bản đang chờ → 409). */
export function parseBannerPath(body: unknown): string {
  return pathItem(asObject(body).path);
}

/** POST /api/admin/banners/:id/reject → { path, reason } */
export function parseBannerReject(body: unknown): { path: string; reason: string } {
  const b = asObject(body);
  if (typeof b.reason !== "string") throw new ValidationError("Cần lý do từ chối");
  const reason = b.reason.replace(/\s+/g, " ").trim();
  if (!reason || reason.length > BANNER_REASON_MAX) {
    throw new ValidationError(`Lý do từ chối cần 1–${BANNER_REASON_MAX} ký tự`);
  }
  return { path: pathItem(b.path), reason };
}
```

- [ ] **Step 6: Chạy lại**

Run: `npx vitest run server/seller/paths.test.ts server/seller/validate.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server/seller/paths.ts server/seller/paths.test.ts server/seller/validate.ts server/seller/validate.test.ts
git commit -m "Banner: đường dẫn stalls/{id}/banner/{uuid}.webp, kiểm tra kind banner, path và lý do từ chối"
```

---

### Task 4: Hàm DB + Storage của banner (`server/seller/banner.ts`)

**Files:** Tạo `server/seller/banner.ts`, `server/seller/banner.test.ts`. Sửa `server/seller/stall.ts`

Quy tắc chung của file này:
- Mọi lệnh ghi khóa dòng sạp (`for update`). Thao tác của cùng một sạp chạy lần lượt.
- File được xóa **sau** khi DB đã ghi xong. Lỗi xóa chỉ ghi log; job dọn ảnh mồ côi xóa sau.
- Duyệt: chép hai file sang `public-images` **trước** khi khóa dòng sạp, vì gọi Storage mất vài trăm ms. Sau đó khóa dòng sạp và kiểm tra lại bản đang chờ. Nếu đã khác thì trả 409 và xóa bản vừa chép, **trừ khi** đường dẫn đó đang là banner đã duyệt (admin khác vừa duyệt) hoặc vẫn đang chờ (lỗi mạng khi chép; lần duyệt sau dùng lại).
- Supabase `copy` báo lỗi nếu file đích đã có. `copyToPublic` bỏ qua khi file đích đã có, và nuốt lỗi chép nếu sau đó file đích đã có (hai admin cùng chép).

- [ ] **Step 1: Viết test trước** – `server/seller/banner.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  approveBanner, cancelPendingBanner, confirmBanner, createBannerUpload, getSellerBanner, listPendingBanners,
  rejectBanner, removeBanner,
} from "./banner.ts";
import { getSellerView } from "./stall.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { IMAGE_MAX_BYTES, thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

/** Bản giả có móc: chạy `onCopy` một lần sau lần chép đầu tiên (giả lập người bán gửi bản mới đúng lúc admin duyệt). */
class HookStore extends MemoryImageStore {
  onCopy: (() => Promise<void>) | null = null;
  async copy(fb: Bucket, from: string, tb: Bucket, to: string) {
    await super.copy(fb, from, tb, to);
    const h = this.onCopy;
    this.onCopy = null;
    if (h) await h();
  }
}

const ZERO = "00000000-0000-0000-0000-000000000000";
let db: TestDb, store: HookStore, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new HookStore();
});

interface Row {
  banner_path: string | null; banner_pending_path: string | null; banner_status: string;
  banner_reject_reason: string | null; version: number;
}
const row = async (id = stall) => (await db.sql<Row[]>`
  select banner_path, banner_pending_path, banner_status, banner_reject_reason, version from stalls where id = ${id}`)[0];

/** Xin vé, giả lập trình duyệt PUT hai file vào bucket pending, rồi confirm. */
async function submit(id = stall, size = 5000): Promise<string> {
  const t = await createBannerUpload(store, id);
  store.put(PENDING_BUCKET, t.path, size);
  store.put(PENDING_BUCKET, thumbPath(t.path), 900);
  await confirmBanner(db.sql, store, id, t.path);
  return t.path;
}
const both = (p: string) => [p, thumbPath(p)];
const hasAll = (b: Bucket, p: string) => both(p).every((f) => store.has(b, f));
const hasNone = (b: Bucket, p: string) => both(p).every((f) => !store.has(b, f));

describe("người bán gửi banner", () => {
  it("vé: đường dẫn trong thư mục banner của sạp, signed URL của bucket pending", async () => {
    const t = await createBannerUpload(store, stall);
    expect(t.path).toMatch(new RegExp(`^stalls/${stall}/banner/[0-9a-f-]{36}\\.webp$`));
    expect(t.uploadUrl).toContain(`/${PENDING_BUCKET}/${t.path}`);
    expect(t.thumbUploadUrl).toContain(`/${PENDING_BUCKET}/${thumbPath(t.path)}`);
  });

  it("confirm: đặt pending, không đổi version; gọi lại cùng path không đổi gì; gửi bản mới thì xóa bản chờ cũ", async () => {
    const v0 = (await row()).version;
    const a = await submit();
    expect(await row()).toMatchObject({ banner_pending_path: a, banner_status: "pending", banner_path: null, version: v0 });
    const view = await confirmBanner(db.sql, store, stall, a);
    expect(view).toMatchObject({ status: "pending", path: null, rejectReason: null });
    expect(view.pendingUrl).toContain(a);
    expect(view.pendingThumbUrl).toContain(thumbPath(a));
    expect(hasAll(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    expect((await row()).banner_pending_path).toBe(b);
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
  });

  it("confirm: path của sạp khác hoặc sai thư mục → 400; chưa PUT → 400; > 2 MB → 400 và xóa file", async () => {
    const other = (await createBannerUpload(store, stall2)).path;
    store.put(PENDING_BUCKET, other);
    store.put(PENDING_BUCKET, thumbPath(other));
    await expect(confirmBanner(db.sql, store, stall, other)).rejects.toBeInstanceOf(ValidationError);
    await expect(confirmBanner(db.sql, store, stall, `stalls/${stall}/menu/${ZERO}.webp`)).rejects.toBeInstanceOf(ValidationError);
    const t = await createBannerUpload(store, stall);
    await expect(confirmBanner(db.sql, store, stall, t.path)).rejects.toThrow(/chưa upload xong/);
    store.put(PENDING_BUCKET, t.path, IMAGE_MAX_BYTES + 1);
    store.put(PENDING_BUCKET, thumbPath(t.path), 10);
    await expect(confirmBanner(db.sql, store, stall, t.path)).rejects.toThrow(/2 MB/);
    expect(hasNone(PENDING_BUCKET, t.path)).toBe(true);
    expect((await row()).banner_status).toBe("none");
  });

  it("getSellerView trả banner; không có Storage thì không có link xem trước", async () => {
    const a = await submit();
    expect((await getSellerView(db.sql, stall, true, store)).banner).toMatchObject({ status: "pending", path: null });
    expect((await getSellerView(db.sql, stall, true, store)).banner.pendingThumbUrl).toContain(thumbPath(a));
    expect((await getSellerView(db.sql, stall, false)).banner).toEqual({
      status: "pending", path: null, pendingUrl: null, pendingThumbUrl: null, rejectReason: null,
    });
  });
});

describe("admin duyệt / từ chối", () => {
  it("duyệt: chép sang public-images cùng path, đặt banner_path, tăng version, xóa bản chờ; lần sau trả banner cũ để xóa", async () => {
    const a = await submit();
    const v0 = (await row()).version;
    expect(await approveBanner(db.sql, store, stall, a)).toEqual({ replaced: null });
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "approved", version: v0 + 1 });
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    expect((await row()).banner_path).toBe(a); // banner cũ vẫn hiện trong lúc bản mới chờ duyệt
    expect(await approveBanner(db.sql, store, stall, b)).toEqual({ replaced: a });
    expect((await row()).banner_path).toBe(b);
  });

  it("path khác bản đang chờ → 409; path không thuộc sạp → 400; không có sạp → 404; file chờ mất → 409", async () => {
    const a = await submit();
    const b = (await createBannerUpload(store, stall)).path;
    await expect(approveBanner(db.sql, store, stall, b)).rejects.toBeInstanceOf(ConflictError);
    await expect(approveBanner(db.sql, store, stall2, a)).rejects.toBeInstanceOf(ValidationError);
    await expect(approveBanner(db.sql, store, 999999, `stalls/999999/banner/${ZERO}.webp`)).rejects.toBeInstanceOf(NotFoundError);
    await store.remove(PENDING_BUCKET, both(a));
    await expect(approveBanner(db.sql, store, stall, a)).rejects.toThrow(/upload lại/);
    expect((await row()).banner_path).toBeNull();
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("người bán gửi bản mới đúng lúc admin đang duyệt bản cũ → 409, bản chép dở bị xóa, bản mới vẫn chờ", async () => {
    const a = await submit();
    let b = "";
    store.onCopy = async () => { b = await submit(); };
    await expect(approveBanner(db.sql, store, stall, a)).rejects.toBeInstanceOf(ConflictError);
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, banner_status: "pending" });
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasAll(PENDING_BUCKET, b)).toBe(true);
  });

  it("hai admin duyệt cùng lúc: một người được, người kia 409; file public vẫn còn", async () => {
    const a = await submit();
    const r = await Promise.allSettled([approveBanner(db.sql, store, stall, a), approveBanner(db.sql, store, stall, a)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect((await row()).banner_path).toBe(a);
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("từ chối: lưu lý do, xóa bản chờ, banner đã duyệt vẫn giữ; path cũ → 409", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, a);
    const b = await submit();
    await expect(rejectBanner(db.sql, store, stall, `stalls/${stall}/banner/${ZERO}.webp`, "x")).rejects.toBeInstanceOf(ConflictError);
    await rejectBanner(db.sql, store, stall, b, "Ảnh mờ");
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "rejected", banner_reject_reason: "Ảnh mờ" });
    expect(hasNone(PENDING_BUCKET, b)).toBe(true);
    expect(await getSellerBanner(db.sql, store, stall)).toEqual({
      status: "rejected", path: a, pendingUrl: null, pendingThumbUrl: null, rejectReason: "Ảnh mờ",
    });
  });
});

describe("người bán hủy / gỡ", () => {
  it("hủy bản chờ: xóa file, trạng thái về approved/none; hủy khi bị từ chối = ẩn thông báo; không có gì thì vẫn trả trạng thái", async () => {
    const a = await submit();
    expect((await cancelPendingBanner(db.sql, store, stall)).status).toBe("none");
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    await approveBanner(db.sql, store, stall, b);
    const c = await submit();
    await rejectBanner(db.sql, store, stall, c, "Sai nội dung");
    expect(await cancelPendingBanner(db.sql, store, stall)).toMatchObject({ status: "approved", path: b, rejectReason: null });
    expect((await cancelPendingBanner(db.sql, null, stall)).status).toBe("approved");
  });

  it("gỡ banner: banner_path = null, tăng version, trả path để xóa file; bản đang chờ vẫn giữ", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, a);
    const b = await submit();
    const v0 = (await row()).version;
    const r = await removeBanner(db.sql, store, stall);
    expect(r.removed).toBe(a);
    expect(r.banner).toMatchObject({ status: "pending", path: null });
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, version: v0 + 1 });
    expect((await removeBanner(db.sql, store, stall)).removed).toBeNull();
    expect((await row()).version).toBe(v0 + 1);
  });
});

describe("listPendingBanners", () => {
  it("chỉ sạp có bản chờ, theo ô; có link xem trước; banner đang hiện là bản _s", async () => {
    const a = await submit(stall);
    await approveBanner(db.sql, store, stall, a);
    const b = await submit(stall);
    const c = await submit(stall2);
    const list = await listPendingBanners(db.sql, store, "https://img/");
    expect(list.map((x) => x.code)).toEqual(["A01", "B01"]);
    expect(list[0]).toMatchObject({
      stallId: stall, stallName: "SẠP MỘT", sellerName: "Chị Bán", sellerEmail: "ban@x.vn", path: b,
      currentUrl: "https://img/" + thumbPath(a),
    });
    expect(list[0].url).toContain(b);
    expect(list[0].thumbUrl).toContain(thumbPath(b));
    expect(list[1]).toMatchObject({ stallId: stall2, path: c, currentUrl: null });
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run server/seller/banner.test.ts`
Expected: FAIL vì không tìm thấy `./banner.ts`.

- [ ] **Step 3: Tạo `server/seller/banner.ts`**

```ts
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { AdminBanner } from "../../shared/admin.ts";
import {
  BANNER_PREVIEW_TTL_S, IMAGE_MAX_BYTES, thumbPath,
  type BannerStatus, type SellerBanner, type UploadTicket,
} from "../../shared/seller.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket, type ImageStore } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import type { Tx } from "./products.ts";
import { isOwnBannerPath, newBannerPath, withThumbs } from "./paths.ts";

export interface BannerRow {
  banner_path: string | null;
  banner_pending_path: string | null;
  banner_status: BannerStatus;
  banner_reject_reason: string | null;
}

const STALE = "Người bán vừa đổi banner. Tải lại danh sách rồi thử lại.";
const GONE = "File banner chờ duyệt không còn. Người bán cần upload lại.";

/** Trạng thái theo bản gửi gần nhất: đang chờ > bị từ chối (chưa bấm "Đã hiểu") > đã duyệt > chưa có. */
export function bannerStatusOf(approved: string | null, pending: string | null, rejectReason: string | null): BannerStatus {
  if (pending) return "pending";
  if (rejectReason) return "rejected";
  return approved ? "approved" : "none";
}

async function lockBanner(tx: Tx, stallId: number): Promise<BannerRow> {
  const [s] = await tx<BannerRow[]>`
    select banner_path, banner_pending_path, banner_status, banner_reject_reason
    from stalls where id = ${stallId} and deleted_at is null for update`;
  if (!s) throw new NotFoundError("Không có sạp");
  return s;
}

/** Xóa file (kèm bản _s) sau khi DB đã ghi xong. Lỗi chỉ ghi log: job dọn ảnh mồ côi sẽ xóa sau. */
export async function dropBannerFiles(store: ImageStore | null, bucket: Bucket, paths: (string | null)[]): Promise<void> {
  const list = paths.filter((p): p is string => !!p);
  if (!store || list.length === 0) return;
  try { await store.remove(bucket, withThumbs(list)); }
  catch (e) { console.warn(`[banner] Không xóa được file trong ${bucket}:`, (e as Error).message); }
}

/** Banner cho trang người bán. Bản chờ duyệt nằm ở bucket riêng tư → xem qua signed URL hạn 10 phút. */
export async function bannerView(r: BannerRow, store: ImageStore | null): Promise<SellerBanner> {
  let pendingUrl: string | null = null, pendingThumbUrl: string | null = null;
  const p = r.banner_pending_path;
  if (p && store) {
    try {
      const urls = await store.createSignedUrls(PENDING_BUCKET, withThumbs([p]), BANNER_PREVIEW_TTL_S);
      pendingUrl = urls.get(p) ?? null;
      pendingThumbUrl = urls.get(thumbPath(p)) ?? null;
    } catch (e) {
      console.warn("[banner] Không tạo được link xem trước:", (e as Error).message);
    }
  }
  return { status: r.banner_status, path: r.banner_path, pendingUrl, pendingThumbUrl, rejectReason: r.banner_reject_reason };
}

export async function getSellerBanner(sql: Sql, store: ImageStore | null, stallId: number): Promise<SellerBanner> {
  const [s] = await sql<BannerRow[]>`
    select banner_path, banner_pending_path, banner_status, banner_reject_reason
    from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  return bannerView(s, store);
}

// ---------- Người bán ----------

/** Vé upload banner: đường dẫn mới và hai signed URL trong bucket pending (riêng tư). */
export async function createBannerUpload(store: ImageStore, stallId: number): Promise<UploadTicket> {
  const path = newBannerPath(stallId);
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PENDING_BUCKET, path),
    store.createSignedUpload(PENDING_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/**
 * Trình duyệt đã PUT xong hai file vào pending: kiểm tra rồi đặt làm bản chờ duyệt (thay bản chờ cũ nếu có).
 * Không tăng version: catalog công khai không đổi. Gọi lại cùng path thì không đổi gì.
 */
export async function confirmBanner(sql: Sql, store: ImageStore, stallId: number, path: string): Promise<SellerBanner> {
  if (!isOwnBannerPath(path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp của bạn");
  const files = withThumbs([path]);
  const sizes = await Promise.all(files.map((f) => store.size(PENDING_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Banner chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PENDING_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  const old = await sql.begin(async (tx) => {
    const s = await lockBanner(tx, stallId);
    if (s.banner_pending_path === path) return null;
    await tx`update stalls set banner_pending_path = ${path}, banner_status = 'pending', banner_reject_reason = null
      where id = ${stallId}`;
    return s.banner_pending_path;
  });
  await dropBannerFiles(store, PENDING_BUCKET, [old]);
  return getSellerBanner(sql, store, stallId);
}

/** Hủy bản chờ duyệt, hoặc ẩn thông báo bị từ chối ("Đã hiểu"). Không có gì để hủy thì chỉ trả trạng thái. */
export async function cancelPendingBanner(sql: Sql, store: ImageStore | null, stallId: number): Promise<SellerBanner> {
  const old = await sql.begin(async (tx) => {
    const s = await lockBanner(tx, stallId);
    await tx`update stalls set banner_pending_path = null, banner_reject_reason = null,
      banner_status = ${bannerStatusOf(s.banner_path, null, null)} where id = ${stallId}`;
    return s.banner_pending_path;
  });
  await dropBannerFiles(store, PENDING_BUCKET, [old]);
  return getSellerBanner(sql, store, stallId);
}

/**
 * Gỡ banner đang hiện trong chợ. Tăng version (catalog đổi). Trả `removed` để route xóa file
 * SAU khi đã nạp lại catalog (không để người trong chợ tải một file vừa bị xóa).
 */
export async function removeBanner(
  sql: Sql, store: ImageStore | null, stallId: number,
): Promise<{ banner: SellerBanner; removed: string | null }> {
  const removed = await sql.begin(async (tx) => {
    const s = await lockBanner(tx, stallId);
    if (!s.banner_path) return null;
    await tx`update stalls set banner_path = null, version = version + 1,
      banner_status = ${bannerStatusOf(null, s.banner_pending_path, s.banner_reject_reason)} where id = ${stallId}`;
    return s.banner_path;
  });
  return { banner: await getSellerBanner(sql, store, stallId), removed };
}

// ---------- Admin ----------

/** Chép một file pending → public-images cùng đường dẫn. File đích đã có (admin khác vừa chép) thì thôi. */
async function copyToPublic(store: ImageStore, path: string): Promise<void> {
  if ((await store.size(PUBLIC_BUCKET, path)) !== null) return;
  if ((await store.size(PENDING_BUCKET, path)) === null) throw new ConflictError(GONE);
  try {
    await store.copy(PENDING_BUCKET, path, PUBLIC_BUCKET, path);
  } catch (e) {
    // Supabase từ chối chép đè: nếu file đích vừa có thì coi như xong.
    if ((await store.size(PUBLIC_BUCKET, path)) === null) throw e;
  }
}

/**
 * Duyệt đúng bản admin đang xem (`path`). Bản đang chờ đã khác → 409.
 * Trả `replaced` (banner cũ) để route xóa file sau khi đã nạp lại catalog.
 */
export async function approveBanner(sql: Sql, store: ImageStore, stallId: number, path: string): Promise<{ replaced: string | null }> {
  if (!isOwnBannerPath(path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp này");
  const [cur] = await sql<{ banner_pending_path: string | null }[]>`
    select banner_pending_path from stalls where id = ${stallId} and deleted_at is null`;
  if (!cur) throw new NotFoundError("Không có sạp");
  if (cur.banner_pending_path !== path) throw new ConflictError(STALE);
  let replaced: string | null = null;
  try {
    // Chép trước khi khóa dòng sạp: gọi Storage mất vài trăm ms, không giữ khóa DB lâu như vậy.
    for (const f of withThumbs([path])) await copyToPublic(store, f);
    replaced = await sql.begin(async (tx) => {
      const s = await lockBanner(tx, stallId);
      if (s.banner_pending_path !== path) throw new ConflictError(STALE);
      await tx`update stalls set banner_path = ${path}, banner_pending_path = null, banner_status = 'approved',
        banner_reject_reason = null, version = version + 1 where id = ${stallId}`;
      return s.banner_path;
    });
  } catch (e) {
    // Bỏ bản đã chép sang public chỉ khi chắc chắn không ai dùng nó và cũng không còn ai duyệt nó được nữa.
    const [now] = await sql<{ banner_path: string | null; banner_pending_path: string | null }[]>`
      select banner_path, banner_pending_path from stalls where id = ${stallId}`;
    if (now && now.banner_path !== path && now.banner_pending_path !== path) {
      await dropBannerFiles(store, PUBLIC_BUCKET, [path]);
    }
    throw e;
  }
  await dropBannerFiles(store, PENDING_BUCKET, [path]);
  return { replaced: replaced !== path ? replaced : null };
}

/** Từ chối đúng bản admin đang xem. Banner đã duyệt (nếu có) vẫn hiện. Không tăng version. */
export async function rejectBanner(sql: Sql, store: ImageStore, stallId: number, path: string, reason: string): Promise<void> {
  if (!isOwnBannerPath(path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp này");
  await sql.begin(async (tx) => {
    const s = await lockBanner(tx, stallId);
    if (s.banner_pending_path !== path) throw new ConflictError(STALE);
    await tx`update stalls set banner_pending_path = null, banner_status = 'rejected', banner_reject_reason = ${reason}
      where id = ${stallId}`;
  });
  await dropBannerFiles(store, PENDING_BUCKET, [path]);
}

/** Danh sách chờ duyệt theo ô, kèm signed URL xem trước (một request cho mọi file). */
export async function listPendingBanners(sql: Sql, store: ImageStore, imageBase: string): Promise<AdminBanner[]> {
  const rows = await sql<{
    id: number; slot: number; name: string; banner_path: string | null; banner_pending_path: string;
    seller_email: string | null; seller_name: string | null;
  }[]>`
    select s.id, s.slot, s.name, s.banner_path, s.banner_pending_path,
      coalesce(u.email, s.seller_email) as seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null and s.banner_pending_path is not null
    order by s.slot`;
  const urls = await store.createSignedUrls(
    PENDING_BUCKET, withThumbs(rows.map((r) => r.banner_pending_path)), BANNER_PREVIEW_TTL_S,
  );
  return rows.map((r) => ({
    stallId: r.id,
    code: slotPosition(r.slot).code,
    stallName: r.name,
    sellerName: r.seller_name,
    sellerEmail: r.seller_email,
    path: r.banner_pending_path,
    url: urls.get(r.banner_pending_path) ?? null,
    thumbUrl: urls.get(thumbPath(r.banner_pending_path)) ?? null,
    currentUrl: r.banner_path ? imageBase + thumbPath(r.banner_path) : null,
  }));
}
```

- [ ] **Step 4: `getSellerView` trả thêm `banner`.** Trong `server/seller/stall.ts`:
  - Thêm import:

```ts
import type { ImageStore } from "../imageStore.ts";
import { bannerView } from "./banner.ts";
```

  - Trong `interface StallRow`, đổi dòng cuối thành:

```ts
  menu_paths: string[]; banner_status: BannerStatus; banner_reject_reason: string | null;
  banner_path: string | null; banner_pending_path: string | null;
```

  - Đổi chữ ký và câu `select`:

```ts
/** GET /api/seller/stall: sạp, sản phẩm (theo thứ tự), ảnh menu, banner (bản chờ duyệt có link xem trước nếu có Storage). */
export async function getSellerView(sql: Sql, stallId: number, uploads: boolean, images: ImageStore | null = null): Promise<SellerView> {
  const [s] = await sql<StallRow[]>`
    select id, slot, name, awning_color, version, menu_paths, banner_status, banner_reject_reason,
      banner_path, banner_pending_path
    from stalls where id = ${stallId} and deleted_at is null`;
```

  - Trong object trả về, thêm ngay sau dòng `products: rows.map(toSellerProduct),`:

```ts
    banner: await bannerView(s, images),
```

- [ ] **Step 5: Chạy lại**

Run: `npx vitest run server/seller/banner.test.ts server/seller/products.test.ts && npm run typecheck`
Expected: PASS; typecheck sạch.

- [ ] **Step 6: Commit**

```bash
git add server/seller/banner.ts server/seller/banner.test.ts server/seller/stall.ts
git commit -m "Banner: gửi (bucket pending), hủy, gỡ, duyệt (chép sang public-images, 409 nếu bản chờ đã đổi), từ chối, danh sách chờ duyệt"
```

---

### Task 5: Route người bán và admin

**Files:** Tạo `server/api/banners.ts`, `server/api/banners.test.ts`. Sửa `server/api/seller.ts`, `server/api/seller.test.ts`, `server/api/admin.ts`, `server/index.ts`

- [ ] **Step 1: Viết test trước** – `server/api/banners.test.ts`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { adminApiRoutes } from "./admin.ts";
import { sellerApiRoutes } from "./seller.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET } from "../imageStore.ts";
import { RateLimiter } from "../rateLimit.ts";
import { thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, USER, seedSellers } from "../test/seller.ts";

const ADMIN = "00000000-0000-0000-0000-0000000000a6";
const IMG = "https://img.test/";
type Who = "seller" | "admin" | "user";
let db: TestDb, catalog: CatalogStore, store: MemoryImageStore, stall = 0;
let base = "", noStore = "";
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
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, IMG));
  store = new MemoryImageStore();
  const limits = { uploads: new RateLimiter(1000), writes: new RateLimiter(1000) };
  const stats = async () => ({ online: 0, visibleAvg: 0 });
  const app = express();
  sellerApiRoutes(app, { auth, sql: db.sql, catalog, images: store, limits });
  adminApiRoutes(app, { auth, sql: db.sql, catalog, images: store, imageBase: IMG, stats });
  apiFallbacks(app);
  base = await listen(app);
  // App thứ hai: admin nhưng server chưa có khóa Storage.
  const app2 = express();
  adminApiRoutes(app2, { auth, sql: db.sql, catalog, stats });
  apiFallbacks(app2);
  noStore = await listen(app2);
  const json = { "Content-Type": "application/json" };
  H.seller = { ...json, Authorization: "Bearer " + await signer.token(SELLER, "ban@x.vn") };
  H.admin = { ...json, Authorization: "Bearer " + await signer.token(ADMIN, "boss@x.vn") };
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
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
/** Xin vé banner, giả lập trình duyệt PUT hai file vào pending, rồi confirm. */
async function submit() {
  const t = await json("seller", "POST", "/api/uploads", { kind: "banner" });
  store.put(PENDING_BUCKET, t.path);
  store.put(PENDING_BUCKET, thumbPath(t.path));
  const r = await json("seller", "POST", "/api/uploads/confirm", { kind: "banner", path: t.path });
  return { path: t.path as string, banner: r.banner };
}
const bannerUrl = () => catalog.current.catalog.stalls.find((s) => s.id === stall)!.bannerUrl;

describe("banner qua HTTP", () => {
  it("gửi → admin thấy → duyệt → catalog có bannerUrl → bản mới → duyệt thì xóa file cũ → gỡ", async () => {
    const a = await submit();
    expect(a.banner).toMatchObject({ status: "pending", path: null });
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.banner.status).toBe("pending");
    expect(v.banner.pendingThumbUrl).toContain(thumbPath(a.path));
    expect(v.stall.bannerStatus).toBe("pending");
    expect(bannerUrl()).toBeNull();

    const list = (await json("admin", "GET", "/api/admin/banners")).banners;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ stallId: stall, code: "A01", path: a.path });

    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: a.path })).status).toBe(204);
    expect(bannerUrl()).toBe(IMG + a.path);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.path))).toBe(true);
    expect((await json("admin", "GET", "/api/admin/banners")).banners).toEqual([]);

    const b = await submit();
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: a.path })).status).toBe(409);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: b.path })).status).toBe(204);
    expect(bannerUrl()).toBe(IMG + b.path);
    expect(store.has(PUBLIC_BUCKET, a.path)).toBe(false);
    expect(store.has(PUBLIC_BUCKET, thumbPath(a.path))).toBe(false);

    expect((await json("seller", "DELETE", "/api/seller/banner")).banner).toMatchObject({ status: "none", path: null });
    expect(bannerUrl()).toBeNull();
    expect(store.has(PUBLIC_BUCKET, b.path)).toBe(false);
  });

  it("từ chối cần lý do 1–200 ký tự; người bán thấy lý do rồi bấm Đã hiểu", async () => {
    const a = await submit();
    const url = `/api/admin/banners/${stall}/reject`;
    expect((await call("admin", "POST", url, { path: a.path })).status).toBe(400);
    expect((await call("admin", "POST", url, { path: a.path, reason: "x".repeat(201) })).status).toBe(400);
    expect((await call("admin", "POST", url, { path: a.path, reason: "Ảnh có số điện thoại" })).status).toBe(204);
    const v = await json("seller", "GET", "/api/seller/stall");
    expect(v.banner).toMatchObject({ status: "rejected", rejectReason: "Ảnh có số điện thoại", pendingUrl: null });
    expect(store.has(PENDING_BUCKET, a.path)).toBe(false);
    expect((await json("seller", "DELETE", "/api/seller/banner/pending")).banner).toMatchObject({ status: "none", rejectReason: null });
  });

  it("quyền và lỗi: người dùng thường 403, người bán vào admin 403, id/path sai 400, không có Storage 503", async () => {
    expect((await call("user", "DELETE", "/api/seller/banner")).status).toBe(403);
    expect((await call("user", "GET", "/api/admin/banners")).status).toBe(403);
    expect((await call("seller", "GET", "/api/admin/banners")).status).toBe(403);
    expect((await call("admin", "POST", "/api/admin/banners/abc/approve", { path: "x" })).status).toBe(400);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, {})).status).toBe(400);
    expect((await call("admin", "POST", `/api/admin/banners/${stall}/approve`, { path: "stalls/1/menu/x.webp" })).status).toBe(400);
    expect((await call("admin", "GET", "/api/admin/banners", undefined, noStore)).status).toBe(503);
    expect((await call("seller", "POST", "/api/uploads", { kind: "poster" })).status).toBe(400);
  });
});
```

- [ ] **Step 2: Sửa test cũ.** Trong `server/api/seller.test.ts`, bước 6 cho phép `kind: "banner"`:
  - Đổi tên test `"confirm ảnh của sạp khác → 400; chưa PUT → 400; kind banner → 400"` thành `"confirm ảnh của sạp khác → 400; chưa PUT → 400; kind lạ → 400"`.
  - Đổi dòng `expect((await call("seller", "POST", "/api/uploads", { kind: "banner" })).status).toBe(400);` thành `expect((await call("seller", "POST", "/api/uploads", { kind: "poster" })).status).toBe(400);`.

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/api/banners.test.ts`
Expected: FAIL (`/api/uploads` với `kind: "banner"` trả 400; `/api/admin/banners` trả 404).

- [ ] **Step 4: Tạo `server/api/banners.ts`**

```ts
import type { NextFunction, Request, Response, Router } from "express";
import type { AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { parseId } from "../validate.ts";
import { handle } from "./handle.ts";
import {
  approveBanner, cancelPendingBanner, dropBannerFiles, listPendingBanners, rejectBanner, removeBanner,
} from "../seller/banner.ts";
import { parseBannerPath, parseBannerReject } from "../seller/validate.ts";

export interface BannerDeps {
  sql: Sql;
  catalog: CatalogStore;
  /** null = chưa có SUPABASE_SERVICE_ROLE_KEY */
  images: ImageStore | null;
}

const stallOf = (req: Request) => (req as AuthedRequest).user.stallId!;

/**
 * Gắn vào router /api/seller (đã có auth, requireStall, giới hạn ghi, express.json).
 * Gửi banner đi qua /api/uploads (seller.ts).
 */
export function sellerBannerRoutes(r: Router, d: BannerDeps): void {
  // Hủy bản chờ duyệt, hoặc ẩn thông báo bị từ chối. Catalog công khai không đổi.
  r.delete("/banner/pending", handle(async (req, res) => {
    res.json({ banner: await cancelPendingBanner(d.sql, d.images, stallOf(req)) });
  }));

  // Gỡ banner đang hiện: nạp lại catalog trước, xóa file sau.
  r.delete("/banner", handle(async (req, res) => {
    const { banner, removed } = await removeBanner(d.sql, d.images, stallOf(req));
    if (removed) {
      await d.catalog.reload();
      await dropBannerFiles(d.images, PUBLIC_BUCKET, [removed]);
    }
    res.json({ banner });
  }));
}

/** Gắn vào router /api/admin (đã có auth + requireRole("admin") + express.json). */
export function adminBannerRoutes(r: Router, d: BannerDeps & { imageBase: string }): void {
  const needImages = (_req: Request, res: Response, next: NextFunction) => {
    if (!d.images) { res.status(503).json({ error: "Server chưa bật Storage (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
    next();
  };

  r.get("/banners", needImages, handle(async (_req, res) => {
    res.json({ banners: await listPendingBanners(d.sql, d.images!, d.imageBase) });
  }));

  r.post("/banners/:stallId/approve", needImages, handle(async (req, res) => {
    const id = parseId(String(req.params.stallId));
    const { replaced } = await approveBanner(d.sql, d.images!, id, parseBannerPath(req.body));
    await d.catalog.reload(); // version tăng → room báo mọi người tải lại catalog
    await dropBannerFiles(d.images, PUBLIC_BUCKET, [replaced]);
    res.status(204).end();
  }));

  r.post("/banners/:stallId/reject", needImages, handle(async (req, res) => {
    const id = parseId(String(req.params.stallId));
    const { path, reason } = parseBannerReject(req.body);
    await rejectBanner(d.sql, d.images!, id, path, reason);
    res.status(204).end();
  }));
}
```

- [ ] **Step 5: `server/api/seller.ts`.**
  - Đổi khối import từ `../seller/validate.ts` thành:

```ts
import {
  parseIdList, parseMenuEdit, parseProductInput, parseUploadConfirmRequest, parseUploadRequest,
} from "../seller/validate.ts";
```

  - Thêm import:

```ts
import { confirmBanner, createBannerUpload } from "../seller/banner.ts";
import { sellerBannerRoutes } from "./banners.ts";
```

  - Trong route `r.get("/stall", …)`, đổi dòng `res.json(…)` thành:

```ts
    res.json(await getSellerView(d.sql, stallOf(req), d.images !== null, d.images));
```

  - Ngay trước dòng `app.use("/api/seller", r);`, thêm:

```ts
  sellerBannerRoutes(r, { sql: d.sql, catalog: d.catalog, images: d.images });
```

  - Thay hai route của `/api/uploads` (`u.post("/", …)` và `u.post("/confirm", …)`) bằng:

```ts
  u.post("/", uploads, handle(async (req, res) => {
    const t = parseUploadRequest(req.body);
    res.status(201).json(t.kind === "banner"
      ? await createBannerUpload(d.images!, stallOf(req))
      : await createUpload(d.sql, d.images!, stallOf(req), t));
  }));

  u.post("/confirm", writes, handle(async (req, res) => {
    const c = parseUploadConfirmRequest(req.body);
    if (c.kind === "banner") {
      // Bản chờ duyệt không vào catalog công khai → không nạp lại catalog.
      res.json({ banner: await confirmBanner(d.sql, d.images!, stallOf(req), c.path) });
      return;
    }
    const out = await confirmUpload(d.sql, d.images!, stallOf(req), c);
    await changed();
    res.json(out);
  }));
```

- [ ] **Step 6: `server/api/admin.ts`.**
  - Thêm import:

```ts
import type { ImageStore } from "../imageStore.ts";
import { adminBannerRoutes } from "./banners.ts";
```

  - Trong `interface AdminDeps`, thêm ngay sau dòng `catalog: CatalogStore;`:

```ts
  /** Storage để duyệt banner. Không có (null/undefined) → /api/admin/banners* trả 503. */
  images?: ImageStore | null;
  /** URL gốc của bucket public-images (để admin xem banner đang hiện). */
  imageBase?: string;
```

  - Ngay trước dòng `app.use("/api/admin", r);`, thêm:

```ts
  adminBannerRoutes(r, { sql: d.sql, catalog: d.catalog, images: d.images ?? null, imageBase: d.imageBase ?? "" });
```

- [ ] **Step 7: `server/index.ts`.** Trong lời gọi `adminApiRoutes(app, { … })`, đổi dòng `auth, sql, catalog,` thành:

```ts
        auth, sql, catalog, images, imageBase: IMG_BASE,
```

- [ ] **Step 8: Chạy lại**

Run: `npx vitest run server/api && npm run typecheck`
Expected: PASS (cả `admin.test.ts` cũ: `images` và `imageBase` là trường tùy chọn); typecheck sạch.

- [ ] **Step 9: Commit**

```bash
git add server/api/banners.ts server/api/banners.test.ts server/api/seller.ts server/api/seller.test.ts server/api/admin.ts server/index.ts
git commit -m "API banner: /api/uploads kind banner, DELETE /api/seller/banner(/pending), /api/admin/banners (danh sách, duyệt, từ chối)"
```

---

### Task 6: `bannerUrl` khi chạy local và dọn bucket `pending`

**Files:** Sửa `server/catalog.ts`, `server/catalog.test.ts`, `server/seller/cleanup.ts`, `server/seller/cleanup.test.ts`

- [ ] **Step 1: Viết test trước – catalog.** Trong `server/catalog.test.ts`, thêm vào cuối `describe("loadCatalog", …)`:

```ts
  it("imageBase rỗng (chạy local không có Supabase): bannerUrl là đường dẫn nguyên văn, như ảnh menu/sản phẩm", async () => {
    const [a, b] = (await loadCatalog(db.sql, "")).stalls;
    expect(a.bannerUrl).toBe("stalls/1/banner/b.webp");
    expect(b.bannerUrl).toBeNull();
  });
```

- [ ] **Step 2: Viết test trước – dọn pending.** Trong `server/seller/cleanup.test.ts`:
  - Đổi dòng `import { PUBLIC_BUCKET } from "../imageStore.ts";` thành `import { PENDING_BUCKET, PUBLIC_BUCKET } from "../imageStore.ts";`
  - Thêm vào cuối `describe("cleanupOrphans", …)`:

```ts
  it("bucket pending: xóa bản chờ cũ không còn ai tham chiếu; giữ bản đang chờ (cả _s) và file mới; sạp đã gỡ thì xóa", async () => {
    await db.sql`update stalls set banner_pending_path = 'stalls/1/banner/p.webp' where id = ${stall}`;
    await db.sql`update stalls set banner_pending_path = 'stalls/2/banner/g.webp', deleted_at = now() where id = ${stall2}`;
    for (const k of ["stalls/1/banner/p.webp", "stalls/1/banner/p_s.webp", "stalls/1/banner/old.webp", "stalls/1/banner/old_s.webp", "stalls/2/banner/g.webp"]) {
      store.put(PENDING_BUCKET, k, 10, OLD);
    }
    store.put(PENDING_BUCKET, "stalls/1/banner/new.webp", 10, new Date()); // vừa upload, chưa confirm
    const r = await cleanupOrphans(db.sql, store);
    expect(r.pending.removed.sort()).toEqual(["stalls/1/banner/old.webp", "stalls/1/banner/old_s.webp", "stalls/2/banner/g.webp"]);
    expect(r.pending.scanned).toBe(6);
    expect(r.removed).toEqual([]);
    expect(store.has(PENDING_BUCKET, "stalls/1/banner/p_s.webp")).toBe(true);
    expect(store.has(PENDING_BUCKET, "stalls/1/banner/new.webp")).toBe(true);
  });
```

- [ ] **Step 3: Chạy, phải thất bại**

Run: `npx vitest run server/catalog.test.ts server/seller/cleanup.test.ts`
Expected: FAIL (`bannerUrl` là `null`; `r.pending` là `undefined`).

- [ ] **Step 4: `server/catalog.ts`.** Đổi dòng:

```ts
const url = (base: string, path: string | null) => (path && base ? base + path : null);
```

thành:

```ts
/** Như ảnh menu/sản phẩm: base rỗng (chạy local không có Supabase) thì trả nguyên đường dẫn trong DB. */
const url = (base: string, path: string | null) => (path ? base + path : null);
```

- [ ] **Step 5: `server/seller/cleanup.ts`.** Thay toàn bộ file bằng:

```ts
import type { Sql } from "../db/index.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket, type ImageStore } from "../imageStore.ts";
import { withThumbs } from "./paths.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface BucketSweep {
  scanned: number;
  removed: string[];
  /** Có giá trị khi job tự bỏ qua để an toàn. */
  skipped?: string;
}

/** Kết quả cho public-images (giữ hình dạng cũ) + bucket pending (bước 6). */
export interface CleanupResult extends BucketSweep {
  pending: BucketSweep;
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

/** Banner đang chờ duyệt (kèm bản _s) của sạp chưa gỡ: file duy nhất được phép nằm lâu trong bucket pending. */
export async function referencedPending(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`
    select banner_pending_path as path from stalls where deleted_at is null and banner_pending_path is not null`;
  return new Set(withThumbs(rows.map((r) => r.path)));
}

/**
 * Xóa file trong bucket/stalls/ cũ hơn minAgeMs mà DB không tham chiếu.
 * Liệt kê Storage TRƯỚC rồi mới đọc DB: ảnh confirm trong lúc chạy vẫn được tính là đang dùng.
 * An toàn: định xóa > 20 file và > một nửa số file thì dừng (thường do DB và Storage khác project).
 */
async function sweep(
  store: ImageStore, bucket: Bucket, used: () => Promise<Set<string>>, now: number, minAgeMs: number,
): Promise<BucketSweep> {
  const files = await store.list(bucket, "stalls/");
  const keep = await used();
  const orphans = files
    .filter((f) => now - f.createdAt.getTime() > minAgeMs && !keep.has(f.path))
    .map((f) => f.path);
  if (orphans.length > 20 && orphans.length > files.length / 2) {
    return { scanned: files.length, removed: [], skipped: `${bucket}: định xóa ${orphans.length}/${files.length} file, quá nhiều nên bỏ qua để an toàn` };
  }
  if (orphans.length) await store.remove(bucket, orphans);
  return { scanned: files.length, removed: orphans };
}

export async function cleanupOrphans(sql: Sql, store: ImageStore, now = Date.now(), minAgeMs = DAY): Promise<CleanupResult> {
  const pub = await sweep(store, PUBLIC_BUCKET, () => referencedImages(sql), now, minAgeMs);
  const pending = await sweep(store, PENDING_BUCKET, () => referencedPending(sql), now, minAgeMs);
  return { ...pub, pending };
}

/** Chạy lần đầu sau delayMs (mặc định 5 phút sau khi khởi động), rồi cứ 24 giờ một lần. Lỗi chỉ ghi log. */
export function startOrphanCleanup(sql: Sql, store: ImageStore, delayMs = 5 * 60_000): () => void {
  const run = async () => {
    try {
      const r = await cleanupOrphans(sql, store);
      for (const [name, s] of [[PUBLIC_BUCKET, r], [PENDING_BUCKET, r.pending]] as const) {
        if (s.skipped) console.warn(`[cleanup] ${s.skipped}`);
        else if (s.removed.length) console.log(`[cleanup] ${name}: đã xóa ${s.removed.length}/${s.scanned} file mồ côi`);
      }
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

  Test cũ "định xóa quá nửa số file" vẫn đúng: `r.skipped` lúc này có thêm tiền tố `public-images: …` nhưng vẫn chứa "bỏ qua".

- [ ] **Step 6: Chạy lại**

Run: `npx vitest run server/catalog.test.ts server/seller/cleanup.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server/catalog.ts server/catalog.test.ts server/seller/cleanup.ts server/seller/cleanup.test.ts
git commit -m "Dọn file mồ côi cả bucket pending (bản chờ duyệt không còn ai dùng); bannerUrl khi imageBase rỗng như ảnh menu"
```

---

### Task 7: Client: cắt 2:1, nén và upload banner

**Files:** Sửa `client/src/ui/imageResize.ts`, `client/src/ui/imageResize.test.ts`, `client/src/ui/upload.ts`

- [ ] **Step 1: Viết test trước.** Trong `client/src/ui/imageResize.test.ts`:
  - Đổi dòng import thành `import { bannerPlan, centerCrop, fitSize } from "./imageResize.ts";`
  - Thêm vào cuối file:

```ts
describe("centerCrop / bannerPlan", () => {
  it("cắt giữa theo 2:1, số nguyên, rộng đúng gấp đôi cao", () => {
    expect(centerCrop(4000, 3000, 2)).toEqual({ sx: 0, sy: 500, sw: 4000, sh: 2000 });
    expect(centerCrop(1000, 300, 2)).toEqual({ sx: 200, sy: 0, sw: 600, sh: 300 });
    expect(centerCrop(801, 400, 2)).toEqual({ sx: 0, sy: 0, sw: 800, sh: 400 });
    expect(centerCrop(1080, 1920, 2)).toEqual({ sx: 0, sy: 690, sw: 1080, sh: 540 });
  });

  it("bannerPlan: bản lớn ≤ 1600×800 (không phóng to), bản nhỏ đúng 400×200; nhỏ hơn 400×200 thì báo lỗi", () => {
    expect(bannerPlan(4000, 3000)).toEqual({
      crop: { sx: 0, sy: 500, sw: 4000, sh: 2000 }, full: { w: 1600, h: 800 }, thumb: { w: 400, h: 200 },
    });
    expect(bannerPlan(1000, 300)).toMatchObject({ full: { w: 600, h: 300 }, thumb: { w: 400, h: 200 } });
    expect(bannerPlan(400, 200)).toMatchObject({ full: { w: 400, h: 200 }, thumb: { w: 400, h: 200 } });
    expect(() => bannerPlan(399, 1000)).toThrow(/quá nhỏ/);
    expect(() => bannerPlan(1000, 199)).toThrow(/quá nhỏ/);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/ui/imageResize.test.ts`
Expected: FAIL vì thiếu `centerCrop`, `bannerPlan`.

- [ ] **Step 3: Thay toàn bộ `client/src/ui/imageResize.ts` bằng:**

```ts
import { BANNER_RATIO, IMAGE_FULL_PX, IMAGE_MAX_BYTES, IMAGE_QUALITY, IMAGE_THUMB_PX } from "../../../shared/seller.ts";

export interface ResizedImage { full: Blob; thumb: Blob }
export interface Size { w: number; h: number }
/** Vùng cắt trong ảnh gốc (px). */
export interface Rect { sx: number; sy: number; sw: number; sh: number }

/** Kích thước mới để cạnh dài ≤ max, giữ tỉ lệ; ảnh nhỏ hơn thì giữ nguyên (không phóng to). */
export function fitSize(w: number, h: number, max: number): Size {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Vùng lớn nhất ở giữa ảnh có tỉ lệ rộng:cao = ratio (ratio nguyên → sw = ratio·sh đúng tuyệt đối). */
export function centerCrop(w: number, h: number, ratio: number): Rect {
  const sh = Math.min(h, Math.floor(w / ratio));
  const sw = sh * ratio;
  return { sx: Math.floor((w - sw) / 2), sy: Math.floor((h - sh) / 2), sw, sh };
}

/** Banner: cắt giữa 2:1; bản lớn cạnh ngang ≤ 1600 (1600×800 với ảnh đủ lớn), bản nhỏ 400×200. */
export function bannerPlan(w: number, h: number): { crop: Rect; full: Size; thumb: Size } {
  const crop = centerCrop(w, h, BANNER_RATIO);
  if (crop.sw < IMAGE_THUMB_PX) {
    throw new Error(`Ảnh quá nhỏ: banner cần ít nhất ${IMAGE_THUMB_PX}×${IMAGE_THUMB_PX / BANNER_RATIO} px sau khi cắt 2:1`);
  }
  return { crop, full: fitSize(crop.sw, crop.sh, IMAGE_FULL_PX), thumb: fitSize(crop.sw, crop.sh, IMAGE_THUMB_PX) };
}

async function toWebp(src: ImageBitmap, size: Size, crop: Rect = { sx: 0, sy: 0, sw: src.width, sh: src.height }): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size.w, size.h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", IMAGE_QUALITY));
  canvas.width = canvas.height = 0; // trả bộ nhớ canvas sớm (quan trọng trên điện thoại)
  if (!blob || blob.type !== "image/webp") {
    throw new Error("Trình duyệt này không xuất được ảnh WebP. Hãy dùng Chrome, Edge hoặc Firefox bản mới.");
  }
  if (blob.size > IMAGE_MAX_BYTES) throw new Error("Ảnh sau khi nén vẫn lớn hơn 2 MB");
  return blob;
}

/** Đọc ảnh, xoay theo EXIF. */
async function readBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Không đọc được ảnh (định dạng không hỗ trợ?)");
  }
}

/** Xuất WebP chất lượng 0.82: bản lớn cạnh dài 1600 px, bản nhỏ 400 px. */
export async function resizeImage(file: Blob): Promise<ResizedImage> {
  const bmp = await readBitmap(file);
  try {
    return {
      full: await toWebp(bmp, fitSize(bmp.width, bmp.height, IMAGE_FULL_PX)),
      thumb: await toWebp(bmp, fitSize(bmp.width, bmp.height, IMAGE_THUMB_PX)),
    };
  } finally {
    bmp.close();
  }
}

/** Banner: cắt giữa 2:1 rồi xuất WebP 1600×800 (hoặc nhỏ hơn nếu ảnh gốc nhỏ) và 400×200. */
export async function resizeBanner(file: Blob): Promise<ResizedImage> {
  const bmp = await readBitmap(file);
  try {
    const plan = bannerPlan(bmp.width, bmp.height);
    return { full: await toWebp(bmp, plan.full, plan.crop), thumb: await toWebp(bmp, plan.thumb, plan.crop) };
  } finally {
    bmp.close();
  }
}
```

- [ ] **Step 4: `client/src/ui/upload.ts`.**
  - Đổi hai dòng import đầu thành:

```ts
import type { SellerBanner, UploadTarget, UploadTicket } from "../../../shared/seller.ts";
import { api } from "../api.ts";
import { resizeBanner, resizeImage, type ResizedImage } from "./imageResize.ts";
```

  - Thay hàm `uploadImage` bằng:

```ts
/** PUT bản nhỏ rồi bản lớn theo vé; onProgress nhận 0…1 theo tổng số byte. */
async function putPair(t: UploadTicket, img: ResizedImage, onProgress: (f: number) => void): Promise<void> {
  const total = img.thumb.size + img.full.size;
  const report = (sent: number) => onProgress(Math.min(1, sent / total));
  await putFile(t.thumbUploadUrl, img.thumb, report);
  await putFile(t.uploadUrl, img.full, (n) => report(img.thumb.size + n));
}

/**
 * Nén ảnh → xin vé (POST /api/uploads) → PUT bản nhỏ rồi bản lớn → xác nhận (POST /api/uploads/confirm).
 * onProgress nhận 0…1. Trả về danh sách ảnh mới của sản phẩm/menu.
 */
export async function uploadImage(target: UploadTarget, file: File, onProgress: (f: number) => void): Promise<string[]> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify(target) });
  await putPair(t, img, onProgress);
  const r = await api<{ imagePaths: string[] }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ ...target, path: t.path }),
  });
  onProgress(1);
  return r.imagePaths;
}

/** Banner: cắt 2:1 + nén → vé (bucket pending) → PUT → xác nhận. Trả trạng thái banner mới (đang chờ duyệt). */
export async function uploadBanner(file: File, onProgress: (f: number) => void): Promise<SellerBanner> {
  onProgress(0);
  const img = await resizeBanner(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify({ kind: "banner" }) });
  await putPair(t, img, onProgress);
  const r = await api<{ banner: SellerBanner }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ kind: "banner", path: t.path }),
  });
  onProgress(1);
  return r.banner;
}
```

- [ ] **Step 5: Chạy lại**

Run: `npx vitest run client/src/ui/imageResize.test.ts && npm run typecheck`
Expected: PASS; typecheck sạch.

- [ ] **Step 6: Commit**

```bash
git add client/src/ui/imageResize.ts client/src/ui/imageResize.test.ts client/src/ui/upload.ts
git commit -m "Client: banner cắt giữa 2:1, nén WebP 1600×800 và 400×200, uploadBanner"
```

---

### Task 8: Trang người bán: tab Banner

**Files:** Tạo `client/src/seller/banner.ts`. Sửa `client/src/seller/app.ts`, `client/src/admin/admin.css`

- [ ] **Step 1: Tạo `client/src/seller/banner.ts`**

```ts
import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ApiError, api } from "../api.ts";
import { thumbPath, type BannerStatus, type SellerView } from "../../../shared/seller.ts";
import { uploadBanner } from "../ui/upload.ts";

const STATUS: Record<BannerStatus, string> = {
  none: "Chưa có banner",
  pending: "Đang chờ admin duyệt",
  approved: "Đang hiện trong chợ",
  rejected: "Bị từ chối",
};

/** Banner của sạp: đang hiện, bản chờ duyệt, lý do từ chối, gửi ảnh mới (cắt 2:1), hủy, gỡ. */
export function BannerTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  const b = p.data.banner;
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  // Ảnh vừa upload lỗi: giữ lại để bấm Thử lại.
  const [failed, setFailed] = useState<File | null>(null);

  const run = async (op: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await op();
      await p.reload();
    } catch (e) {
      setErr(errMsg(e));
      if (e instanceof ApiError && e.status === 409) await p.reload(); // trạng thái đã đổi → tải lại
    } finally {
      setBusy(false);
    }
  };

  const upload = (f: File) => run(async () => {
    setFailed(f);
    setPct(0);
    try {
      await uploadBanner(f, (x) => setPct(Math.round(x * 100)));
      setFailed(null);
    } finally {
      setPct(null);
    }
  });
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = "";
    if (f) void upload(f);
  };
  const cancel = () => {
    if (confirm("Hủy banner đang chờ duyệt?")) void run(() => api("/api/seller/banner/pending", { method: "DELETE" }));
  };
  const dismiss = () => { void run(() => api("/api/seller/banner/pending", { method: "DELETE" })); };
  const remove = () => {
    if (confirm("Gỡ banner khỏi sạp? Người trong chợ sẽ không thấy banner này nữa.")) {
      void run(() => api("/api/seller/banner", { method: "DELETE" }));
    }
  };

  const label = b.status === "pending" ? "Thay ảnh đang chờ duyệt" : b.path ? "Gửi banner mới" : "+ Chọn ảnh banner";
  return html`
    <div class="card wide">
      <h3>Banner quảng cáo</h3>
      <p class="muted"><small>
        Banner là tấm bảng dựng phía sau mái sạp; người trong chợ thấy từ xa (≤ 40 m).
        Ảnh được cắt giữa theo tỉ lệ 2:1 (ví dụ 1600×800). Admin duyệt rồi banner mới hiện.
      </small></p>
      <p>Trạng thái: <b>${STATUS[b.status]}</b></p>
      ${b.status === "rejected" && b.rejectReason && html`
        <p class="err">Lý do: ${b.rejectReason} <button disabled=${busy} onClick=${dismiss}>Đã hiểu</button></p>`}
      <div class="banner-figs">
        ${b.path && html`<figure class="banner-fig big">
          <img src=${p.imageBase + thumbPath(b.path)} alt="Banner đang hiện" />
          <figcaption>Đang hiện trong chợ
            <button class="danger" disabled=${busy} onClick=${remove}>Gỡ banner</button></figcaption>
        </figure>`}
        ${b.status === "pending" && html`<figure class="banner-fig big">
          ${b.pendingThumbUrl
            ? html`<img src=${b.pendingThumbUrl} alt="Banner chờ duyệt" />`
            : html`<div class="banner-empty">Không xem trước được</div>`}
          <figcaption>Chờ duyệt
            <button disabled=${busy} onClick=${cancel}>Hủy yêu cầu</button></figcaption>
        </figure>`}
      </div>
      ${pct !== null && html`<p><progress max="100" value=${pct}></progress> <small>${pct}%</small></p>`}
      ${!p.data.uploads
        ? html`<p class="muted"><small>Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY).</small></p>`
        : html`<label class="pick">${label}
            <input type="file" accept="image/*" hidden disabled=${busy} onChange=${pick} /></label>`}
      ${err && html`<p class="err">${err}
        ${failed && !busy && html` <button onClick=${() => { void upload(failed); }}>Thử lại</button>`}</p>`}
      ${b.path && html`<p class="muted"><small>Gửi banner mới thì banner hiện tại vẫn hiện cho tới khi admin duyệt bản mới.</small></p>`}
    </div>`;
}
```

- [ ] **Step 2: `client/src/seller/app.ts`.**
  - Thêm import `import { BannerTab } from "./banner.ts";` ngay sau dòng `import { MenuTab } from "./menu.ts";`.
  - Đổi `type Tab` và `TABS` thành:

```ts
type Tab = "stall" | "products" | "menu" | "banner";
const TABS: [Tab, string][] = [["stall", "Sạp của tôi"], ["products", "Sản phẩm"], ["menu", "Menu"], ["banner", "Banner"]];
```

  - Trong `switch (t)` của hàm `view`, thêm ngay sau `case "menu": …`:

```ts
      case "banner": return html`<${BannerTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
```

- [ ] **Step 3: CSS dùng chung (trang `/seller/` cũng nạp `admin.css`).** Thêm vào cuối `client/src/admin/admin.css`:

```css
/* Banner (bước 6): dùng ở /seller/ (tab Banner) và /admin/ (tab Duyệt banner) */
.banner-figs { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; margin: 8px 0; }
.banner-fig { margin: 0; }
.banner-fig.big { flex: 1 1 320px; max-width: 520px; }
.banner-fig.small { flex: 0 0 200px; }
.banner-fig img, .banner-empty { display: block; width: 100%; aspect-ratio: 2 / 1; object-fit: cover; border-radius: 6px; border: 1px solid var(--line); background: #f1f1ee; }
.banner-empty { display: grid; place-items: center; color: var(--muted); font-size: 13px; }
.banner-fig figcaption { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 4px; font-size: 13px; color: var(--muted); }
.banner-card form.row input { flex: 1; min-width: 0; }
```

- [ ] **Step 4: Typecheck và build**

Run: `npm run typecheck && npm run build`
Expected: sạch.

- [ ] **Step 5: Không có innerHTML**

Run: `grep -n "innerHTML\|dangerouslySetInnerHTML" client/src/seller/banner.ts`
Expected: không in gì. Lý do từ chối do admin nhập được hiện qua htm (chữ thường), không phải HTML.

- [ ] **Step 6: Commit**

```bash
git add client/src/seller/banner.ts client/src/seller/app.ts client/src/admin/admin.css
git commit -m "Trang người bán: tab Banner (đang hiện, chờ duyệt, lý do từ chối, gửi ảnh 2:1, hủy, gỡ)"
```

---

### Task 9: Trang admin: tab Duyệt banner

**Files:** Tạo `client/src/admin/banners.ts`. Sửa `client/src/admin/app.ts`

- [ ] **Step 1: Tạo `client/src/admin/banners.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AdminBanner } from "../../../shared/admin.ts";
import { BANNER_REASON_MAX } from "../../../shared/seller.ts";

/** Banner chờ duyệt: xem bản lớn, bản nhỏ (đúng ảnh trong chợ), banner đang hiện; duyệt hoặc từ chối kèm lý do. */
export function BannersTab() {
  const [list, setList] = useState<AdminBanner[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [reject, setReject] = useState<{ stallId: number; reason: string } | null>(null);

  const load = async () => {
    try {
      setList((await api<{ banners: AdminBanner[] }>("/api/admin/banners")).banners);
      setErr("");
    } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, []);

  const decide = async (b: AdminBanner, op: "approve" | "reject", reason?: string) => {
    setBusy(b.stallId);
    setErr("");
    setMsg("");
    try {
      await api(`/api/admin/banners/${b.stallId}/${op}`, {
        method: "POST", body: JSON.stringify(reason === undefined ? { path: b.path } : { path: b.path, reason }),
      });
      setMsg(`${op === "approve" ? "Đã duyệt" : "Đã từ chối"} banner của sạp ${b.code}.`);
      setReject(null);
    } catch (e) {
      setErr(`${b.code}: ${errMsg(e)}`); // 409: người bán vừa đổi banner → danh sách tải lại ngay dưới đây
    } finally {
      setBusy(null);
      await load();
    }
  };

  if (!list) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;
  return html`
    <div class="bar">
      <b>${list.length} banner chờ duyệt</b>
      <span class="grow"></span>
      <button onClick=${() => { setMsg(""); void load(); }}>Tải lại</button>
    </div>
    <p class="muted"><small>Link xem trước hết hạn sau 10 phút; ảnh không hiện thì bấm Tải lại.</small></p>
    ${msg && html`<p class="ok">${msg}</p>`}
    ${err && html`<p class="err">${err}</p>`}
    ${list.length === 0 && html`<div class="card"><p class="muted">Không có banner nào chờ duyệt.</p></div>`}
    ${list.map((b) => html`<div class="card banner-card" key=${b.stallId}>
      <h3>${b.code} · ${b.stallName}</h3>
      <p class="muted">${b.sellerName ?? "Người bán chưa đăng nhập"}${b.sellerEmail ? " · " + b.sellerEmail : ""}</p>
      <div class="banner-figs">
        <figure class="banner-fig big">
          ${b.url
            ? html`<a href=${b.url} target="_blank" rel="noopener noreferrer"><img src=${b.url} alt="Banner chờ duyệt, bản lớn" /></a>`
            : html`<div class="banner-empty">Không có file</div>`}
          <figcaption>Bản lớn (bấm để mở)</figcaption>
        </figure>
        <figure class="banner-fig small">
          ${b.thumbUrl ? html`<img src=${b.thumbUrl} alt="Banner chờ duyệt, bản nhỏ" />` : html`<div class="banner-empty">Không có file</div>`}
          <figcaption>Bản 400 px (hiện trong chợ)</figcaption>
        </figure>
        ${b.currentUrl && html`<figure class="banner-fig small">
          <img src=${b.currentUrl} alt="Banner đang hiện" />
          <figcaption>Đang hiện (sẽ bị thay)</figcaption>
        </figure>`}
      </div>
      ${reject?.stallId === b.stallId
        ? html`<form class="row" onSubmit=${(e: Event) => { e.preventDefault(); void decide(b, "reject", reject.reason); }}>
            <input required maxLength=${BANNER_REASON_MAX} placeholder="Lý do từ chối (người bán sẽ thấy)"
              value=${reject.reason} onInput=${(e: Event) => setReject({ stallId: b.stallId, reason: val(e) })} />
            <button class="danger" disabled=${busy !== null || !reject.reason.trim()}>Từ chối</button>
            <button type="button" onClick=${() => setReject(null)}>Hủy</button>
          </form>`
        : html`<div class="row">
            <button class="primary" disabled=${busy !== null} onClick=${() => { void decide(b, "approve"); }}>
              ${busy === b.stallId ? "Đang xử lý…" : "Duyệt"}</button>
            <button class="danger" disabled=${busy !== null} onClick=${() => setReject({ stallId: b.stallId, reason: "" })}>Từ chối…</button>
          </div>`}
    </div>`)}`;
}
```

- [ ] **Step 2: `client/src/admin/app.ts`** (dùng đúng khuôn `view(tab, meId)` của nhánh đơn hàng):
  - Thêm import `import { BannersTab } from "./banners.ts";` ngay sau dòng `import { SettingsTab } from "./settings.ts";`.
  - Đổi `type Tab` và `TABS` thành:

```ts
type Tab = "stalls" | "users" | "banners" | "settings";
const TABS: [Tab, string][] = [["stalls", "Sạp"], ["users", "Người dùng"], ["banners", "Duyệt banner"], ["settings", "Cài đặt"]];
```

  - Thay khối:

```ts
    <main>
      ${tab === "stalls" ? html`<${StallsTab} />` : tab === "users" ? html`<${UsersTab} meId=${me.id} />` : html`<${SettingsTab} />`}
    </main>`;
}
```

  bằng:

```ts
    <main>${view(tab, me.id)}</main>`;
}

function view(tab: Tab, meId: string) {
  switch (tab) {
    case "stalls": return html`<${StallsTab} />`;
    case "users": return html`<${UsersTab} meId=${meId} />`;
    case "banners": return html`<${BannersTab} />`;
    case "settings": return html`<${SettingsTab} />`;
  }
}
```

- [ ] **Step 3: Typecheck, build, grep**

Run: `npm run typecheck && npm run build && grep -n "innerHTML\|dangerouslySetInnerHTML" client/src/admin/banners.ts`
Expected: typecheck và build sạch; grep không in gì.

- [ ] **Step 4: Commit**

```bash
git add client/src/admin/banners.ts client/src/admin/app.ts
git commit -m "Trang admin: tab Duyệt banner (bản lớn, bản 400 px, banner đang hiện; duyệt, từ chối kèm lý do)"
```

---

### Task 10: Vị trí banner và chọn 8 banner gần nhất (`bannerLayout.ts`)

**Files:** Tạo `client/src/bannerLayout.ts`, `client/src/bannerLayout.test.ts`

Số đo lấy từ `scene.ts`: mái có tâm ở y = 3.3, dài `STALL_D + 0.8` = 4.0 m theo trục x, nghiêng 0.2 rad và cao dần về phía sau. Mép sau mái vì vậy cách tâm sạp 2·cos 0.2 ≈ 1.96 m theo x và ở y = 3.3 + 2·sin 0.2 ≈ 3.70. Tấm bảng 2.8 × 1.4 m đặt cách tâm sạp 2.0 m (sau mép mái 4 cm), mép dưới ở 3.62 (thấp hơn mép mái 8 cm), mép trên ở 5.02. Từ camera (cao 4.4 m, ở lối đi), đường nhìn tới mép dưới tấm bảng đi trên mặt mái, nên thấy gần trọn tấm bảng.

- [ ] **Step 1: Viết test trước** – `client/src/bannerLayout.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { BANNER_H, ROOF_BACK_Y, bannerSpots, chooseBanners, diffBanners, type BannerSpot } from "./bannerLayout.ts";

const slotOf = (slot: number, id: number | null, url: string | null) =>
  ({ ...slotPosition(slot), stall: id === null ? null : { id, bannerUrl: url } });
const spot = (id: number, d: number): BannerSpot => ({ key: `k${id}`, stallId: id, url: "", x: d, y: 0, z: 0, rotY: 0 });
const none = new Set<string>();

describe("bannerSpots", () => {
  it("chỉ sạp có bannerUrl; sau mép sau mái, mép dưới thấp hơn mái 8 cm, quay ra lối đi; dùng ảnh _s", () => {
    const spots = bannerSpots([
      slotOf(0, 1, "https://img/stalls/1/banner/a.webp"), slotOf(1, 2, "https://img/stalls/2/banner/b.webp"),
      slotOf(2, 3, null), slotOf(3, null, null),
    ]);
    expect(spots.map((s) => s.stallId)).toEqual([1, 2]);
    const [a, b] = spots;
    expect(a.url).toBe("https://img/stalls/1/banner/a_s.webp");
    expect(a.x).toBeCloseTo(-10.6, 2);
    expect(b.x).toBeCloseTo(10.6, 2);
    expect(a.z).toBe(0);
    expect(ROOF_BACK_Y).toBeCloseTo(3.697, 3); // khớp số đo mái trong scene.ts (y 3.3, dài D + 0.8, nghiêng 0.2)
    expect(a.y - BANNER_H / 2).toBeCloseTo(ROOF_BACK_Y - 0.08, 5);
    expect(a.rotY).toBeCloseTo(Math.PI / 2); // bên trái: mặt trước (+z) quay về +x, tức về lối đi
    expect(b.rotY).toBeCloseTo(-Math.PI / 2);
  });

  it("key đổi khi đổi ảnh hoặc đổi ô, giữ nguyên khi không đổi gì", () => {
    const k = (slot: number, url: string) => bannerSpots([slotOf(slot, 1, url)])[0].key;
    expect(k(0, "u/a.webp")).not.toBe(k(0, "u/b.webp"));
    expect(k(0, "u/a.webp")).not.toBe(k(2, "u/a.webp"));
    expect(k(0, "u/a.webp")).toBe(k(0, "u/a.webp"));
  });
});

describe("chooseBanners", () => {
  it("tối đa 8, gần nhất trước (bằng nhau thì id nhỏ trước), bỏ banner xa hơn 40 m", () => {
    const s = bannerSpots(Array.from({ length: 40 }, (_, i) => slotOf(i, i + 1, `u/${i}.webp`)));
    const ids = (keys: string[]) => keys.map((k) => s.find((x) => x.key === k)!.stallId);
    expect(ids(chooseBanners(s, 0, 0, none))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(chooseBanners(s, 0, 200, none)).toEqual([]); // sạp xa nhất ở z = 123.5
    const two = s.slice(0, 2);
    expect(chooseBanners(two, 0, 30, none)).toHaveLength(2); // √(10.6² + 30²) ≈ 31.8 m
    expect(chooseBanners(two, 0, 39, none)).toEqual([]); // ≈ 40.4 m
  });

  it("banner đang hiện được giữ tới 44 m", () => {
    const s = bannerSpots([slotOf(0, 1, "u/a.webp")]);
    const loaded = new Set([s[0].key]);
    expect(chooseBanners(s, 0, 39, loaded)).toEqual([s[0].key]); // 40.4 m: vẫn giữ
    expect(chooseBanners(s, 0, 43, loaded)).toEqual([]); // ≈ 44.3 m: bỏ
  });

  it("banner đang hiện được ưu tiên 2 m khi xếp hạng; banner đang chờ thử lại thì bỏ qua", () => {
    const s = [...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => spot(i, i)), spot(9, 9.5)];
    expect(chooseBanners(s, 0, 0, none)).toEqual(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8"]);
    expect(chooseBanners(s, 0, 0, new Set(["k9"]))).toEqual(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k9"]);
    expect(chooseBanners(s, 0, 0, none, new Set(["k1"]))).toEqual(["k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9"]);
  });
});

describe("diffBanners", () => {
  it("thêm cái mới, bỏ cái không còn cần", () => {
    expect(diffBanners(["a", "b", "c"], ["b", "d"])).toEqual({ add: ["d"], drop: ["a", "c"] });
    expect(diffBanners([], [])).toEqual({ add: [], drop: [] });
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/bannerLayout.test.ts`
Expected: FAIL vì không tìm thấy `./bannerLayout.ts`.

- [ ] **Step 3: Tạo `client/src/bannerLayout.ts`**

```ts
import { thumbPath } from "../../shared/seller.ts";
import { STALL_D, faceAisle, type SlotLike } from "./counterLayout.ts";

/**
 * Vị trí banner và luật chọn banner nào được tải. Hàm thuần (không three, không DOM) để test được.
 * Banner là tấm bảng dựng ở vách sau sạp, nhô lên trên mép sau mái, quay ra lối đi.
 */

export const BANNER_W = 2.8;
export const BANNER_H = 1.4;
/** Mái trong scene.ts: tâm y = 3.3, dài STALL_D + 0.8 theo x, nghiêng 0.2 rad, cao dần về phía sau. */
const ROOF_Y = 3.3;
const ROOF_HALF = (STALL_D + 0.8) / 2;
const ROOF_TILT = 0.2;
/** Độ cao mép sau mái (≈ 3.70). */
export const ROOF_BACK_Y = ROOF_Y + ROOF_HALF * Math.sin(ROOF_TILT);
/** Khoảng cách theo x từ tâm sạp tới tấm bảng: sau mép sau mái 4 cm (≈ 2.0 m). */
export const BANNER_BACK = ROOF_HALF * Math.cos(ROOF_TILT) + 0.04;
/** Tâm tấm bảng: mép dưới thấp hơn mép mái 8 cm → nhìn từ lối đi như dựng lên từ sau mái. */
export const BANNER_Y = ROOF_BACK_Y - 0.08 + BANNER_H / 2;

export interface ChooseOptions {
  /** Banner mới chỉ được tải khi cách người chơi ≤ radius (m). */
  radius: number;
  /** Banner đang hiện được giữ tới keepRadius (m), để đi qua lại ở ranh giới không tải đi tải lại. */
  keepRadius: number;
  /** Số banner tối đa (cả đang tải). */
  max: number;
  /** Banner đang hiện được trừ chừng này mét khi xếp hạng. */
  bonus: number;
}
export const BANNER_CHOOSE: ChooseOptions = { radius: 40, keepRadius: 44, max: 8, bonus: 2 };

export interface BannerSpot {
  /** Đổi khi sạp đổi ô hoặc đổi ảnh → manager gỡ bản cũ, tải bản mới. */
  key: string;
  stallId: number;
  /** URL bản _s (400×200). */
  url: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface BannerSlot extends SlotLike {
  slot: number;
  stall: { id: number; bannerUrl: string | null } | null;
}

/** Một BannerSpot cho mỗi ô có sạp đang có banner đã duyệt. */
export function bannerSpots(slots: readonly BannerSlot[]): BannerSpot[] {
  const out: BannerSpot[] = [];
  for (const s of slots) {
    const url = s.stall?.bannerUrl;
    if (!s.stall || !url) continue;
    out.push({
      key: `${s.stall.id}@${s.slot}|${url}`,
      stallId: s.stall.id,
      url: thumbPath(url),
      x: s.x + s.side * BANNER_BACK,
      y: BANNER_Y,
      z: s.z,
      rotY: faceAisle(s),
    });
  }
  return out;
}

/**
 * Các key nên được hiện, gần nhất trước. Banner mới: ≤ radius. Banner đang hiện (`loaded`): ≤ keepRadius
 * và được ưu tiên `bonus` mét. Bỏ qua `blocked` (vừa tải lỗi, đang chờ thử lại).
 */
export function chooseBanners(
  spots: readonly BannerSpot[], px: number, pz: number,
  loaded: ReadonlySet<string>, blocked: ReadonlySet<string> = new Set(), o: ChooseOptions = BANNER_CHOOSE,
): string[] {
  const ranked: { key: string; score: number; id: number }[] = [];
  for (const s of spots) {
    if (blocked.has(s.key)) continue;
    const d = Math.hypot(s.x - px, s.z - pz);
    const has = loaded.has(s.key);
    if (d > (has ? o.keepRadius : o.radius)) continue;
    ranked.push({ key: s.key, score: d - (has ? o.bonus : 0), id: s.stallId });
  }
  ranked.sort((a, b) => a.score - b.score || a.id - b.id);
  return ranked.slice(0, o.max).map((r) => r.key);
}

export function diffBanners(current: Iterable<string>, wanted: readonly string[]): { add: string[]; drop: string[] } {
  const cur = new Set(current);
  const want = new Set(wanted);
  return { add: wanted.filter((k) => !cur.has(k)), drop: [...cur].filter((k) => !want.has(k)) };
}
```

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run client/src/bannerLayout.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/bannerLayout.ts client/src/bannerLayout.test.ts
git commit -m "Chợ 3D: vị trí banner sau mép mái sạp, chọn tối đa 8 banner gần nhất trong 40 m (giữ tới 44 m)"
```

---

### Task 11: `BannerManager` (`banners.ts`)

**Files:** Tạo `client/src/banners.ts`, `client/src/banners.test.ts`

Quy tắc:
- Các mesh banner nằm thẳng trong `scene`, **không** trong `market.root`. Nhờ vậy `disposeMarket` không gỡ nhầm chúng, và banner không đổi vẫn giữ nguyên khi chợ được dựng lại.
- Mọi banner dùng chung một `PlaneGeometry`. Mỗi banner có một material và một texture riêng, `dispose()` ngay khi bị bỏ.
- Texture tải xong mà banner đã bị bỏ (đi xa trong lúc tải): `dispose()` ngay, không thêm mesh.
- Tải lỗi: không có mesh, không log lỗi, thử lại sau `retryMs` (mặc định 60 s).
- `update()` tự giới hạn 2 lần/giây. `setSlots()` cho phép lần `update()` kế tiếp chạy ngay.

- [ ] **Step 1: Viết test trước** – `client/src/banners.test.ts`

```ts
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { BannerManager } from "./banners.ts";

/** Ô 0…n−1, mỗi ô một sạp id = ô + 1, banner theo url(i). */
const slots = (n: number, url: (i: number) => string | null = (i) => `https://img/stalls/${i + 1}/banner/b.webp`) =>
  Array.from({ length: n }, (_, i) => ({ ...slotPosition(i), stall: { id: i + 1, bannerUrl: url(i) } }));
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const scene = new THREE.Scene();
  let t = 0, disposed = 0, hold = false;
  const fail = new Set<string>();
  const held: (() => void)[] = [];
  const calls: string[] = [];
  const load = (url: string): Promise<THREE.Texture> => {
    calls.push(url);
    if (fail.has(url)) return Promise.reject(new Error("404"));
    const tex = new THREE.Texture();
    tex.addEventListener("dispose", () => { disposed++; });
    if (hold) return new Promise((resolve) => held.push(() => resolve(tex)));
    return Promise.resolve(tex);
  };
  const m = new BannerManager(scene, { load, now: () => t, retryMs: 60_000 });
  return {
    m, calls, fail, held,
    hold: (v: boolean) => { hold = v; },
    tick: (ms: number) => { t += ms; },
    disposed: () => disposed,
    meshes: () => scene.children.filter((o) => o.name === "banner") as THREE.Mesh[],
  };
}

describe("BannerManager", () => {
  it("tải tối đa 8 banner gần nhất trong 40 m bằng ảnh _s; mỗi banner một mesh", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0);
    await flush();
    expect(s.meshes()).toHaveLength(8);
    expect(s.calls).toHaveLength(8);
    expect(s.calls.every((u) => u.endsWith("_s.webp"))).toBe(true);
    expect(s.m.stats).toMatchObject({ shown: 8, loading: 0 });
    const mat = s.meshes()[0].material as THREE.MeshBasicMaterial;
    expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("cập nhật tối đa 2 lần/giây; đi xa thì gỡ mesh và dispose texture", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0); await flush();
    s.m.update(0, 300); await flush(); // chưa đủ 500 ms: chưa làm gì
    expect(s.meshes()).toHaveLength(8);
    s.tick(500); s.m.update(0, 300); await flush();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(8);
    s.tick(500); s.m.update(0, 123.5); await flush(); // cuối dãy: 8 banner khác
    expect(s.meshes()).toHaveLength(8);
    expect(s.calls).toHaveLength(16);
  });

  it("ảnh lỗi: không mesh, không thử lại trong 60 s, nhường chỗ cho sạp kế tiếp; hết 60 s thì thử lại", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    const first = "https://img/stalls/1/banner/b_s.webp";
    s.fail.add(first);
    s.m.update(0, 0); await flush();
    expect(s.meshes()).toHaveLength(7);
    for (let i = 0; i < 5; i++) { s.tick(500); s.m.update(0, 0); await flush(); }
    expect(s.calls.filter((u) => u === first)).toHaveLength(1);
    expect(s.meshes()).toHaveLength(8); // sạp thứ 9 được tải thay
    s.fail.delete(first);
    s.tick(60_000); s.m.update(0, 0); await flush();
    expect(s.calls.filter((u) => u === first)).toHaveLength(2);
    expect(s.meshes()).toHaveLength(8);
    expect(s.m.stats.keys.some((k) => k.startsWith("1@"))).toBe(true);
  });

  it("bị bỏ trong lúc đang tải: texture về sau thì dispose ngay, không thêm mesh", async () => {
    const s = setup();
    s.hold(true);
    s.m.setSlots(slots(4));
    s.m.update(0, 0);
    expect(s.m.stats).toMatchObject({ shown: 0, loading: 4 });
    s.tick(500); s.m.update(0, 300);
    expect(s.m.stats.loading).toBe(0);
    for (const done of s.held) done();
    await flush();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(4);
  });

  it("catalog dựng lại: banner không đổi thì giữ; đổi ảnh thì gỡ ngay và tải bản mới; mất banner thì gỡ", async () => {
    const s = setup();
    s.m.setSlots(slots(2));
    s.m.update(0, 0); await flush();
    s.m.setSlots(slots(2));
    s.m.update(0, 0); await flush();
    expect(s.calls).toHaveLength(2);
    expect(s.disposed()).toBe(0);
    s.m.setSlots(slots(2, (i) => (i === 0 ? "https://img/stalls/1/banner/new.webp" : null)));
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(2);
    s.m.update(0, 0); await flush(); // setSlots cho cập nhật ngay, không chờ 500 ms
    expect(s.meshes()).toHaveLength(1);
    expect(s.calls.at(-1)).toBe("https://img/stalls/1/banner/new_s.webp");
  });

  it("dispose(): gỡ hết mesh và texture", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0); await flush();
    s.m.dispose();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(8);
  });
});
```

- [ ] **Step 2: Chạy, phải thất bại**

Run: `npx vitest run client/src/banners.test.ts`
Expected: FAIL vì không tìm thấy `./banners.ts`.

- [ ] **Step 3: Tạo `client/src/banners.ts`**

```ts
import * as THREE from "three";
import {
  BANNER_CHOOSE, BANNER_H, BANNER_W, bannerSpots, chooseBanners, diffBanners,
  type BannerSlot, type BannerSpot, type ChooseOptions,
} from "./bannerLayout.ts";

export type TextureLoad = (url: string) => Promise<THREE.Texture>;

export interface BannerManagerOptions {
  /** Test truyền loader giả. Mặc định: TextureLoader, crossOrigin "anonymous". */
  load?: TextureLoad;
  /** Đồng hồ (ms). Mặc định performance.now. */
  now?: () => number;
  /** Lọc bất đẳng hướng cho texture (main.ts truyền min(4, max của GPU)). */
  anisotropy?: number;
  /** Khoảng cách giữa hai lần chọn lại (ms). */
  intervalMs?: number;
  /** Ảnh tải lỗi thì chờ chừng này (ms) mới thử lại. */
  retryMs?: number;
  choose?: ChooseOptions;
}

interface Entry { spot: BannerSpot; mesh: THREE.Mesh | null; texture: THREE.Texture | null }

let sharedLoader: THREE.TextureLoader | null = null;
const defaultLoad: TextureLoad = (url) => {
  sharedLoader ??= new THREE.TextureLoader().setCrossOrigin("anonymous");
  return sharedLoader.loadAsync(url);
};

/**
 * Banner quảng cáo trong chợ: chỉ tải banner của sạp gần (≤ 40 m), tối đa 8 cái, mỗi cái một mesh.
 * Mesh nằm thẳng trong scene (không trong market.root) để giữ nguyên qua các lần dựng lại chợ.
 */
export class BannerManager {
  private spots = new Map<string, BannerSpot>();
  /** Đang tải (mesh = null) hoặc đang hiện. */
  private live = new Map<string, Entry>();
  /** key → thời điểm được thử tải lại. */
  private retryAt = new Map<string, number>();
  private geo = new THREE.PlaneGeometry(BANNER_W, BANNER_H);
  private lastUpdate = -Infinity;
  private readonly load: TextureLoad;
  private readonly now: () => number;

  constructor(private scene: THREE.Scene, private opt: BannerManagerOptions = {}) {
    this.load = opt.load ?? defaultLoad;
    this.now = opt.now ?? (() => performance.now());
  }

  /** Gọi sau mỗi lần dựng chợ (catalog đổi). Banner không còn (đổi ảnh, đổi ô, bị gỡ) được gỡ ngay. */
  setSlots(slots: readonly BannerSlot[]): void {
    this.spots = new Map(bannerSpots(slots).map((s) => [s.key, s]));
    for (const key of [...this.live.keys()]) if (!this.spots.has(key)) this.drop(key);
    for (const key of [...this.retryAt.keys()]) if (!this.spots.has(key)) this.retryAt.delete(key);
    this.lastUpdate = -Infinity;
  }

  /** Gọi mỗi khung hình với vị trí người chơi; tự giới hạn 2 lần/giây. */
  update(px: number, pz: number): void {
    const now = this.now();
    if (now - this.lastUpdate < (this.opt.intervalMs ?? 500)) return;
    this.lastUpdate = now;
    const blocked = new Set<string>();
    for (const [k, t] of this.retryAt) {
      if (t > now) blocked.add(k);
      else this.retryAt.delete(k);
    }
    const want = chooseBanners([...this.spots.values()], px, pz, new Set(this.live.keys()), blocked, this.opt.choose ?? BANNER_CHOOSE);
    const { add, drop } = diffBanners(this.live.keys(), want);
    for (const k of drop) this.drop(k);
    for (const k of add) this.start(k);
  }

  /** Cho test và bảng đo: số banner đang hiện / đang tải, key đang giữ. */
  get stats(): { shown: number; loading: number; keys: string[]; waitingRetry: number } {
    let shown = 0;
    for (const e of this.live.values()) if (e.mesh) shown++;
    return { shown, loading: this.live.size - shown, keys: [...this.live.keys()], waitingRetry: this.retryAt.size };
  }

  dispose(): void {
    for (const key of [...this.live.keys()]) this.drop(key);
    this.spots.clear();
    this.retryAt.clear();
    this.geo.dispose();
  }

  private start(key: string): void {
    const spot = this.spots.get(key);
    if (!spot) return;
    const entry: Entry = { spot, mesh: null, texture: null };
    this.live.set(key, entry);
    this.load(spot.url).then(
      (tex) => {
        if (this.live.get(key) !== entry) { tex.dispose(); return; } // đã bị bỏ trong lúc tải
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = this.opt.anisotropy ?? 1;
        const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map: tex }));
        mesh.name = "banner";
        mesh.position.set(spot.x, spot.y, spot.z);
        mesh.rotation.y = spot.rotY;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        entry.texture = tex;
        entry.mesh = mesh;
        this.scene.add(mesh);
      },
      () => {
        // Ảnh lỗi (404, CORS, file hỏng): im lặng, nhường chỗ, thử lại sau.
        if (this.live.get(key) !== entry) return;
        this.live.delete(key);
        this.retryAt.set(key, this.now() + (this.opt.retryMs ?? 60_000));
      },
    );
  }

  private drop(key: string): void {
    const e = this.live.get(key);
    if (!e) return;
    this.live.delete(key);
    if (e.mesh) {
      this.scene.remove(e.mesh);
      (e.mesh.material as THREE.Material).dispose();
    }
    e.texture?.dispose();
  }
}
```

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run client/src/banners.test.ts client/src/bannerLayout.test.ts && npm run typecheck`
Expected: PASS; typecheck sạch.

- [ ] **Step 5: Commit**

```bash
git add client/src/banners.ts client/src/banners.test.ts
git commit -m "Chợ 3D: BannerManager (tải theo khoảng cách, tối đa 8, dispose khi xa/bị thay, thử lại sau 60 s khi lỗi)"
```

---

### Task 12: Nối vào `main.ts`

**Files:** Sửa `client/src/main.ts`

Chỉ 4 chỗ nhỏ, không đụng các khối bước 5 đã sửa (ghế, presence, `__game`).

- [ ] **Step 1: Import.** Thêm ngay sau dòng `import { StallDetailCache } from "./stallData.ts";`:

```ts
import { BannerManager } from "./banners.ts";
```

- [ ] **Step 2: Tạo manager.** Thêm ngay sau dòng `const stallCache = new StallDetailCache(…);`:

```ts
/**
 * Banner quảng cáo trên vách sau sạp: chỉ tải ở sạp gần (≤ 40 m), tối đa 8 cái.
 * Mesh không nằm trong market.root nên disposeMarket không gỡ; setSlots sau mỗi lần dựng chợ.
 */
const banners = new BannerManager(scene, { anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()) });
banners.setSlots(market.slots);
// Cho test tự động: số banner đang hiện/đang tải và số texture đang ở trên GPU.
(window as any).__banners = {
  get stats() { return banners.stats; },
  get textures() { return renderer.info.memory.textures; },
};
```

- [ ] **Step 3: Catalog đổi.** Trong `reloadCatalog()`, thêm ngay sau dòng `market = await buildMarket(scene, next);`:

```ts
  banners.setSlots(market.slots); // banner đổi ảnh / bị gỡ → gỡ ngay; banner không đổi → giữ nguyên
```

- [ ] **Step 4: Mỗi khung hình.** Trong `frame()`, thêm ngay trước dòng `updateHover();`:

```ts
  banners.update(my.x, my.z);
```

- [ ] **Step 5: Kiểm tra**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: tất cả PASS, sạch.

- [ ] **Step 6: Commit**

```bash
git add client/src/main.ts
git commit -m "Chợ 3D: hiện banner đã duyệt (BannerManager theo vị trí người chơi, cập nhật khi catalog đổi)"
```

---

### Task 13: Tài liệu

**Files:** Sửa `README.md`, `docs/supabase-setup.md`

- [ ] **Step 1: `README.md` – trang quản trị.** Trong mục `### Trang quản trị \`/admin/\``, thêm ngay **trước** dòng bắt đầu bằng `- **Cài đặt:**`:

```markdown
- **Duyệt banner:** banner người bán gửi lên. Mỗi banner hiện bản lớn, bản 400 px (đúng ảnh sẽ hiện trong chợ) và banner đang hiện của sạp (nếu có). Bấm **Duyệt**, hoặc **Từ chối** kèm lý do (≤ 200 ký tự, người bán sẽ thấy). Link xem trước hết hạn sau 10 phút; bấm **Tải lại** để lấy link mới.
```

- [ ] **Step 2: `README.md` – trang người bán.** Trong mục `### Trang quản lý sạp \`/seller/\``, thêm ngay sau dòng bắt đầu bằng `- **Menu:**`:

```markdown
- **Banner:** một ảnh quảng cáo, cắt giữa theo tỉ lệ 2:1. Admin duyệt rồi mới hiện trong chợ. Trang hiện banner đang hiện, bản chờ duyệt và lý do nếu bị từ chối; có nút **Hủy yêu cầu**, **Gỡ banner** và **Đã hiểu**.
```

  Trong đoạn ngay dưới danh sách đó, đổi `không gắn với sản phẩm hay menu nào` thành `không gắn với sản phẩm, menu hay banner nào`.

- [ ] **Step 3: `README.md` – mục mới.** Thêm ngay **trước** dòng `## Cấu trúc`:

```markdown
### Banner quảng cáo

- **Gửi** (người bán, tab **Banner**): trình duyệt cắt giữa ảnh theo tỉ lệ 2:1 rồi nén thành WebP 1600×800 và 400×200. Ảnh nhỏ hơn 1600 px chiều ngang thì giữ nguyên cỡ; nhỏ hơn 400×200 sau khi cắt thì báo lỗi. Ảnh vào bucket riêng tư `pending` và chờ duyệt. Gửi bản mới khi đã có banner: banner cũ vẫn hiện cho tới khi bản mới được duyệt.
- **Duyệt** (admin, tab **Duyệt banner**): server chép hai file sang `public-images` cùng đường dẫn, xóa bản chờ và banner cũ, rồi tăng `version` của sạp. Người đang ở trong chợ thấy banner mới sau khoảng 1 giây. Nếu người bán vừa gửi bản khác trong lúc admin đang xem, nút Duyệt/Từ chối báo lỗi 409 và danh sách tải lại.
- **Trong chợ:**
  - Banner là tấm bảng 2.8 × 1.4 m dựng ở vách sau sạp, nhô lên trên mép sau mái, quay ra lối đi, nên nhìn thấy từ xa.
  - Chỉ sạp cách ≤ 40 m mới được tải ảnh (bản 400 px), tối đa 8 banner gần nhất. Banner đang hiện được giữ tới 44 m để đi qua lại ở ranh giới không tải đi tải lại.
  - Banner ra khỏi tầm, bị thay hoặc bị gỡ thì texture được giải phóng ngay. Ảnh lỗi thì bỏ qua, thử lại sau 60 giây.
  - Mỗi banner là một mesh, nên thêm tối đa 8 draw call ở cả hai mức chất lượng. 8 texture 400×200 tốn khoảng 3 MB bộ nhớ GPU.
- **Dọn file:** mỗi 24 giờ server cũng xóa file trong `pending/stalls/` cũ hơn 24 giờ mà không còn là bản chờ duyệt của sạp nào.
```

- [ ] **Step 4: `README.md` – cấu trúc.** Trong khối "Cấu trúc":
  - Dòng `  api/admin.ts         /api/admin/* — sạp, người dùng, AOI (chỉ admin)`: đổi phần mô tả thành `/api/admin/* — sạp, người dùng, duyệt banner, AOI (chỉ admin)`.
  - Thêm ngay sau dòng đó: `  api/banners.ts       route banner: người bán (hủy, gỡ) và admin (danh sách, duyệt, từ chối)` (giữ cách căn cột).
  - Dòng `  seller/              hàm DB cho người bán (products, stall, uploads, cleanup)`: đổi thành `(products, stall, uploads, banner, cleanup)`.
  - Dòng `  imageStore.ts        Supabase Storage (signed upload, kiểm tra, xóa ảnh)`: đổi thành `Supabase Storage (signed upload, xem trước bucket riêng tư, chép, xóa ảnh)`.
  - Thêm ngay sau dòng `  src/stallPopup.ts    …`: `  src/bannerLayout.ts  vị trí banner sau mái sạp, chọn 8 banner gần nhất (hàm thuần)` và `  src/banners.ts       tải/giải phóng texture banner theo khoảng cách`.
  - Dòng `client/admin/ + src/admin/  trang /admin (Preact + htm): tab Sạp, Người dùng, Cài đặt`: đổi thành `… tab Sạp, Người dùng, Duyệt banner, Cài đặt`.

- [ ] **Step 5: `docs/supabase-setup.md`.**
  - Ở mục 4, đổi dòng `   - \`pending\` (riêng tư): banner chờ duyệt (bước 6).` thành:

```markdown
   - `pending` (riêng tư): banner chờ duyệt. Không ai đọc trực tiếp được; server (khóa service role) tạo link xem trước hạn 10 phút cho người bán và admin. Khi admin duyệt, server chép file sang `public-images` rồi xóa bản trong `pending`.
```

  - Ở mục 4 ý 5 (dọn ảnh), đổi `server xóa ảnh trong \`public-images/stalls/\` cũ hơn 24 giờ mà không gắn với sản phẩm, menu hay banner nào` thành `server xóa ảnh trong \`public-images/stalls/\` cũ hơn 24 giờ mà không gắn với sản phẩm, menu hay banner đã duyệt nào, và file trong \`pending/stalls/\` cũ hơn 24 giờ mà không còn là banner chờ duyệt của sạp nào`.
  - Kiểm tra bằng mắt: bucket `pending` trong Supabase → Storage phải có biểu tượng khóa (Private). Nếu đang để Public (ai đó bật tay), server sẽ đặt lại về riêng tư ở lần khởi động sau (`ensureBuckets`).

- [ ] **Step 6: Commit**

```bash
git add README.md docs/supabase-setup.md
git commit -m "Tài liệu: banner quảng cáo (gửi, duyệt, hiện trong chợ, dọn bucket pending)"
```

---

### Task 14: Kiểm tra tổng thể và trên trình duyệt

**Files:** không tạo mới. Chỉ sửa nếu phát hiện lỗi; sửa thì commit riêng và nêu rõ lỗi.

- [ ] **Step 1: Toàn bộ test, typecheck, build**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: tất cả PASS, sạch.

- [ ] **Step 2: Không lộ khóa, không innerHTML**

Run: `grep -rn "SERVICE_ROLE\|serviceRole" client/src shared; grep -n "innerHTML\|dangerouslySetInnerHTML" client/src/seller/banner.ts client/src/admin/banners.ts client/src/banners.ts client/src/bannerLayout.ts`
Expected: không in gì.

- [ ] **Step 3: Dữ liệu và mốc đo** (DB test, **không** dùng `DATABASE_URL` thật, không cần Supabase)
  1. Tạo 24 sạp mẫu, chưa có banner:

```bash
DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run db:seed
```

  2. Chạy chợ không có Supabase (khách vào được, `imageBaseUrl` rỗng):

```bash
env -u SUPABASE_URL -u SUPABASE_ANON_KEY DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm run dev
```

  3. Chrome DevTools MCP: mở `http://localhost:5173/?name=Moc`, chờ 5 giây, nút Chất lượng ở **Cao**. Chạy `evaluate_script`:

```js
async () => { __game.goTo(0, 20); await new Promise((r) => setTimeout(r, 6000));
  __game.faceTo(0, 60); await new Promise((r) => setTimeout(r, 1500));
  return { dc: __perf.drawCalls, tex: __banners.textures, fps: Math.round(__perf.fps), p95: __perf.frameP95, b: __banners.stats }; }
```

  Ghi lại `DC0 = dc`, `TEX0 = tex`, `FPS0`, `P95_0`. `b.shown` phải là 0 (chưa có banner).

- [ ] **Step 4: Gắn banner thử** (data URI SVG 400×200, mỗi sạp một màu; ô 5 (B03) cố ý trỏ tới file không có):

```bash
docker exec -i market3d-pg psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create function pg_temp.banner(c text, t text) returns text language sql as $$
  select 'data:image/svg+xml;utf8,' || replace(replace(replace(replace(replace(replace(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="' || c ||
    '"/><rect x="8" y="8" width="384" height="184" fill="none" stroke="white" stroke-width="6"/>' ||
    '<text x="200" y="128" font-size="64" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="white">' || t || '</text></svg>',
    '%', '%25'), ' ', '%20'), '#', '%23'), '"', '%22'), '<', '%3C'), '>', '%3E')
$$;
update stalls s set
  banner_path = pg_temp.banner((array['#e4572e','#2e86ab','#4caf6a','#f2a541','#7b4b94','#c0392b'])[1 + s.slot % 6],
    'QC ' || (case when s.slot % 2 = 0 then 'A' else 'B' end) || lpad((s.slot / 2 + 1)::text, 2, '0')),
  banner_status = 'approved', version = version + 1
  where deleted_at is null;
update stalls set banner_path = '/khong-co-banner.webp', version = version + 1 where slot = 5 and deleted_at is null;
SQL
touch server/index.ts   # tsx watch khởi động lại server → catalog đọc lại từ DB
```

  Client hiện "Server đang khởi động lại…", tự vào lại rồi tải lại catalog. Chờ khoảng 10 giây.

- [ ] **Step 5: Đúng 8 banner, đều trong tầm, đúng chỗ.** Chạy lại script ở Step 3 mục 3 và `evaluate_script`:

```js
() => { const p = __game.myPos; return __banners.stats.keys.map((k) => {
  const slot = +k.split("@")[1].split("|")[0];
  return { slot, d: Math.round(Math.hypot((slot % 2 ? 1 : -1) * 10.6 - p.x, Math.floor(slot / 2) * 6.5 - p.z)) }; }); }
```

  Kết quả mong đợi:
  - `b.shown === 8`, `b.loading === 0`, `b.waitingRetry === 1` (ô 5).
  - 8 phần tử, không có `slot: 5`, mọi `d ≤ 40`.
  - `dc − DC0 ≤ 8` (lệch ±2 do nhãn tên thì đo lại).
  - `tex − TEX0 ≤ 8`.
  - `fps` ≥ 55 và không thấp hơn `FPS0` rõ rệt; `p95` gần `P95_0`.

  Chụp ảnh 3 góc (`take_screenshot` sau mỗi lệnh, chờ 1.5 giây):
  - `__game.faceTo(0, 60)` (dọc lối đi);
  - `__game.goTo(-2, 13)`, chờ 4 giây, `__game.faceTo(-10.6, 13)` (nhìn thẳng A03);
  - `__game.faceTo(10.6, 19.5)` (B04).

  Phải thấy: tấm bảng màu có chữ "QC A03"/"QC B04" dựng sau mép sau mái, quay ra lối đi, không lơ lửng (mép dưới khuất sau mép mái), không bị biển tên sạp che, chữ không bị lật ngược. Nếu sai chiều hoặc bị che, sửa `BANNER_BACK`/`BANNER_Y`/`faceAisle` trong `bannerLayout.ts` và test tương ứng.

- [ ] **Step 6: Giải phóng khi đi xa** (spec §11). `evaluate_script`:

```js
async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const out = [];
  for (const z of [70, 20, 70, 20]) { __game.goTo(0, z); await wait(14000);
    out.push({ z, tex: __banners.textures, shown: __banners.stats.shown, slots: __banners.stats.keys.map((k) => +k.split("@")[1].split("|")[0]).sort((a, b) => a - b) }); }
  return out; }
```

  Kết quả mong đợi:
  - Ở z = 70 là các ô 16–23; ở z = 20 là bộ ô như Step 5.
  - `shown === 8` ở mọi lần.
  - `tex` **không tăng dần** qua 4 lần đo, và luôn ≤ `TEX0 + 8`. Số này tăng dần nghĩa là có texture không được `dispose()`.

- [ ] **Step 7: Ảnh lỗi không bị tải dồn.** Đứng ở `goTo(0, 20)` trong 30 giây, rồi `list_network_requests` lọc `khong-co-banner`: có **1** request (chờ 60 giây mới thử lại). `list_console_messages`: chỉ có (tối đa) dòng lỗi tải tài nguyên do trình duyệt tự in cho file này, không có lỗi JS từ `banners.ts`.

- [ ] **Step 8: Banner đổi khi catalog đổi.**

```bash
docker exec -i market3d-pg psql -U postgres -v ON_ERROR_STOP=1 -c \
  "update stalls set banner_path = replace(banner_path, '%23', '%23111') , version = version + 1 where slot = 4 and deleted_at is null;"
touch server/index.ts
```

  Lệnh trên đổi màu banner ô 4 (A03) thành gần đen. Chờ 10 giây ở `goTo(0, 20)`. `__banners.stats.keys` có key mới của ô 4 (phần URL khác). `__banners.textures` không tăng so với Step 6. Chụp ảnh A03: banner đã đổi màu.

- [ ] **Step 9: Chất lượng Thấp.** Bấm nút Chất lượng sang **Thấp**: banner vẫn hiện (chụp ảnh), `__banners.stats.shown` vẫn là 8.

- [ ] **Step 10: Người bán ngồi (bước 5) không ảnh hưởng.** Nếu đang chạy được server demo của bước 5 (`npm run demo:presence` + `npm run client`): demo có catalog cố định không có banner, nên chỉ cần kiểm tra `__banners.stats.shown === 0` và console không có lỗi. Bỏ qua bước này nếu demo không chạy được.

- [ ] **Step 11: Trang quản lý khi không có Supabase.** Mở `http://localhost:5173/seller/` và `http://localhost:5173/admin/`: cả hai hiện "Server chưa cấu hình đăng nhập (SUPABASE_URL)." và console không có lỗi. `curl -s -w " %{http_code}\n" localhost:2567/api/admin/banners` → `503`.

- [ ] **Step 12 (tùy chọn): Supabase thật.** Không đọc, in hay `cat` nội dung `.env.local`. Chỉ nạp file vào môi trường của lệnh:

```bash
set -a; . ./.env.local; set +a
test -n "${SUPABASE_SERVICE_ROLE_KEY:-}" && echo "có khóa service role" || echo "không có khóa"
```

  - **Không có khóa:** bỏ qua, ghi trong báo cáo là "chưa thử banner với Storage thật".
  - **Có khóa:** chạy `npm run dev` trong cùng shell. Log có `[storage] Bucket public-images và pending đã sẵn sàng`. Việc cần đăng nhập Google thì **người dùng tự thử** theo danh sách sau:
    1. `/seller/` → tab **Banner** → chọn một ảnh dọc (ví dụ ảnh chụp điện thoại). Thanh tiến độ chạy; trạng thái "Đang chờ admin duyệt"; ảnh xem trước là phần giữa ảnh, tỉ lệ 2:1.
    2. Supabase → Storage → `pending/stalls/<id>/banner/`: có hai file `.webp` và `_s.webp`. Mở thẳng URL công khai của file đó → bị từ chối (bucket riêng tư).
    3. `/admin/` → tab **Duyệt banner**: thấy sạp, bản lớn, bản 400 px. Bấm **Từ chối** với lý do "Thử từ chối". Trang người bán (tải lại) hiện "Bị từ chối" kèm lý do; bấm **Đã hiểu**.
    4. Gửi lại một ảnh, admin bấm **Duyệt**. Trong `public-images/stalls/<id>/banner/` có hai file; `pending` không còn file đó.
    5. Mở chợ, đi tới gần sạp: banner hiện trên vách sau. Console **không** có lỗi CORS (`blocked by CORS policy`) khi tải `…_s.webp`.
    6. Gửi bản thứ hai, rồi trên tab admin (đang mở danh sách cũ) gửi tiếp bản thứ ba từ trang người bán. Bấm **Duyệt** ở tab admin: báo lỗi 409, danh sách tải lại và hiện bản thứ ba.
    7. Trang người bán → **Gỡ banner**: banner biến mất khỏi chợ sau khoảng 1 giây; file trong `public-images` bị xóa.

- [ ] **Step 13: Commit (chỉ khi có sửa)**

```bash
git add <các file đã sửa>
git commit -m "Sửa lỗi phát hiện khi kiểm tra tổng thể bước 6: <mô tả ngắn>"
```

---

## Tự rà soát (đã làm khi viết)

- **Phủ spec bước 6:**
  - §2 người bán upload, admin duyệt rồi mới hiện: Task 4, 5, 8, 9.
  - §4 cột `banner_path` / `banner_pending_path` / `banner_status` / `banner_reject_reason`, bucket `pending` riêng tư và `public-images` công khai, đường dẫn `stalls/{stallId}/banner/{uuid}.webp` (+ `_s`): Task 3, 4.
  - §6 `POST /api/uploads` + `confirm` với `kind: 'banner'` (đặt pending), `GET /api/admin/banners` có signed URL 10 phút, `approve` (chép sang `public-images`, đặt `banner_path`, xóa bản chờ), `reject { reason }`, mọi thao tác ghi làm catalog đổi đều tăng `version` và nạp lại catalog: Task 2, 4, 5 (khác spec: gửi/hủy/từ chối không tăng `version`).
  - §6 giới hạn tốc độ: banner dùng chung `/api/uploads` (30 lần/phút) và giới hạn ghi (60 lần/phút) của router người bán.
  - §7 tấm phẳng trên vách sau, dùng ảnh `_s`, chỉ tải trong 40 m, tối đa 8, `dispose()` khi ra khỏi tầm hoặc bị thay, tối đa khoảng 8 draw call: Task 10, 11, 12.
  - §9 phần Banner ở `/seller/` (ảnh hiện tại, chờ duyệt, lý do từ chối), luồng upload banner 2:1 cắt giữa 1600/400, dọn file mồ côi: Task 6, 7, 8.
  - §9 tab Duyệt banner ở `/admin/`: Task 9.
  - §10 kiểm tra quyền sở hữu đường dẫn ảnh khi confirm: `isOwnBannerPath` ở Task 3, 4.
  - §11 kiểm tra trình duyệt "banner bị giải phóng khi đi xa (`renderer.info`)", FPS: Task 14 Step 5–6.
- **Chạy đua đã xử lý:**
  - Người bán gửi bản mới trong lúc admin đang xem bản cũ: admin gửi kèm `path`, server so trong transaction có khóa dòng sạp → 409. Có test cho cả hai thời điểm: trước khi chép và giữa lúc chép.
  - Hai admin cùng duyệt: một người được, người kia 409, và file `public-images` không bị người thua xóa. Có test.
  - Chép bị lỗi mạng: bản chép dở chỉ bị xóa khi chắc chắn không còn ai dùng hoặc duyệt nó được nữa. Nếu không, job dọn ảnh xóa sau 24 giờ.
  - Supabase `copy` không chép đè: `copyToPublic` bỏ qua khi file đích đã có.
  - Confirm hai lần cùng `path` (mạng chập chờn): lần sau không đổi gì.
  - File được xóa sau khi DB ghi xong; file banner cũ bị xóa **sau** khi đã nạp lại catalog, để người trong chợ không tải một file vừa bị xóa.
- **Phía 3D:**
  - Test logic thuần (node): vị trí tấm bảng khớp số đo mái; lọc 40 m và giữ tới 44 m; ưu tiên banner đang hiện; tối đa 8; bỏ qua ảnh đang chờ thử lại; so khác.
  - Test `BannerManager` với loader giả: tối đa 8 mesh; dispose khi đi xa; giới hạn 2 lần/giây; ảnh lỗi không bị tải lại trong 60 s; texture về muộn thì dispose ngay; catalog dựng lại thì giữ banner không đổi; `dispose()`.
  - Mesh banner nằm ngoài `market.root`, nên `disposeMarket` không giải phóng hai lần và không làm mất banner đang hiện khi chợ được dựng lại.
- **An toàn:**
  - Khóa service role chỉ ở server; client chỉ nhận signed URL hạn 10 phút (bucket riêng tư) và URL công khai.
  - Lý do từ chối (do admin nhập) và tên sạp hiện qua htm, không có `innerHTML` (Task 8 Step 5, Task 9 Step 3, Task 14 Step 2).
  - Người bán chỉ confirm được đường dẫn trong thư mục banner của sạp mình. Admin chỉ duyệt được đường dẫn thuộc sạp trong URL.
  - Texture tải với `crossOrigin = "anonymous"`.
- **Rà placeholder:** không có TBD. Mọi đoạn sửa đều neo vào dòng code đang có trên `main` sau khi bước 5 merge (xem "Giả định về bước 5").
- **Tên dùng nhất quán:**
  - Shared: `BANNER_RATIO`, `BANNER_REASON_MAX`, `BANNER_PREVIEW_TTL_S`, `SellerBanner`, `BannerTarget`, `UploadRequest`, `AdminBanner`.
  - Server: `createSignedUrls`, `bannerDir`, `newBannerPath`, `isOwnBannerPath`, `parseUploadRequest`, `parseUploadConfirmRequest`, `parseBannerPath`, `parseBannerReject`, `bannerStatusOf`, `bannerView`, `getSellerBanner`, `createBannerUpload`, `confirmBanner`, `cancelPendingBanner`, `removeBanner`, `approveBanner`, `rejectBanner`, `listPendingBanners`, `dropBannerFiles`, `sellerBannerRoutes`, `adminBannerRoutes`, `referencedPending`, `BucketSweep`.
  - Client: `centerCrop`, `bannerPlan`, `resizeBanner`, `uploadBanner`, `BannerTab`, `BannersTab`, `BANNER_W`, `BANNER_H`, `ROOF_BACK_Y`, `BANNER_BACK`, `BANNER_Y`, `BANNER_CHOOSE`, `bannerSpots`, `chooseBanners`, `diffBanners`, `BannerManager`, `window.__banners`.
- **Rủi ro còn lại:**
  - **CORS của Supabase Storage:** texture WebGL cần header `Access-Control-Allow-Origin` trên URL công khai. Supabase có trả header này, nhưng chỉ kiểm chứng được ở Task 14 Step 12 với Storage thật. Nếu thiếu, banner im lặng không hiện (không vỡ chợ) và console có lỗi CORS.
  - **Hình dáng tấm bảng** chỉ được kiểm bằng ảnh chụp ở Task 14 Step 5. Nếu nhìn lơ lửng hoặc bị che ở góc nào đó, chỉnh `BANNER_BACK`/`BANNER_Y` (test khóa số đo mái, không khóa vị trí đẹp).
  - **Số đo mái lặp lại** trong `bannerLayout.ts` (3.3, 0.2, `STALL_D + 0.8`), không import từ `scene.ts`, để không phải sửa `scene.ts` cùng lúc với bước 5. Nếu sau này sửa mái trong `scene.ts`, phải sửa cả hai chỗ; test `ROOF_BACK_Y ≈ 3.697` nhắc chuyện này.
  - **Sạp đổi người bán** (admin gán email khác): banner cũ vẫn ở lại sạp và người bán mới thấy nó. Spec không nói gì; người bán mới tự gỡ được. Có thể thêm "đổi người bán thì xóa banner" sau.
  - **Kiểm duyệt nội dung** hoàn toàn thủ công. Không có giới hạn số lần gửi lại ngoài giới hạn 30 lần upload/phút.
  - **Link xem trước hết hạn** sau 10 phút: trang admin để lâu thì ảnh không tải được (ảnh đã tải rồi vẫn hiện). Có nút Tải lại và dòng nhắc.
  - **Trang người bán và admin chỉ thử được trên trình duyệt khi có Supabase thật** (cần đăng nhập Google). Luồng API được test kỹ bằng HTTP test; giao diện cần người dùng thử theo Task 14 Step 12.
  - **Merge:** xem "Phối hợp với nhánh đơn hàng". Xung đột chỉ ở `admin.ts` (một dòng gắn route), `admin/app.ts` (`type Tab`, `TABS`, `case`) và có thể `seller/app.ts`.
