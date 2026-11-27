# Thiết kế: hệ thống sạp hàng tương tác

Ngày: 27/11/2026 · Trạng thái: chờ duyệt

## 1. Mục tiêu

1. **Admin** tạo và sửa sạp (ô, tên sạp, màu mái, người bán), quản lý vai trò người dùng, duyệt banner quảng cáo, chỉnh AOI.
2. **Người bán** quản lý sạp của mình: sản phẩm (tên, giá, mô tả, loại, ảnh), ảnh menu, banner, trang phục.
3. **Người bán trong chợ 3D:** ngồi trong sạp, đứng dậy đi lại và chat như mọi người. Khi offline vẫn hiện đang ngồi trong sạp.
4. **Người mua:** click bảng menu để xem menu, click sản phẩm để mở popup. Click món bày trên quầy để mở popup sản phẩm đó. Nút "Mua" đặt hàng và thanh toán bằng VietQR (xem 2026-11-28-orders-payment-design.md).
5. **Đăng nhập Google** cho mọi người. Admin thấy nút **Admin**, người bán thấy nút **Quản lý sạp**, người dùng thường không thấy hai nút này. **Bắt buộc đăng nhập Google mới vào được chợ.** Tên trên đầu nhân vật mặc định là tên Google, người dùng đổi được (lần đầu vào chợ được hỏi có muốn đổi không); tên và trang phục lưu trong DB nên đi theo tài khoản. Chỉ khi server chưa cấu hình Supabase, hoặc chạy bot load test với `ALLOW_GUESTS=1`, thì mới có khách không đăng nhập.

**Ngoài phạm vi:** nhiều người bán cho một sạp; người bán tự đổi tên sạp; trình kéo thả vị trí sạp tự do; loại sản phẩm do admin tự định nghĩa.

## 2. Các quyết định đã chốt

| Vấn đề | Quyết định | Lý do |
|---|---|---|
| Lưu dữ liệu và ảnh | **Supabase**: Postgres + Storage | Render Free mất dữ liệu trên đĩa mỗi lần khởi động lại. Ảnh được phục vụ qua CDN Supabase, không tốn băng thông Render. |
| Kiến trúc | **Server Colyseus/Express hiện tại làm luôn API.** Ảnh upload thẳng từ trình duyệt lên Supabase qua signed URL. | Chỉ một service trên Render (750 giờ free/tháng). Khóa service-role không bao giờ xuống trình duyệt. Không dùng RLS. |
| Đăng nhập | **Google OAuth qua Supabase Auth.** Server kiểm tra JWT. | Mọi người sau này đều đăng nhập bằng Google, nên không làm hệ thống mật khẩu riêng để rồi bỏ. |
| Phân quyền | Bảng `users` có `role`: `user`, `seller` hoặc `admin`. Admin đầu tiên lấy từ `ADMIN_EMAILS`. | Một mô hình dùng cho tất cả mọi người. |
| Vị trí sạp | Các ô cố định A01, B01, A02… hai bên lối đi. Thiếu ô thì dãy tự dài ra; ô trống hiện sạp "Cho thuê". | Gọn, không chồng lấn, giữ được InstancedMesh, `BOUNDS` vẫn là hình chữ nhật. |
| Quan hệ sạp – người bán | 1 – 1 | Đơn giản. Sau này có thể thêm nhân viên. |
| Banner quảng cáo | Người bán upload, **admin duyệt** rồi mới hiện | Người bán chủ động, admin kiểm soát được nội dung. |
| Loại sản phẩm | Danh sách cố định trong code | Mỗi loại cần một mô hình 3D để bày trên quầy. |
| UI trang quản lý | Preact cho riêng `/admin` và `/seller`. Cảnh 3D vẫn dùng Three.js thuần, popup trong chợ dùng DOM thuần. | Hai trang này nặng về form và danh sách. Cảnh 3D giữ nguyên cách đang làm. |
| Ngồi vào sạp | Nút/phím E đặt nhân vật lên ghế sau quầy. **Không** mở rộng vùng đi lại. | Không cần thêm xử lý va chạm với quầy, cột, kệ. |

## 3. Kiến trúc

```
Trình duyệt (chợ 3D, /admin, /seller)
  │  supabase-js: chỉ dùng để đăng nhập Google → access token (JWT)
  │
  ├── HTTPS /api/*  (Authorization: Bearer <JWT>) ──►  Server Node (Render)
  │                                                     ├─ Express: API, kiểm tra JWT (JWKS), phân quyền
  │                                                     ├─ Colyseus MarketRoom: vị trí, chat, presence
  │                                                     ├─ Catalog cache trong RAM
  │                                                     └─ postgres (DATABASE_URL) + Storage API (service role)
  ├── WebSocket (join kèm JWT nếu có) ──────────────►  MarketRoom.onAuth
  │
  └── PUT ảnh qua signed URL, GET ảnh qua CDN ──────►  Supabase Storage
```

### Các module phía server (mỗi file một việc)

| File | Việc |
|---|---|
| `server/db/index.ts` | Kết nối Postgres (`postgres` driver), chạy migration SQL trong `server/db/migrations/*.sql` khi khởi động |
| `server/auth.ts` | Kiểm tra JWT Supabase qua JWKS (`jose`), tìm hoặc tạo `users`, nối email với sạp đã gán trước; middleware `requireUser`, `requireRole` |
| `server/imageStore.ts` | Interface `ImageStore` (tạo signed upload URL, kiểm tra file, chép, xóa). Có bản Supabase và bản giả để test. |
| `server/catalog.ts` | Đọc và cache catalog, tăng `version` của sạp khi có thay đổi, báo cho room |
| `server/api/public.ts` | `/api/config`, `/api/me`, `/api/stalls`, `/api/stalls/:id` |
| `server/api/admin.ts` | Sạp, người dùng, duyệt banner, AOI. Thay thế `server/admin.ts` hiện tại (bỏ `ADMIN_TOKEN`). |
| `server/api/seller.ts` | Sạp của tôi, sản phẩm, menu, banner, upload |
| `server/validate.ts` | Kiểm tra dữ liệu đầu vào (dùng chung cho các API) |
| `server/MarketRoom.ts` | Thêm `onAuth`, `stall`/`pose` của Player, `presence`, message `sit`/`stand` |
| `shared/catalog.ts` | Kiểu dữ liệu catalog dùng chung, danh sách `CATEGORIES`, công thức ô → vị trí |

### Biến môi trường

| Tên | Dùng ở | Ghi chú |
|---|---|---|
| `DATABASE_URL` | server | Chuỗi kết nối Postgres của Supabase (pooler, chế độ session) |
| `SUPABASE_URL` | server, trả cho client qua `/api/config` | |
| `SUPABASE_ANON_KEY` | server, trả cho client qua `/api/config` | Khóa công khai, chỉ dùng để đăng nhập |
| `SUPABASE_SERVICE_ROLE_KEY` | chỉ server | Dùng cho Storage. **Không bao giờ gửi xuống client.** |
| `ADMIN_EMAILS` | server | Danh sách email admin ban đầu, cách nhau bằng dấu phẩy |
| `ALLOW_GUESTS` | server | `1` = cho khách không token vào chợ dù đã cấu hình Supabase. **Chỉ dùng khi chạy bot load test**, không bao giờ đặt trên Render |
| `AOI_ENABLED`, `AOI_MAX`, `AOI_RADIUS` | server | Giữ nguyên như hiện tại |

Google Client ID và Client Secret được **nhập trong Supabase Dashboard** (Authentication → Providers → Google), không đặt trong server hay repo. Redirect URI cấu hình trên Google Cloud là `https://<project>.supabase.co/auth/v1/callback`.

## 4. Dữ liệu (Postgres)

```sql
create table users (
  id            uuid primary key,              -- = auth.users.id của Supabase
  email         text not null unique,
  display_name  text not null,
  look          jsonb,                          -- trang phục, kiểm tra bằng sanitizeLook
  role          text not null default 'user' check (role in ('user','seller','admin')),
  disabled      boolean not null default false,
  name_confirmed boolean not null default false, -- migration 004: false = lần đầu vào chợ hỏi có đổi tên Google không
  created_at    timestamptz not null default now()
);

create table stalls (
  id                   serial primary key,
  slot                 int not null unique,     -- 0=A01, 1=B01, 2=A02, 3=B02…
  name                 text not null,
  awning_color         int not null,            -- chỉ số vào AWNING_COLORS
  seller_id            uuid references users(id),
  seller_email         text,                    -- gán trước khi người bán đăng nhập lần đầu
  menu_paths           text[] not null default '{}',
  banner_path          text,                    -- banner đã duyệt (bucket công khai)
  banner_pending_path  text,                    -- chờ duyệt (bucket riêng tư)
  banner_status        text not null default 'none' check (banner_status in ('none','pending','approved','rejected')),
  banner_reject_reason text,
  version              int not null default 1,  -- tăng mỗi lần đổi, client dùng để biết cần tải lại
  deleted_at           timestamptz,             -- gỡ sạp = xóa mềm, ô trở lại "Cho thuê"
  created_at           timestamptz not null default now()
);
create unique index stalls_one_per_seller on stalls(seller_id) where deleted_at is null;

create table products (
  id           serial primary key,
  stall_id     int not null references stalls(id),
  name         text not null,
  price        int not null check (price >= 0), -- VND
  description  text not null default '',
  category     text not null,                   -- khóa trong CATEGORIES
  image_paths  text[] not null default '{}',    -- tối đa 10, phần tử đầu là ảnh chính
  on_counter   boolean not null default false,  -- tối đa 5 mỗi sạp, kiểm tra trong API
  sort_order   int not null default 0,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index products_stall on products(stall_id) where deleted_at is null;
```

- Một ảnh được lưu thành hai file cùng tên gốc: `<uuid>.webp` (1600 px) và `<uuid>_s.webp` (400 px). Trong DB chỉ lưu đường dẫn gốc.
- Đường dẫn trong Storage: `stalls/{stallId}/products/{productId}/{uuid}.webp`, `stalls/{stallId}/menu/{uuid}.webp`, `stalls/{stallId}/banner/{uuid}.webp`.
- Bucket `public-images` (đọc công khai) chứa ảnh sản phẩm, ảnh menu và banner đã duyệt. Bucket `pending` (riêng tư) chứa banner chờ duyệt. Cả hai bucket đặt `file_size_limit` 2 MB và `allowed_mime_types` gồm `image/webp`, `image/jpeg`, `image/png`.

### Loại sản phẩm (`shared/catalog.ts`)

`phone` Điện thoại · `headphones` Tai nghe · `laptop` Laptop · `food` Đồ ăn · `drink` Đồ uống · `toy` Đồ chơi · `clothing` Quần áo · `other` Khác.

Mỗi loại có một mô hình low-poly và được vẽ bằng một InstancedMesh riêng. `other` dùng hình hộp quà.

### Ô sạp → vị trí

- `side = slot % 2 === 0 ? -1 : 1` (A là bên trái, B là bên phải).
- `row = floor(slot / 2)`.
- `x = side * STALL_OFFSET_X`, `z = row * STALL_SPACING`.
- Mã ô: `A`/`B` + `row + 1`, thêm số 0 phía trước cho đủ 2 chữ số.
- Số hàng = `max(12, floor(maxSlot / 2) + 1)`. `BOUNDS.maxZ` tính theo số hàng.
- Server và client dùng chung công thức này.

## 5. Đăng nhập và phân quyền

1. Client gọi `GET /api/config` để lấy `SUPABASE_URL` và `SUPABASE_ANON_KEY`, rồi tạo supabase-js client.
2. Nút **"Đăng nhập Google"** gọi `signInWithOAuth({ provider: 'google', redirectTo: <trang hiện tại> })`.
3. Mỗi request `/api/*` gửi `Authorization: Bearer <access_token>`. supabase-js tự làm mới token.
4. Server kiểm tra chữ ký JWT bằng JWKS tại `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (dùng `jose`, có cache), kiểm tra `exp`, rồi lấy `sub` và `email`.
5. **Lần đầu gặp một `sub`:** server tạo `users`. Nếu email nằm trong `ADMIN_EMAILS` thì `role = 'admin'`. Nếu có sạp chưa bị gỡ với `seller_email` bằng email này và chưa có `seller_id`, server gán `seller_id` cho sạp và đặt `role = 'seller'` (trừ khi người này đã là admin).
6. `GET /api/me` trả về `{ id, email, displayName, role, stallId, look, nameConfirmed }`. Chợ 3D dùng kết quả này để hiện nút **Admin** (với admin) hoặc **Quản lý sạp** (với người bán có sạp).
7. Tài khoản `disabled` bị từ chối ở mọi API cần đăng nhập và khi vào phòng với tư cách người bán.
8. Chống CSRF: API chỉ nhận token qua header `Authorization`, không dùng cookie, nên không bị CSRF.
9. **Admin gán hoặc đổi email người bán của sạp:**
   - Nếu email đó đã có tài khoản, server gán `seller_id` ngay.
   - Nếu chưa có, server để `seller_id = null` và chờ người đó đăng nhập lần đầu (bước 5).
   - Người bán cũ bị bỏ khỏi sạp thì được đặt lại `role = 'user'`, trừ khi họ là admin. Kết nối trong chợ của họ bị ngắt, và khi vào lại họ là người dùng thường (không còn sạp).
   - Gán một email đang là người bán của sạp khác thì trả `409`.
10. Một admin cũng có thể làm người bán. Nút hiện theo quyền thực tế: là admin thì thấy nút Admin, có sạp thì thấy nút Quản lý sạp.

Vào phòng Colyseus: client luôn gửi `options.token` (lấy mới mỗi lần vào/vào lại). `MarketRoom.onAuth` gọi `authorizeJoin` (`server/joinAuth.ts`):
- Chưa cấu hình Supabase, hoặc `ALLOW_GUESTS=1` và không có token → vào như khách (tên tự nhập, trang phục localStorage).
- Thiếu token → từ chối "Cần đăng nhập Google để vào chợ"; token sai → "Phiên đăng nhập không hợp lệ…"; tài khoản `disabled` → "Tài khoản đã bị khóa". Các lỗi này là `ServerError` mã `4401`: client hiện lại nút đăng nhập, không thử lại.
- JWKS/mạng lỗi → mã `4503` "Không kiểm tra được đăng nhập, thử lại sau": client thử lại như khi server đang khởi động.
- Token đúng → `client.auth = { userId, name, look, role, stallId }`; `onJoin` dùng `display_name` và `look` trong DB, bỏ qua `options.name`.

Token chỉ được kiểm tra lúc vào phòng; hết hạn trong lúc đang chơi không ảnh hưởng. Room không ghi DB: đổi tên/trang phục đi qua `PATCH /api/me`, tên mới hiện từ lần vào chợ sau.

## 6. API

Mọi body và response đều là JSON. Khi có lỗi, server trả `{ error: string }` kèm mã 400, 401, 403, 404, 409 hoặc 429.

**Công khai**
- `GET /api/config` → `{ supabaseUrl, supabaseAnonKey, imageBaseUrl }`
- `GET /api/stalls` → catalog nhẹ: `{ rows, stalls: [{ id, slot, name, awningColor, seller: { name, look } | null, bannerUrl, counter: [{ productId, category }], version }] }`. Có `ETag`.
- `GET /api/stalls/:id` → `{ ...stall, menu: [url], products: [{ id, name, price, description, category, images: [url] }] }`. Có `ETag`.

**Người dùng đã đăng nhập**
- `GET /api/me`
- `PATCH /api/me` → `{ displayName?, look?, confirmName? }` → trả `MeView` mới. `displayName` gom khoảng trắng, 1–24 ký tự; đổi tên hoặc `confirmName: true` (giữ tên Google) đặt `name_confirmed = true`. `look` kiểm tra bằng `sanitizeLook`. Người bán đổi tên thì catalog được nạp lại.

**Người bán** (`role` là `seller` hoặc `admin`, và có sạp)
- `GET /api/seller/stall` → sạp, sản phẩm, trạng thái banner
- `POST /api/seller/products` · `PATCH /api/seller/products/:id` · `DELETE /api/seller/products/:id`
- `PUT /api/seller/products/order` → `{ ids: number[] }`
- `PUT /api/seller/menu` → `{ paths: string[] }` (thứ tự mới, hoặc bớt ảnh)
- `POST /api/uploads` → `{ kind: 'product' | 'menu' | 'banner', productId? }` → `{ path, uploadUrl, thumbUploadUrl }`
- `POST /api/uploads/confirm` → `{ kind, productId?, path }`. Server kiểm tra hai file tồn tại và ≤ 2 MB, rồi ghi vào DB. Với banner thì đặt `pending`.

**Admin**
- `GET /api/admin/stalls` · `POST /api/admin/stalls` `{ slot?, name, awningColor, sellerEmail? }` (không có `slot` thì lấy ô trống nhỏ nhất) · `PATCH /api/admin/stalls/:id` · `DELETE /api/admin/stalls/:id` (xóa mềm)
- `GET /api/admin/users?q=` · `PATCH /api/admin/users/:id` `{ role?, disabled? }` (admin không tự hạ quyền hay khóa chính mình)
- `GET /api/admin/banners` → các banner `pending`, kèm signed URL để xem trước (hạn 10 phút)
- `POST /api/admin/banners/:stallId/approve` → chép sang `public-images`, đặt `banner_path`, xóa bản pending
- `POST /api/admin/banners/:stallId/reject` `{ reason }`
- `GET/POST /api/admin/aoi` → như trang AOI hiện tại

Mọi thao tác ghi đều tăng `stalls.version`, cập nhật catalog cache và gửi `catalog { stallId, version }` vào room.

**Giới hạn tốc độ** (theo user id, giữ trong RAM): `/api/uploads` 30 lần/phút, các API ghi khác 60 lần/phút.

## 7. Trong chợ 3D

### Dựng sạp theo dữ liệu
- `scene.ts` nhận catalog thay vì đọc hằng số `STALLS`. Các ô không có sạp vẫn dựng khung sạp, mái màu xám nhạt, biển "Cho thuê", không có hàng.
- Biển tên dùng texture atlas, dựng lại khi catalog đổi. Atlas mở rộng theo số ô.
- Khi một sạp đổi (`catalog` message): tải lại `GET /api/stalls`; ETag giúp tránh tải lại khi không có gì đổi. Sau đó chỉ cập nhật ma trận instance của đồ trên quầy và ô atlas của sạp đó; không dựng lại toàn bộ cảnh.

### Đồ trên quầy và bảng menu
- Mỗi sạp có tối đa 5 vị trí trên quầy. Món `on_counter` được bày theo `sort_order`, mỗi món là một instance trong mesh của loại đó.
- Bảng menu là một bảng đen dựng ở góc quầy phía lối đi. Tất cả bảng menu dùng chung một InstancedMesh.

### Chọn bằng chuột hoặc chạm
- Mỗi sạp có danh sách hộp va chạm (`THREE.Box3`): một hộp cho bảng menu và một hộp cho mỗi món trên quầy.
- Khi chuột di chuyển hoặc chạm, client chỉ raycast vào hộp của các sạp cách người chơi ≤ 8 m.
- Khi rê chuột lên vật chọn được: `cursor: pointer` và vật đó sáng lên (đổi màu instance). Trên điện thoại, chạm vào là chọn.

### Popup
- **Menu:** ảnh menu (vuốt, bấm để phóng to) và danh sách sản phẩm theo loại (ảnh nhỏ, tên, giá). Click sản phẩm mở popup sản phẩm.
- **Sản phẩm:** thư viện ảnh (dùng ảnh 400 px rồi chuyển sang 1600 px khi phóng to), tên, giá định dạng `vi-VN`, mô tả (chỉ hiện dạng text), nút ‹ › để xem sản phẩm khác của sạp, "Còn N" cùng nút **Thêm vào giỏ** / **Mua ngay** (bước 7).
- Popup viết bằng DOM thuần trong `client/src/stallPopup.ts`. Esc hoặc click nền để đóng. Phím di chuyển và phím chat bị khóa khi popup mở.
- Dữ liệu `GET /api/stalls/:id` chỉ tải khi click lần đầu, cache theo `version`.

### Banner
- Banner là một tấm phẳng trên vách sau của sạp, dùng ảnh `_s` (400 px).
- Chỉ tải banner cho sạp cách ≤ 40 m, tối đa 8 banner cùng lúc. Banner ra khỏi tầm hoặc bị thay thì gọi `dispose()` texture.
- Mỗi banner là một mesh riêng, nên thêm tối đa khoảng 8 draw call.

### Nút trên HUD
- Thẻ "Vào chợ" (bắt buộc đăng nhập): "Đang kiểm tra đăng nhập…" (tối đa 8 giây) → chưa đăng nhập: nút "Đăng nhập Google"; đăng nhập lần đầu (`nameConfirmed = false`): ô tên điền sẵn tên Google, "Tên hiển thị trong chợ (có thể đổi)", nút "Vào chợ"; đã xác nhận: vào thẳng.
- Đã đăng nhập: tên người dùng (bấm để đổi tên, áp dụng từ lần vào chợ sau) và nút "Đăng xuất" (tải lại trang). Nút **Admin** (mở `/admin`) và **Quản lý sạp** (mở `/seller`) hiện theo `GET /api/me`.
- Người đã đăng nhập dùng `display_name` và `look` trong DB; đổi trang phục thì lưu thêm qua `PATCH /api/me`. Khách (chỉ khi chưa cấu hình Supabase) vẫn dùng localStorage như trước.

## 8. Người bán trong chợ

### Schema
```ts
Player   += stall: t.int16()  // -1 = khách
            pose:  t.uint8()  // 0 = đứng/đi, 1 = ngồi
MarketState += presence: t.map("uint8")   // key = stallId (string); 0 offline, 1 đang dạo, 2 đang ngồi
```
`presence` không đánh dấu `.view()`, nên mọi người đều nhận được. Mỗi sạp chỉ vài byte và chỉ đổi khi người bán vào, ra, ngồi hoặc đứng.

### Ngồi và đứng
- Người bán đứng cách điểm giữa mép trước quầy sạp mình ≤ 3 m thì HUD hiện nút **"Ngồi vào sạp (E)"**.
- Client gửi `sit`. Server kiểm tra `client.stallId` có khớp sạp không và khoảng cách có ≤ 3.5 m không. Nếu hợp lệ, server đặt vị trí là ghế (giữa quầy và kệ sau, quay mặt ra lối đi), `pose = 1`, `presence = 2`, rồi gửi `correct` để client đặt nhân vật.
- Khi đang ngồi, server bỏ qua message `move`. Client gửi `stand` khi người chơi bấm phím di chuyển. Server đặt nhân vật ở mép lối đi ngay trước sạp, tức điểm gần nhất **bên trong `BOUNDS`** (`x = side * BOUNDS.maxX`, cùng `z` với sạp). Sau đó đặt `pose = 0`, `presence = 1`.
- Ghế nằm ngoài `BOUNDS`. Kiểm tra biên và tốc độ được bỏ qua cho đúng hai bước chuyển này, và chỉ server được đặt vị trí ghế. Sau khi đứng dậy, nhân vật đã ở trong `BOUNDS` nên kiểm tra di chuyển lại hoạt động bình thường.

### Hiển thị theo `presence`
| presence | Người khác thấy |
|---|---|
| 0 hoặc không có | Người bán ngồi tĩnh trong sạp (lấy `seller.look` từ catalog), nhãn tên mờ kèm "(vắng)" |
| 1 | Ghế trống và bảng nhỏ "Chủ sạp đang dạo chợ" |
| 2 | Nếu Player của người bán nằm trong AOI: nhân vật thật ở tư thế ngồi. Nếu không: vẽ người ngồi tĩnh như trường hợp 0 nhưng không có "(vắng)". |

- Người ngồi tĩnh là avatar bình thường trong `AvatarSystem`, chỉ không nhận dữ liệu mạng. Người ngồi tĩnh ở sạp xa hơn 105 m bị ẩn, theo cùng quy tắc với nhân vật khác.
- Tư thế ngồi thêm vào `avatars.ts`: đùi xoay 90°, cẳng chân thẳng đứng, thân hạ thấp. Chỉ đổi ma trận, không thêm mesh.
- Nhãn trên đầu người bán: tên kèm "· Chủ sạp".
- Một người bán vào phòng lần thứ hai (tab khác) thì server ngắt kết nối cũ.
- Ngồi, đứng và đổi `presence` không ảnh hưởng chat; chat vẫn lọc theo bán kính 14 m.

## 9. Trang quản lý

Hai trang `client/admin.html` và `client/seller.html` được build bằng Vite multi-page cùng `client/index.html`. Mỗi trang là một ứng dụng Preact nhỏ trong `client/src/admin/` và `client/src/seller/`. Hai trang dùng chung `client/src/api.ts` (gọi API kèm token) và `client/src/auth.ts` (supabase-js). Chưa đăng nhập hoặc không đủ quyền thì trang hiện nút đăng nhập hoặc báo "Không có quyền".

**/admin:** các tab Sạp · Người dùng · Duyệt banner · Cài đặt (AOI). Nội dung như mục 6.

**/seller:**
- Sạp của tôi (tên, ô, nút "Vào chợ").
- Sản phẩm: danh sách kéo thả để sắp xếp. Form gồm tên ≤ 80 ký tự, giá, mô tả ≤ 2000 ký tự, loại, ảnh (≤ 10, kéo thả để đổi thứ tự, xóa), và ô "Bày trên quầy". Ô này bị khóa khi đã có 5 món bày.
- Menu (≤ 5 ảnh).
- Banner: ảnh hiện tại, ảnh chờ duyệt, lý do từ chối nếu có.
- Trang phục: dùng lại `customizer.ts`, lưu qua `PATCH /api/me`.

### Luồng upload
1. Trình duyệt dùng `createImageBitmap` và canvas để xuất WebP chất lượng 0.82, cạnh dài 1600 px và 400 px. Banner dùng 1600 px và 400 px, tỉ lệ 2:1, cắt giữa.
2. `POST /api/uploads` → nhận hai signed upload URL.
3. `PUT` hai file lên Storage. Ảnh đang upload hiện tiến độ; nếu lỗi thì có nút thử lại cho riêng ảnh đó.
4. `POST /api/uploads/confirm` → server kiểm tra rồi ghi vào DB.

**Dọn file mồ côi:** mỗi 24 giờ (và một lần lúc khởi động), server liệt kê file trong Storage cũ hơn 24 giờ mà DB không tham chiếu tới, rồi xóa. Khi xóa sản phẩm, xóa ảnh menu hoặc thay banner, server xóa luôn file tương ứng.

## 10. Xử lý lỗi

- **Catalog:** server đọc DB lúc khởi động và sau mỗi lần ghi, rồi phục vụ từ RAM. Nếu DB lỗi lúc khởi động, server vẫn chạy với catalog rỗng (tất cả ô hiện "Cho thuê") và thử lại mỗi 30 giây.
- **Client:** lưu catalog gần nhất vào localStorage (bọc try/catch). Nếu `/api/stalls` lỗi thì dùng bản lưu đó. Nếu popup không tải được dữ liệu thì hiện "Không tải được, thử lại".
- Đi lại, chat và AOI không phụ thuộc DB.
- **Đăng nhập lỗi hoặc hết phiên:** API trả 401, trang quản lý chuyển về nút đăng nhập. Chợ 3D: phiên đang chơi không bị ngắt; khi vào lại mà token hỏng thì server từ chối (4401) và client hiện lại nút đăng nhập.
- **Kiểm tra dữ liệu ở server** cho mọi trường (độ dài, số nguyên, loại sản phẩm hợp lệ, tối đa 5 món trên quầy, ≤ 10 ảnh mỗi sản phẩm, ≤ 5 ảnh menu, quyền sở hữu sạp). Đường dẫn ảnh gửi lên trong `confirm` phải khớp tiền tố của sạp người gửi.
- **Supabase Free tạm dừng project sau 7 ngày không có truy cập:** `/healthz` chạy `select 1`, nên dịch vụ ping server cũng giữ DB hoạt động.

## 11. Kiểm thử

- **Unit test (vitest, thêm mới):** `validate.ts`, công thức ô → vị trí và mã ô, quy tắc tối đa 5 món trên quầy và giới hạn số ảnh, phân quyền (`requireRole`), luồng nối `seller_email` khi đăng nhập lần đầu.
- **Test API:** Postgres thật trong Docker (`postgres:16`), migration chạy trước test. `ImageStore` dùng bản giả. JWT được ký bằng khóa test và server đọc JWKS giả.
- **Bot:** thêm tùy chọn `--sellers N` để N bot vào với tư cách người bán và ngồi trong sạp. Tiêu chí: băng thông mỗi người không tăng quá 5% so với khi không có người bán.
- **Trình duyệt (Chrome DevTools):**
  - Click bảng menu và món trên quầy, popup mở đúng sản phẩm.
  - Ba trạng thái người bán (offline, đang dạo, đang ngồi) hiện đúng.
  - Banner bị giải phóng khi đi xa (xem số texture trong `renderer.info`).
  - Vẫn đạt 60 FPS với 100 người và 24 sạp có hàng.

## 12. Thứ tự triển khai

Mỗi bước chạy được và demo được, không phụ thuộc các bước sau.

1. **Nền:** Supabase (migration, bucket), `auth.ts`, `/api/config`, `/api/me`, `/api/stalls`. Chợ dựng sạp từ catalog. Nút đăng nhập Google trên HUD.
2. **Admin:** trang `/admin` với tab Sạp, Người dùng và AOI. Bỏ `ADMIN_TOKEN`.
3. **Người bán:** trang `/seller` với sản phẩm, upload ảnh, menu, trang phục.
4. **Người mua:** đồ trên quầy theo loại, bảng menu, chọn bằng chuột/chạm, các popup.
5. **Người bán trong chợ:** `onAuth`, `stall`/`pose`/`presence`, ngồi và đứng, người ngồi tĩnh.
6. **Banner:** upload, duyệt, hiển thị trong chợ có giới hạn số lượng.
7. **Mua hàng:** giữ kho, VietQR, người bán xác nhận, doanh thu. Spec riêng: 2026-11-28-orders-payment-design.md. Chỉ cần bước 3 và 4. Phần A (server, admin, giỏ hàng và màn hình QR trong chợ) đã xong; Phần B (tab người bán, nút Mua trong popup) chờ bước 3–4.

## 13. Việc bạn cần làm (khi tới bước 1)

1. Tạo project Supabase ở region Singapore. Gửi `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` và `DATABASE_URL` qua biến môi trường. Không dán các khóa này vào chat và không commit vào repo.
2. Trên Google Cloud Console, tạo OAuth Client loại Web. Authorized redirect URI là `https://<project>.supabase.co/auth/v1/callback`.
3. Trong Supabase → Authentication → Providers → Google, nhập Client ID và Client Secret. Ở mục URL Configuration, thêm `http://localhost:5173` và domain Render vào Redirect URLs.
4. Đặt `ADMIN_EMAILS` là email Google của bạn.
