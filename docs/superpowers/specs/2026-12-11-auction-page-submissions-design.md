# Trang đấu giá riêng `/auction` + đăng ký món đấu giá — thiết kế

Ngày: 11/12/2026. Trạng thái: đã duyệt (đã trả lời: luồng tiền, sửa / rút khi chờ duyệt, giao món ngoài hệ
thống, không công khai tên người tặng). Dựa trên đấu giá đã có (`2026-11-29-auction-design.md`).

## Vì sao

Nhiều người không muốn (hoặc không tiện) vào chợ 3D nhưng vẫn muốn xem và tham gia đấu giá. Ngoài ra chủ chợ muốn mọi
người tự đem món của mình ra đấu giá **để gây quỹ thiện nguyện**: người thắng trả tiền cho chủ chợ, chủ chợ trả lại chủ món
**đúng giá khởi điểm**, phần **chênh lệch** (giá chốt − giá khởi điểm) quyên góp cho quỹ thiện nguyện.

## Mục tiêu

1. **Trang `/auction`** (không 3D, không vào room): xem món đang đấu (giá, người dẫn, đồng hồ, lượt trả gần nhất), danh sách
   sắp đấu, món đã xong; đăng nhập rồi trả giá với **đúng luật hiện có**; xem "Món tôi thắng" và thanh toán (VietQR, "Tôi đã
   chuyển khoản") như trong chợ. Giá cập nhật tức thì.
2. **Đăng ký món**: người đã đăng nhập gửi món (tên, mô tả, ảnh, giá khởi điểm, tài khoản nhận tiền). Chờ duyệt thì chủ món
   tự sửa hoặc rút được.
3. **Admin duyệt**: duyệt (món thành nháp, admin chỉnh tiếp + đặt giờ như món tự tạo) hoặc từ chối kèm lý do. Món đã bán thì
   admin đánh dấu **"Đã trả chủ món"**.
4. **Chủ món theo dõi** trên `/auction`, mục "Món tôi đăng ký".

## Không làm

- Chủ món tự đặt giờ đấu / bước giá / thời lượng / giá sàn (admin quyết).
- Tiền chuyển thẳng cho chủ món; tính toán / chuyển tiền tự động; báo cáo quỹ thiện nguyện.
- Sửa món sau khi đã duyệt (từ đó chỉ admin sửa). Gửi lại món bị từ chối (gửi món mới).
- Thay đổi đấu giá trong chợ 3D (bảng góc phải, màn hình LED, thanh trả giá nhanh giữ nguyên).
- **Giao món**: món đến tay người thắng bằng nhiều cách, hệ thống không theo dõi. Chủ chợ tự liên hệ để hai bên trao đổi
  (admin đã thấy email chủ món và email người thắng). Trạng thái thanh toán `delivered` giữ nguyên nghĩa cũ, admin bấm khi xong.
- **Ghi tên người tặng công khai**: không. Chủ món muốn công khai thì tự ghi trong mô tả.

## Hỏng nếu (anti-goals)

- Món chờ duyệt / bị từ chối, danh tính chủ món, hoặc tài khoản nhận tiền của chủ món, lộ ra API công khai hay trong room.
- Trang `/auction` thấy giá trễ so với chợ đủ để người trả giờ chót bị thiệt.
- Trang `/auction` kéo theo Three.js / mã chợ 3D (phải nhẹ, mở nhanh trên điện thoại).

## Cách làm đã chọn

| Câu hỏi | Các cách | Đã chọn |
|---|---|---|
| Lưu món đăng ký ở đâu | **A.** chung bảng `auction_lots`, thêm trạng thái `pending` / `rejected` · **B.** bảng riêng `auction_requests`, duyệt thì chép sang | **A** — dùng lại ảnh, kiểm tra dữ liệu, form; một id từ lúc gửi tới lúc bán. Rủi ro lộ món chờ duyệt → mọi truy vấn công khai đã lọc theo trạng thái cụ thể; thêm test |
| Trang `/auction` nhận cập nhật thế nào | **A.** server đẩy (SSE) `GET /api/auctions/stream` · **B.** hỏi lại mỗi 2 s | **A** — tức thì; hub đã có chỗ phát "đấu giá đổi" (cùng bản tin gửi room). B trễ tới 2 s, server trả lời liên tục |

## Luồng tiền (chủ dự án đã chốt)

Người thắng chuyển khoản vào tài khoản trong Cài đặt (`auctionPayment`, thường của chủ chợ) — như hiện nay, mã `DG{id}`.
Chủ chợ trả chủ món đúng **giá khởi điểm**; chênh lệch quyên góp quỹ thiện nguyện. Form đăng ký ghi rõ:

> ℹ Người thắng chuyển khoản cho chủ chợ. Chủ chợ trả bạn đúng giá khởi điểm; phần chênh lệch được quyên góp cho quỹ
> thiện nguyện.

Không ai trả giá / chưa đạt giá sàn / hủy → món trả lại chủ món (ngoài hệ thống), admin có thể "Đấu lại" (bản sao giữ chủ
món và tài khoản nhận tiền).

## Trạng thái

```
(người dùng gửi) ─▶ pending ──(admin duyệt)──▶ draft ─▶ scheduled ─▶ live ─▶ ended / cancelled   (như cũ)
                     │  ▲ chủ món sửa
                     ├──(chủ món rút)──▶ xóa hẳn dòng
                     └──(admin từ chối, lý do)──▶ rejected ──(chủ món / admin xóa)──▶ xóa hẳn dòng
```

- `pending`, `rejected`: **không bao giờ** công khai (không trong `AuctionPublic`, catalog, `GET /api/auctions/:id`, không
  trả giá được — `placeBid` coi như không tồn tại, giống `draft`).
- Admin cũng sửa được món `pending` trước khi duyệt (dùng cùng form).
- Món admin tự tạo: như cũ (`draft`, không có chủ món).

## Dữ liệu

Migration `020_auction_submissions.sql`:

```sql
alter table auction_lots drop constraint <check status hiện tại>;
alter table auction_lots add constraint auction_lots_status_check
  check (status in ('pending','rejected','draft','scheduled','live','ended','cancelled'));
alter table auction_lots
  add column submitted_by   uuid references users(id),   -- null = admin tự tạo
  add column owner_payout   jsonb,                        -- { bank, account, name } như PaymentInfo; chỉ admin + chủ món thấy
  add column reject_reason  text check (char_length(reject_reason) <= 200),
  add column submitted_at   timestamptz,
  add column reviewed_at    timestamptz,
  add column reviewed_by    uuid references users(id),
  add column owner_paid_at  timestamptz,                  -- "Đã trả chủ món"
  add column owner_paid_by  uuid references users(id);
create index auction_submitted on auction_lots (submitted_by, id desc) where submitted_by is not null;
```

Món gửi lên: `step` = `suggestStep(startPrice)`, `duration_sec` = mặc định, `extend_*` = mặc định, `reserve_price` = null
(cột `not null` cần giá trị; admin chỉnh khi duyệt). `owner_payout` kiểm tra như `parseAuctionPayment` (ngân hàng trong
`BANKS`, số TK, tên TK); **không bắt buộc** (bỏ trống = null; chủ chợ tự hỏi khi cần trả tiền). Chủ món sửa được khi còn
`pending`; admin sửa được bất cứ lúc nào.

Giới hạn (chống spam): mỗi người tối đa **10 món `pending`** cùng lúc; gửi / sửa 10 lần / phút. Ảnh: 1–5 ảnh, cùng thư mục
`auction/` trong bucket công khai (tên uuid, không đoán được; job dọn ảnh mồ côi đã giữ mọi ảnh trong `auction_lots.images`,
kể cả dòng `pending`).

## Server

**Ai được đăng ký**: giống người được trả giá — đăng nhập và `canBid(email)` (domain trong `env.bidEmailDomains`,
server/auth.ts). Không đủ điều kiện → 403 cùng thông báo như khi trả giá; trang `/auction` ẩn nút "+ Đăng ký món" (vẫn xem được).

**Người dùng (đăng nhập)** — file mới `server/auctions/submissions.ts`, route trong `server/api/auctions.ts`:

| Route | |
|---|---|
| `GET /api/auctions/mine` | món mình đăng ký (mọi trạng thái, mới nhất trước): thông tin món, giá khởi điểm, trạng thái, lý do từ chối, giờ hẹn, kết quả / giá chốt, `ownerPaidAt`, tài khoản nhận tiền của mình |
| `POST /api/auctions/submissions` | gửi món `{ title, description, images, startPrice, payout }` → `pending` |
| `PATCH /api/auctions/submissions/:id` | sửa — chỉ khi `pending` và `submitted_by` = mình (`select … for update`) |
| `DELETE /api/auctions/submissions/:id` | rút (`pending`) hoặc xóa (`rejected`) — của mình |
| `POST /api/auctions/uploads` (+`/confirm`) | vé upload ảnh cho người dùng (dùng lại `createAuctionUpload` / `confirmAuctionUpload`), 20 / phút |

**Admin** — thêm vào `server/auctions/admin.ts` / route admin hiện có:

| Route | |
|---|---|
| `POST /api/admin/auctions/:id/approve` | `pending` → `draft`, ghi `reviewed_*`, đưa xuống cuối thứ tự (`sort`) |
| `POST /api/admin/auctions/:id/reject` `{ reason }` | `pending` → `rejected` |
| `PUT /api/admin/auctions/:id/owner-paid` `{ paid: boolean }` | đặt / bỏ `owner_paid_at` — chỉ món `sold` có chủ món **và** `pay_status` ∈ (`paid`, `delivered`). `voidResult` đã chặn hủy kết quả khi `paid`/`delivered`, nên không có trường hợp đã trả chủ món mà kết quả bị hủy. Admin lùi `pay_status` về `unpaid`/`claimed` khi `owner_paid_at` đã đặt → giữ nguyên (sửa nhầm), không tự xóa |

`submitted_by` / tên chủ món **không** vào `LotPublic`, `AuctionPublic`, catalog, SSE hay room; test kiểm tra cùng với
`owner_payout`.

`AdminLot` thêm: `submittedBy { id, name, email } | null`, `ownerPayout`, `rejectReason`, `submittedAt`, `ownerPaidAt`.
`listAdminLots` trả cả `pending` / `rejected`. `relistLot` chép `submitted_by`, `owner_payout`. Số món chờ duyệt cộng vào
đếm "chờ xử lý" của admin (`server/admin/pending.ts`). Gửi món mới → Google Chat webhook đấu giá (`auctionWebhook`) nếu
đã cài. Duyệt / từ chối → tin riêng cho chủ món (cùng cơ chế `notice` như người thắng) nếu họ đang trong chợ; ngoài ra họ
thấy trên `/auction`. Ghi audit như các thao tác admin khác.

**Rà truy vấn công khai**: `loadAuctionPublic`, `loadAuctionCatalog`, `loadLotPublic` (đang loại `draft` → loại cả
`pending`, `rejected`), `placeBid` (đang chặn `draft` → chặn cả hai), `deleteLot` (admin xóa được mọi trạng thái trừ
`live` — giữ nguyên). Test: món `pending` / `rejected` không xuất hiện ở bất kỳ API công khai nào, không trả giá được.

**SSE** — `GET /api/auctions/stream` (công khai):
- Header `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`.
- Gửi ngay `hub.state()` hiện tại, sau đó mỗi lần hub phát (`AuctionMessage`, cùng bản gửi room, có `seq`) gửi `data:` JSON.
  Ping (`: ping`) mỗi 25 s. Client cũ seq cao hơn thì bỏ tin (dùng lại `acceptSeq`).
- Hub hiện phát qua `publish` = `auctionChanged`; đổi thành phát tới nhiều nơi nhận (room + các kết nối SSE).
- Giới hạn: tối đa ~10 kết nối / IP (cả văn phòng chung IP → để rộng, cấu hình được), tổng ~2000; vượt thì 503 và client
  tự chuyển sang hỏi lại `GET /api/auctions` mỗi 3 s.
- nginx: `location /api/auctions/stream` tắt `proxy_buffering`, `proxy_read_timeout` dài như WebSocket.
- Client mất kết nối → `EventSource` tự nối lại; khi nối lại gọi `GET /api/auctions` để đồng bộ.

## Client — trang `/auction`

Trang Vite thứ tư: `client/auction/index.html` → `client/src/auctionPage/main.ts` (Preact + `htm` như `/seller`, `/admin`;
**không** import `three` hay mã scene). Thêm vào `rollupOptions.input`. Server: `express.static` đã phục vụ
`dist/auction/index.html` tại `/auction/` (và chuyển `/auction` → `/auction/`). Keycloak: thêm `/auction/` vào redirect
URI hợp lệ (ghi vào `deploy/env.example` và docs).

```
┌ Đấu giá thiện nguyện ─────────────── [Vào chợ 3D] [Đăng nhập] ┐
│ ĐANG ĐẤU                                                       │
│ [ảnh]  Tai nghe Sony         1.250.000 đ   ⏱ 01:40            │
│        Lan đang dẫn · 12 lượt · ✓ Đạt giá sàn                  │
│        [+1 bước] [+2 bước] [+5 bước] [____ đ] [Trả giá]        │
│        → hàng xác nhận "✓ Xác nhận trả 1.300.000 đ" / "Hủy"   │
│        Lượt trả gần nhất: Lan 1.250.000 · Bình 1.200.000 …     │
│ SẮP ĐẤU   20:05 Bình hoa gốm · sau 3 phút Áo len …            │
│ ĐÃ XONG   🔨 Lan thắng Tai nghe · 1.250.000 đ …               │
│ [Món tôi thắng (1)] [Món tôi đăng ký (2)] [+ Đăng ký món]      │
└────────────────────────────────────────────────────────────────┘
```

- Dùng lại logic thuần: `shared/auction.ts` (`minBid`, `maxBid`, `checkBid`…), `client/src/auction/store.ts`
  (`acceptSeq`, tải trạng thái), cách xác nhận hai bước đã có ở chợ (commit 7b757fa). Lỗi 409 → hiện giá tối thiểu mới.
- Đồng hồ theo giờ server (`serverNow` trong `client/src/api.ts`).
- Khách chưa đăng nhập: xem được hết; nút "Đăng nhập Google để trả giá".
- Bấm món → chi tiết (ảnh phóng to, mô tả, 50 lượt trả) trong khung của trang (không dùng `openModal` của chợ nếu nó kéo
  theo mã chợ; nếu `modal.ts` độc lập thì dùng lại).
- "Món tôi thắng": như giỏ trong chợ (QR VietQR, mã `DG{id}`, "Tôi đã chuyển khoản").
- "Đăng ký món": form (sketch ở phần Luồng tiền), upload ảnh dùng `client/src/ui/upload.ts` như trang người bán.
- "Món tôi đăng ký": danh sách thẻ, mỗi thẻ hiện trạng thái — *Chờ duyệt* (nút Sửa / Rút), *Bị từ chối: lý do* (nút Xóa),
  *Đã duyệt, chờ lên lịch*, *Đấu lúc 20:05*, *Đang đấu*, *Đã bán 1.250.000 đ — bạn nhận 500.000 đ, quyên góp 750.000 đ*,
  *Đã nhận tiền*, *Không bán được*, *Đang xử lý kết quả* (kết quả bị hủy vì người thắng không thanh toán / đang mời người
trả cao thứ hai). Không hiện thông tin người thắng cho chủ món.
- Điện thoại trước: một cột, nút trả giá to.
- Trong chợ 3D: thêm liên kết "Mở trang đấu giá" ở bảng / popup đấu giá; trang `/auction` có nút "Vào chợ 3D".

## Admin — tab Đấu giá

- Mục **"Chờ duyệt (n)"** ở đầu tab: thẻ món kèm người gửi (tên, email), giá khởi điểm, tài khoản nhận tiền; nút
  **Sửa**, **Duyệt**, **Từ chối** (ô lý do ≤ 200 ký tự).
- Món có chủ món: nhãn "Của: Tên (email)". Món `sold`: hiện **"Trả chủ món: 500.000 đ → [ngân hàng · số TK · tên]"** (chưa có tài khoản → "chưa có tài khoản, liên hệ chủ món"),
  **"Quyên góp: 750.000 đ"**, nút **"Đã trả chủ món"** (bấm lại để bỏ).
- Món `rejected` gom vào bộ lọc riêng (ẩn mặc định).

## Để người làm tự quyết

- Bố cục, màu sắc trang `/auction` (theo phong cách sẵn có của `/seller`).
- Tên file / tách component.
- Ngưỡng số kết nối SSE, nhịp ping.
- Có hay không dùng chung `lotModal.ts` (tùy nó có phụ thuộc mã chợ không).

## Quyết định do Claude đề xuất (chủ dự án duyệt cùng tài liệu)

- Ai được trả giá thì được đăng ký (domain công ty), không cần là chủ sạp. Chủ món được trả giá món của mình (tiền dư vẫn vào quỹ).
- "Đã trả chủ món" chỉ bấm được khi người thắng đã thanh toán.
- Tài khoản nhận tiền không bắt buộc (chủ dự án chốt); chỉ admin và chủ món thấy.
- Admin sửa được mọi trường, kể cả giá khởi điểm; chủ món thấy giá mới trong "Món tôi đăng ký".
- Tối đa 10 món chờ duyệt mỗi người (chủ dự án chốt).
- Ảnh món chờ duyệt để chung bucket công khai (tên uuid không đoán được), không dùng bucket `pending`.
