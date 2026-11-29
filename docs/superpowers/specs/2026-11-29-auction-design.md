# Đấu giá trong chợ — thiết kế

Ngày: 29/11/2026. Trạng thái: đã duyệt, đã triển khai (sửa của chủ dự án: người đang dẫn được trả đè lên giá của mình; chốt xong hiện người thắng + món tiếp theo kèm giờ; món tự chạy theo giờ hẹn, "Bắt đầu ngay" = đổi giờ bắt đầu).

## Mục tiêu

Chợ tổ chức đấu giá **nội bộ công ty**. Sản phẩm đấu giá là danh sách riêng do admin quản lý (không liên quan hàng của các sạp).
Mỗi lúc một món được đấu, các món tự chạy theo giờ hẹn. Người chơi trả giá ở đâu trong chợ cũng được; ở gần sân khấu thì
thấy màn hình LED chế độ đấu giá, thông báo trong khung chat và thanh trả giá nhanh. Người thắng có món trong Giỏ (badge
"Đấu giá"), thanh toán sau bằng VietQR vào tài khoản công ty; admin theo dõi trạng thái thanh toán.

Không làm: đặt cọc, hạn thanh toán / tự hủy (nội bộ, biết người thắng qua email), phạt bùng hàng, đấu giá tại sạp, đấu giá giảm dần.

## Luật

| | |
|---|---|
| Lần trả đầu | ≥ giá khởi điểm |
| Lần sau | ≥ giá hiện tại + bước giá |
| Trần một lần trả | ≤ giá hiện tại (hoặc khởi điểm) + 100 bước, và ≤ 1.000.000.000 đ — chặn gõ nhầm thừa số 0 |
| Người đang dẫn | **Được** trả đè lên giá của chính mình |
| Cộng giờ | Trả giá khi còn ≤ `extendWindowSec` (mặc định 60 s) → giờ kết thúc **cộng thêm** `extendSec` (mặc định 60 s). Còn 40 s mà có người trả → còn 1:40. Không giới hạn số lần cộng |
| Giá sàn ẩn | Không bao giờ gửi số ra client (kể cả API công khai). Chỉ gửi `reserveMet: true/false` (null nếu món không đặt giá sàn) |
| Chốt | Hết giờ: không ai trả → "Không có người trả giá"; có giá sàn mà chưa đạt → "Chưa đạt giá sàn"; còn lại → người dẫn đầu thắng với giá hiện tại |
| Ai trả giá | Tài khoản đã đăng nhập (khách chỉ xem). Admin cũng được trả giá |

Giờ là **giờ server**. Lần trả đến server sau `ends_at` bị từ chối ("Phiên đã kết thúc") kể cả khi máy người chơi còn thấy 0:01.

## Lịch chạy

- Mỗi món có **giờ bắt đầu hẹn trước** (`startsAt`) và **thời lượng** (`durationSec`). Đến giờ thì tự mở.
- **Bắt đầu ngay** (admin) = đặt `startsAt` = bây giờ.
- Mỗi lúc **chỉ một món đang đấu**. Món tới giờ trong lúc món khác còn đấu (vd. món trước được cộng giờ) thì chờ.
- **Khoảng hiện kết quả:** sau khi một món chốt, món kế tiếp mở sớm nhất sau `resultSec` (mặc định 20 s) để màn hình
  kịp hiện người thắng và món tiếp theo. Giờ mở thực tế = `max(startsAt, lúc món trước chốt + resultSec)`.
- **Nối tiếp tự động** (cài đặt, mặc định tắt): bật thì món chốt xong → món kế tiếp trong danh sách (thứ tự admin xếp)
  được đặt `startsAt` = lúc chốt + `chainGapSec` (mặc định 30 s, ≥ `resultSec`), kể cả khi giờ hẹn của nó muộn hơn.
- Admin xếp thứ tự (↑ ↓). Danh sách "sắp đấu giá" cho người chơi xếp theo giờ mở thực tế, rồi theo thứ tự admin.

## Trạng thái

```
draft ──(đặt giờ / Lên lịch)──▶ scheduled ──(tới giờ)──▶ live ──(hết giờ)──▶ ended
  ▲                                │                       │
  └──────(Về nháp)─────────────────┘                       └──(Hủy phiên)──▶ cancelled
```

- `draft`: chưa hiện cho người chơi; sửa / xóa thoải mái.
- `scheduled`: hiện trong bảng "sắp đấu giá"; vẫn sửa được (trừ khi đã live).
- `live`: chỉ được **Hủy phiên** (lý do ≤ 200 ký tự, hiện cho người chơi). Lượt trả giá giữ lại để tra cứu.
- `ended` + `result`: `sold` | `no_bids` | `reserve_not_met`. Hai kết quả sau có nút **Đấu lại** (tạo bản sao ở `draft`).
- Thanh toán (chỉ khi `sold`): `unpaid` → `claimed` (người thắng bấm "Tôi đã chuyển khoản") → `paid` (admin xác nhận)
  → `delivered` (admin bấm Đã giao). Admin chỉnh được về bất kỳ trạng thái nào (sửa nhầm). Không có hạn.

## Dữ liệu

Migration `009_auctions.sql`:

```sql
create table auction_lots (
  id                 serial primary key,
  title              text not null check (char_length(title) between 1 and 80),
  description        text not null default '' check (char_length(description) <= 1000),
  images             text[] not null default '{}' check (cardinality(images) <= 5),
  start_price        int  not null check (start_price between 0 and 1000000000),
  step               int  not null check (step between 1000 and 100000000),
  reserve_price      int  check (reserve_price between 0 and 1000000000),
  duration_sec       int  not null check (duration_sec between 30 and 86400),
  extend_window_sec  int  not null default 60 check (extend_window_sec between 0 and 600),
  extend_sec         int  not null default 60 check (extend_sec between 0 and 600),
  sort               int  not null default 0,
  status             text not null default 'draft' check (status in ('draft','scheduled','live','ended','cancelled')),
  starts_at          timestamptz,
  started_at         timestamptz,
  ends_at            timestamptz,          -- live: giờ kết thúc hiện tại (đã cộng giờ)
  ended_at           timestamptz,
  current_price      int,
  leader_id          uuid references users(id),
  bid_count          int  not null default 0,
  result             text check (result in ('sold','no_bids','reserve_not_met')),
  cancel_reason      text,
  winner_id          uuid references users(id),
  final_price        int,
  pay_status         text check (pay_status in ('unpaid','claimed','paid','delivered')),
  pay_code           text unique,          -- "DG" || id, nội dung chuyển khoản
  claimed_at         timestamptz,
  paid_at            timestamptz,
  delivered_at       timestamptz,
  pay_updated_by     uuid references users(id),
  created_by         uuid references users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status <> 'scheduled' or starts_at is not null),
  check (status <> 'live' or ends_at is not null)
);
create unique index auction_one_live on auction_lots ((true)) where status = 'live';
create index auction_queue on auction_lots (status, starts_at, sort) where status in ('scheduled','live');
create index auction_won on auction_lots (winner_id, id desc) where winner_id is not null;

create table auction_bids (
  id         bigserial primary key,
  lot_id     int  not null references auction_lots(id) on delete cascade,
  user_id    uuid not null references users(id),
  amount     int  not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index auction_bids_lot on auction_bids (lot_id, id desc);
```

Ảnh: `auction/{uuid}.webp` + `_s.webp` trong bucket `public-images`, cùng luồng upload với ảnh slide sân khấu
(`server/admin/stageImages.ts` → tổng quát hóa thư mục). Job dọn ảnh mồ côi giữ ảnh đang có trong `auction_lots.images`.

Cài đặt mới trong `market_settings` (`SETTING_FIELDS`), cả ba **không công khai**:

- `auctionPayment` (`auction_payment`): `{ bank, account, name } | null` — tài khoản công ty nhận tiền (cùng kiểm tra như
  tài khoản sạp). Chưa đặt thì người thắng thấy "Admin chưa cài tài khoản nhận tiền" thay cho mã QR.
- `auctionChain` (`auction_chain`): `{ enabled: boolean, gapSec: 20–600 }`.
- `auctionResultSec` (`auction_result_sec`): 10–120, mặc định 20.

Luật thuần (không I/O, test đơn vị): `shared/auction.ts` — `minBid`, `maxBid`, `checkBid`, `extendEnd`, `closeResult`,
`effectiveStart`, `parseLotInput`, bước giá gợi ý, định dạng thời gian.

## Server

**Trả giá** — `POST /api/auctions/:id/bids` `{ amount }` (đăng nhập; 20 lần / 10 s mỗi người):
một transaction `select … for update` dòng của món → kiểm tra `live`, `now() < ends_at`, `checkBid` → `insert` lượt trả,
cập nhật `current_price`, `leader_id`, `bid_count`, `ends_at` (cộng giờ nếu trong cửa sổ). Hai người bấm cùng lúc thì người
sau thấy 409 kèm giá tối thiểu mới. Trả về trạng thái công khai mới.

**Bộ lập lịch** — `server/auctions/scheduler.ts`, chạy mỗi giây sau khi migration xong, mỗi bước là một transaction đọc
lại DB (khởi động lại server thì chạy tiếp đúng chỗ, món đã quá giờ thì chốt ngay):

1. Có món `live` và `now() ≥ ends_at` → chốt (`closeResult`), gán `winner_id`, `final_price`, `pay_status = 'unpaid'`,
   `pay_code = 'DG' || id`; nếu bật nối tiếp tự động thì đặt `starts_at` của món kế tiếp.
2. Không có món `live` → món `scheduled` có `effectiveStart ≤ now()` (sớm nhất, rồi theo `sort`) → `live`,
   `started_at = now()`, `ends_at = now() + duration`.

Index `auction_one_live` bảo đảm không bao giờ có hai món cùng live. Giả định một process server (như presence, rate
limit hiện tại); chạy nhiều instance thì cần khóa (`pg_advisory_lock`) — ghi chú lại, chưa làm.

**Thời gian thực** — `world.ts` thêm `onAuctionChanged` / `auctionChanged()` giống catalog. Mỗi lần trả giá, mở, chốt,
hủy, admin sửa danh sách: server dựng **trạng thái công khai** (`AuctionPublic`, memo đến lần đổi sau) và mọi room
`broadcast("auction", state)`. Client mới vào gọi `GET /api/auctions`. Kích thước ~1–2 KB, chỉ gửi khi có đổi.

```ts
interface AuctionPublic {
  live: LotPublic | null;
  upcoming: LotPublic[];        // scheduled, theo giờ mở thực tế, tối đa 10
  lastResult: LotPublic | null; // món vừa chốt / hủy gần nhất (để hiện người thắng)
  resultUntil: string | null;   // ISO: tới lúc này màn hình còn hiện kết quả
}
interface LotPublic {
  id: number; title: string; description: string; images: string[];
  startPrice: number; step: number; durationSec: number; extendWindowSec: number; extendSec: number;
  status: LotStatus; startsAt: string | null; endsAt: string | null;
  currentPrice: number | null; bidCount: number;
  leader: { id: string; name: string } | null;
  reserveMet: boolean | null;
  recentBids: { name: string; amount: number; at: string }[]; // 5 lượt gần nhất (live / vừa chốt)
  result: "sold" | "no_bids" | "reserve_not_met" | null; cancelReason: string | null;
  winner: { id: string; name: string } | null; finalPrice: number | null;
}
```

**API**

| Route | Ai | |
|---|---|---|
| `GET /api/auctions` | công khai | `AuctionPublic` |
| `GET /api/auctions/:id` | công khai | `LotPublic` + 50 lượt trả gần nhất |
| `POST /api/auctions/:id/bids` | đăng nhập | trả giá |
| `GET /api/auctions/won` | đăng nhập | món mình thắng: `LotPublic` + `payStatus`, `payCode`, `payment` (tài khoản công ty) |
| `POST /api/auctions/:id/claim` | người thắng | `unpaid` → `claimed` |
| `GET/POST /api/admin/auctions` | admin | danh sách đầy đủ (kèm giá sàn, email người thắng) / tạo |
| `PATCH/DELETE /api/admin/auctions/:id` | admin | sửa (draft/scheduled), xóa (draft, hoặc đã kết thúc / hủy mà không có người thắng) |
| `POST /api/admin/auctions/:id/schedule` `{ startsAt }` | admin | lên lịch / **Bắt đầu ngay** (`startsAt` = now) |
| `POST /api/admin/auctions/:id/unschedule` | admin | về nháp |
| `POST /api/admin/auctions/:id/cancel` `{ reason }` | admin | hủy phiên đang live / đã lên lịch |
| `POST /api/admin/auctions/:id/relist` | admin | đấu lại (bản sao ở draft) |
| `PUT /api/admin/auctions/order` `{ ids }` | admin | xếp thứ tự |
| `PUT /api/admin/auctions/:id/pay` `{ status }` | admin | đổi trạng thái thanh toán |
| `GET /api/admin/auctions/:id/bids` | admin | toàn bộ lượt trả (tên, email, số tiền, giờ) |
| `POST /api/admin/auction/uploads` (+`/confirm`) | admin | vé upload ảnh (30 / phút) |

## Client

**Bảng đấu giá góc phải** (`client/src/auction/board.ts`): ngay dưới bảng Độ mượt (bảng Độ mượt thu gọn thì đẩy lên).
Món đang đấu ở trên: ảnh nhỏ, tên, giá hiện tại, đồng hồ (≤ 60 s chuyển đỏ), "Bạn đang dẫn" nếu đúng. Dưới là 3–5 món sắp
tới kèm giờ mở ("20:05" hoặc "sau 3 phút"). Trong khoảng hiện kết quả: "🔨 Lan thắng · 1.250.000 đ". Không có món nào
live / scheduled thì ẩn bảng. Điện thoại: thu thành nút 🔨 (có chấm đỏ khi đang live), bấm mở danh sách.

**Popup món** (`auction/lotModal.ts`, dùng `openModal`): ảnh (bấm phóng to, ‹ ›), mô tả, giá khởi điểm, bước giá, trạng
thái giá sàn, giá hiện tại + người dẫn + đồng hồ, 10 lượt trả gần nhất. Nút **+1 bước / +2 bước / +5 bước** và ô tự nhập
số (gợi ý giá tối thiểu) → xác nhận "Trả 1.250.000 đ cho …?". Lỗi 409 → hiện giá tối thiểu mới, không đóng popup.
Khách: nút "Đăng nhập Google để trả giá". Món sắp tới: chỉ xem, có giờ mở.

**Gần sân khấu** (sân trước + sân khấu, cùng vùng `stageLayout`):
- Thanh trả giá nhanh giữa phía dưới (trên nút Ngồi): tên món rút gọn, giá, đồng hồ, **+1 bước** (bấm 2 lần trong 3 s
  mới gửi: lần đầu đổi chữ thành "Xác nhận 1.250.000 đ?"), **Trả giá khác…** (mở popup).
- Khung chat: "🔨 Lan trả 1.250.000 đ", "⏱ Cộng thêm 1 phút", "🔨 Bắt đầu đấu giá: …", "🏆 Lan thắng … với …".

**Màn hình LED** (`auction/screenContent.ts` — một `ScreenContent` mới): tự chuyển sang chế độ đấu giá khi có món live,
trong khoảng hiện kết quả, và 5 phút trước giờ mở món kế tiếp; ngoài ra là slide như cũ.

- Đang đấu: nhãn "ĐANG ĐẤU GIÁ"; nửa trên ảnh + tên món; bên phải giá hiện tại thật lớn, đồng hồ (≤ 60 s đỏ, nhấp
  nháy ≤ 10 s); nửa dưới "**Lan** vừa trả **1.250.000 đ**" + 2 lượt trước mờ hơn, "Đã đạt giá sàn" / "Chưa đạt giá sàn".
- Kết quả: "🏆 Lan thắng — 1.250.000 đ" (hoặc "Không có người trả giá" / "Chưa đạt giá sàn") + "Tiếp theo: <món> lúc 20:05"
  (đếm ngược nếu < 10 phút).
- Sắp mở: "Sắp đấu giá" + ảnh + tên + đếm ngược.
- Kỹ thuật: `ScreenFrame` thêm `layout: "slide" | "auction"` và phần dữ liệu đấu giá; tách **khóa chuyển cảnh**
  (đổi món / đổi chế độ → mờ dần) khỏi **khóa vẽ lại** (giá, đồng hồ đổi mỗi giây → vẽ lại không mờ). Vẽ lại ≤ 1 lần / giây
  (~1 ms trên canvas 1024 × 576), vẫn chỉ khi ở gần sân khấu.

**Giỏ** (`checkout.ts`): nút "Giỏ (n)" đếm cả món đấu giá `unpaid`. Modal giỏ có mục **Đấu giá đã thắng** (badge 🔨
"Đấu giá", tên, giá, trạng thái) ở trên hàng của sạp; giỏ sạp rỗng mà có món đấu giá thì modal chỉ có mục này.
Bấm **Thanh toán** → modal VietQR (dùng lại phần vẽ QR / sao chép của `payment.ts`) với tài khoản công ty, số tiền
`final_price`, nội dung `DG12`, nút "Tôi đã chuyển khoản". "Đơn của tôi" liệt kê thêm món đấu giá đã thắng và trạng thái.
Danh sách món thắng tải lại khi đăng nhập, khi nhận sự kiện chốt có `winner.id` = mình, và khi mở giỏ.

**Thắng**: nhận sự kiện chốt mà mình là người thắng → modal "🏆 Chúc mừng! Bạn đã thắng <món> với <giá>" + nút
"Thanh toán ngay" / "Để sau".

**Admin — tab Đấu giá** (ngăn kéo và trang `/admin/`):
- Danh sách theo thứ tự: ảnh, tên, giá khởi điểm / bước / giá sàn, giờ hẹn, trạng thái; món live có giá hiện tại + đồng hồ.
  Nút theo trạng thái: Sửa, Xóa, Lên lịch (chọn ngày giờ), **Bắt đầu ngay**, Về nháp, Hủy phiên, Đấu lại, ↑ ↓, Lượt trả giá.
- Form món: ảnh (≤ 5, upload / sắp xếp / xóa như ảnh sản phẩm), tên, mô tả, giá khởi điểm, bước giá (gợi ý theo giá),
  giá sàn ẩn (không bắt buộc), thời lượng (phút), cộng giờ (cửa sổ, thêm bao nhiêu — mặc định 1 phút / 1 phút), giờ bắt đầu.
- Khu **Kết quả & thanh toán**: món đã bán — người thắng (tên, email), giá, mã `DG…`, trạng thái thanh toán (chọn để đổi),
  lọc "Chưa thanh toán", xuất CSV.
- Tab Cài đặt thêm mục **Đấu giá**: tài khoản nhận tiền (ngân hàng / số TK / tên), nối tiếp tự động + khoảng nghỉ,
  thời gian hiện kết quả.

## Kiểm thử

- Đơn vị (`shared/auction.test.ts`): giá tối thiểu / trần, cộng giờ ở mép cửa sổ, kết quả chốt (không ai trả, chưa đạt
  sàn, đúng bằng sàn), giờ mở thực tế (chồng giờ, khoảng hiện kết quả, nối tiếp), kiểm tra input món.
- DB (`server/auctions/*.test.ts`, Postgres test): hai lượt trả đồng thời chỉ một lượt nhận; trả sau `ends_at` bị từ chối;
  bộ lập lịch mở / chốt / không bao giờ hai món live; khởi động lại giữa phiên; giá sàn không lộ qua API công khai.
- API (`server/api/auctions.test.ts`): quyền (khách / người dùng / admin), rate limit, claim chỉ người thắng.
- `StageScreen`: chế độ đấu giá vẽ lại khi giá đổi, không chuyển cảnh mỗi giây.

## Các bước triển khai

1. Migration, `shared/auction.ts` + test, bộ lập lịch, API, sự kiện room + test.
2. Tab Đấu giá của admin, upload ảnh, cài đặt đấu giá.
3. Bảng góc phải, popup món, trả giá, thanh trả nhanh + thông báo chat gần sân khấu.
4. Màn hình LED chế độ đấu giá.
5. Giỏ / thanh toán / "Đơn của tôi", modal chúc mừng.
6. README.
