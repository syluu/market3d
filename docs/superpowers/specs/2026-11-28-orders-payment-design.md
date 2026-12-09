# Thiết kế: mua hàng, giữ hàng và xác nhận thanh toán bằng VietQR

Ngày: 28/11/2026 · Trạng thái: chờ duyệt · Bổ sung cho `2026-11-27-stall-system-design.md` (bước 7)

## 1. Bối cảnh và mục tiêu

Chợ dùng nội bộ công ty: người mua và người bán đều là nhân viên, đăng nhập bằng Google công ty, nên biết chắc ai mua và ai bán. Vì vậy không cần cổng thanh toán hay chống gian lận phức tạp. Chỉ cần:

1. **Người mua** chọn món của một sạp, đặt hàng, rồi nhận **mã VietQR** có sẵn số tiền và nội dung chuyển khoản là mã đơn. Quét bằng app ngân hàng nào cũng được.
2. **Tồn kho** bị trừ ngay khi đặt (giữ hàng). Đơn không thanh toán trong 15 phút thì hết hạn và hàng được trả lại kho. Không bao giờ bán quá số lượng.
3. **Người bán** thấy biến động số dư trong app ngân hàng có mã đơn, rồi bấm **"Đã nhận tiền"**. Tiền vào thẳng tài khoản của người bán; hệ thống không giữ tiền của ai.
4. **Người bán** xem đơn, doanh thu, số lượng đã bán, tồn kho của sạp mình. **Admin** xem tất cả, xác nhận hoặc huỷ đơn thay người bán, và xuất CSV.

**Ngoài phạm vi:** tự động đối soát qua webhook ngân hàng (SePay/Casso/PayOS: phương án B, để sau); tài khoản chung và chi trả cho người bán; giỏ hàng nhiều sạp trong một đơn; giao hàng, vận chuyển; mã giảm giá; thông báo đẩy realtime (xem mục 7).

## 2. Các quyết định đã chốt

| Vấn đề | Quyết định | Lý do |
|---|---|---|
| Nhận tiền | Mỗi sạp tự khai **ngân hàng, số tài khoản, tên chủ tài khoản**. Mỗi đơn chép lại thông tin này lúc đặt. | Tiền vào thẳng người bán, admin không phải chia lại. Người bán đổi tài khoản không ảnh hưởng đơn đã tạo. |
| Mã QR | **VietQR động theo chuẩn NAPAS/EMVCo**, tạo ngay trong trình duyệt (`shared/vietqr.ts` cùng thư viện `qrcode`). | Không gửi số tài khoản hay số tiền cho dịch vụ bên ngoài (như img.vietqr.io), và vẫn hoạt động khi dịch vụ đó lỗi. |
| Nội dung chuyển khoản | Mã đơn `M3D` + 6 ký tự trong `A–Z` và `2–9`, bỏ `I`, `O`, `0`, `1` (ví dụ `M3D7K2QXP`) | Chỉ gồm chữ và số nên ngân hàng nào cũng giữ nguyên; dễ đọc, không lẫn ký tự. |
| Xác nhận đã trả tiền | **Người bán bấm "Đã nhận tiền"** sau khi thấy tiền trong app ngân hàng. Người mua bấm "Tôi đã chuyển khoản" chỉ để báo. | Đơn giản nhất, không cần tích hợp. Mọi người đều đăng nhập Google công ty, nên rủi ro gian lận thấp. |
| Giữ hàng | Trừ `stock` ngay khi đặt, **giữ 15 phút**. | Tránh trường hợp hai người cùng trả tiền cho món cuối cùng. |
| Một đơn = một sạp | Giỏ hàng chỉ chứa món của một sạp | Mỗi sạp một tài khoản nhận tiền, nên một mã QR chỉ trả được cho một sạp. |
| Cập nhật trạng thái | **Polling**: trang thanh toán của người mua hỏi lại mỗi 5 giây, trang Đơn hàng của người bán mỗi 15 giây. | Phòng Colyseus chưa biết danh tính người chơi (đến bước 5 mới có `onAuth`). Ở quy mô một công ty, polling là đủ. |
| Tồn kho mặc định | `stock = 0` | Người bán phải chủ động nhập số lượng, tránh bán hàng không có. |

## 3. Vòng đời đơn hàng

```
              người mua bấm "Tôi đã chuyển"
  pending ───────────────────────────────► claimed
   │  │                                      │
   │  │ người bán/admin "Đã nhận tiền"       │ người bán/admin "Đã nhận tiền"
   │  └──────────────────► paid ◄────────────┘
   │                        │
   │                        │ người bán/admin "Đã giao"
   │                        ▼
   │                    completed
   │
   ├─ quá 15 phút (hệ thống) ───────────► expired    (+ trả kho)
   └─ người mua huỷ ────────────────────► cancelled  (+ trả kho)

  pending | claimed | paid ── người bán/admin huỷ, kèm lý do ──► cancelled (+ trả kho)
```

| Hành động | Từ | Sang | Ai | Trả kho |
|---|---|---|---|---|
| `claim` | pending (chưa hết hạn) | claimed | người mua của đơn | |
| `cancel` | pending | cancelled | người mua của đơn | ✓ |
| hết hạn | pending, quá `expires_at` | expired | hệ thống, mỗi 60 giây | ✓ |
| `confirm` | pending, claimed | paid | người bán của sạp, admin | |
| `reject` (cần lý do) | pending, claimed, paid | cancelled | người bán của sạp, admin | ✓ |
| `complete` | paid | completed | người bán của sạp, admin | |

- Đơn `claimed` **không tự hết hạn**, vì người mua có thể đã chuyển tiền thật. Người bán phải xác nhận, hoặc huỷ kèm lý do (ví dụ "Không thấy tiền").
- Huỷ đơn `paid` nghĩa là người bán **đã hoàn tiền** cho người mua. Giao diện ghi rõ điều này khi hỏi lý do.
- Người bán có thể xác nhận cả đơn `pending`, phòng khi người mua quên bấm "Tôi đã chuyển".
- **Chuyển khoản sau khi đơn hết hạn:** đơn đã `expired` và hàng đã về kho, nên hệ thống không cho xác nhận. Người bán hoàn tiền, hoặc bảo người mua đặt lại. Đồng hồ đếm ngược và lời nhắc "Chuyển xong nhớ bấm *Tôi đã chuyển khoản*" giúp hạn chế trường hợp này.
- Mỗi chuyển trạng thái là **một câu `UPDATE … WHERE status = any(<từ>)`** có điều kiện, kèm trả kho (nếu có) trong cùng transaction. Hai thao tác đồng thời (ví dụ người mua bấm "đã chuyển" đúng lúc đơn hết hạn) thì chỉ một thao tác thắng; thao tác thua nhận `409`.

## 4. Dữ liệu (migration `007_orders.sql`)

```sql
alter table products add column stock int not null default 0 check (stock >= 0);

alter table stalls
  add column pay_bank    text check (pay_bank ~ '^[0-9]{6}$'),          -- mã BIN ngân hàng (NAPAS)
  add column pay_account text check (pay_account ~ '^[0-9]{6,19}$'),
  add column pay_name    text check (char_length(pay_name) between 2 and 50); -- IN HOA, không dấu

create table orders (
  id            serial primary key,
  code          text not null unique,
  buyer_id      uuid not null references users(id),
  stall_id      int  not null references stalls(id),
  total         int  not null check (total >= 0),
  note          text not null default '',
  status        text not null default 'pending'
                check (status in ('pending','claimed','paid','completed','cancelled','expired')),
  pay_bank      text not null,      -- chép từ sạp lúc đặt
  pay_account   text not null,
  pay_name      text not null,
  expires_at    timestamptz not null,
  claimed_at    timestamptz,
  paid_at       timestamptz,
  completed_at  timestamptz,
  cancelled_at  timestamptz,        -- cả huỷ lẫn hết hạn
  cancel_reason text,
  confirmed_by  uuid references users(id),
  created_at    timestamptz not null default now()
);

create table order_items (
  order_id   int not null references orders(id) on delete cascade,
  product_id int not null references products(id),
  name       text not null,         -- chép tên và giá lúc đặt
  price      int  not null check (price >= 0),
  qty        int  not null check (qty between 1 and 99),
  primary key (order_id, product_id)
);
```

Kèm các index: theo `(stall_id, id desc)`, theo `(buyer_id, id desc)`, đơn đang mở (`status in ('pending','claimed')`), và `paid_at` của đơn đã trả.

**Giới hạn** (`shared/orders.ts`): đơn có 1–20 món, mỗi món 1–99 cái; tổng ≤ 50.000.000 đ; mỗi người mua có tối đa **10 đơn chưa xong** (ban đầu 3, nâng lên 10 ngày 2026-12-09 vì người mua nhiều sạp bị chặn khi người bán chưa kịp xác nhận) (`pending` + `claimed`) cùng lúc — tính cả `claimed` vì đơn đã báo chuyển khoản không tự hết hạn, nếu không người mua có thể bấm "Tôi đã chuyển" để giữ hàng mãi; `stock` 0–9999; ghi chú ≤ 200 ký tự; lý do huỷ ≤ 200 ký tự.

**`stock` là số còn bán được ngay lúc này**, đã trừ hàng đang giữ. Người bán sửa `stock` là đặt lại con số này. Đơn đang giữ mà bị huỷ hoặc hết hạn sẽ cộng lại vào kho.

### Đặt hàng (một transaction)
1. Khóa dòng `users` của người mua (`for update`), rồi đếm đơn `pending` + `claimed` (tối đa 10). Nhờ khóa này, hai request song song của cùng một người không vượt được giới hạn.
2. Đọc sạp. Từ chối nếu sạp không tồn tại (404), sạp chưa có người bán hoặc chưa khai tài khoản (409 "Sạp này chưa nhận thanh toán"), hoặc người mua chính là chủ sạp (400).
3. `select … from products where id = any(…) and stall_id = … and deleted_at is null order by id for update`. Khóa theo thứ tự id nên hai đơn cùng món không bị deadlock.
4. Kiểm tra `stock >= qty` cho từng món (409 "… chỉ còn N" hoặc "… đã hết hàng"). Tính tổng tiền.
5. `insert orders` với `expires_at = now() + 15 phút` và thông tin tài khoản chép từ sạp. Trừ `stock`, rồi `insert order_items`.
6. Nếu mã đơn bị trùng (`orders_code_key`) thì tạo mã mới và thử lại, tối đa 3 lần.

### Hết hạn
Server chạy `expireOrders` mỗi 60 giây: `update orders set status='expired' where id in (select … where status='pending' and expires_at <= now() for update skip locked)`, rồi cộng lại `stock` theo `order_items` trong cùng transaction.

## 5. VietQR (`shared/vietqr.ts`)

Payload theo chuẩn EMVCo/NAPAS. Mỗi trường mã hoá dạng TLV: `id` 2 số, độ dài 2 số, rồi giá trị.

| ID | Giá trị |
|---|---|
| `00` | `01` |
| `01` | `12` (QR động, có số tiền); `11` nếu không có số tiền (dùng cho bản xem trước ở trang cài đặt) |
| `38` | `00`=`A000000727` · `01`=(`00`=BIN, `01`=số tài khoản) · `02`=`QRIBFTTA` |
| `53` | `704` (VND) |
| `54` | số tiền |
| `58` | `VN` |
| `62` | `08`=mã đơn |
| `63` | CRC-16/CCITT-FALSE (khởi tạo `0xFFFF`, đa thức `0x1021`) tính trên toàn chuỗi, kể cả `6304`, viết HEX in hoa 4 ký tự |

Danh sách ngân hàng (mã BIN và tên) cố định trong `shared/orders.ts`, gồm khoảng 18 ngân hàng phổ biến. Bên dưới mã QR, trang thanh toán ghi rõ ngân hàng, số tài khoản, tên chủ tài khoản, số tiền và nội dung, mỗi dòng có nút **Sao chép**, để người mua chuyển tay nếu app không quét được.

## 6. API

Mọi API dưới đây đều cần đăng nhập (`Authorization: Bearer`), trừ API tồn kho công khai. Lỗi trả `{ error }` kèm mã 400, 401, 403, 404 hoặc 409. Đơn không thuộc quyền của người gọi trả **404**, không phải 403, để không lộ việc đơn đó có tồn tại.

**Công khai**
- `GET /api/stalls/:id/stock` → `{ stock: { [productId]: number } }`, `Cache-Control: no-store`; server memo kết quả 2 giây mỗi sạp, xoá memo khi đặt đơn, chuyển trạng thái, hết hạn đơn hoặc người bán sửa kho. Popup sản phẩm dùng để hiện "Còn N" hoặc "Hết hàng". Tồn kho **không** nằm trong catalog hay `/api/stalls/:id`, vì đổi kho không được làm tăng `version` (tăng `version` sẽ khiến mọi người dựng lại chợ).

**Người mua**
- `POST /api/orders` `{ stallId, items: [{ productId, qty }], note? }` → `201 OrderView`
- `GET /api/orders` → `{ orders: OrderView[] }` (50 đơn mới nhất của tôi)
- `GET /api/orders/:id` → `OrderView`
- `POST /api/orders/:id/claim` · `POST /api/orders/:id/cancel` → `OrderView`

**Người bán** (đang là chủ một sạp)
- `GET /api/seller/orders?status=open|paid|completed|closed|all&from&to&q` → `{ orders }`, tối đa 200 đơn. Đơn đang mở xếp lên đầu.
- `POST /api/seller/orders/:id/confirm` · `/reject` `{ reason }` · `/complete` → `OrderView`
- `GET /api/seller/payment` → `{ payment: PaymentInfo | null }` · `PUT /api/seller/payment` `{ bank, account, name }` hoặc `{ bank: null }` để xoá
- `PUT /api/seller/products/:id/stock` `{ stock }` → `{ productId, stock }`
- `GET /api/seller/stats?from&to` → `SellerStats`

**Admin**
- `GET /api/admin/orders?stallId&status&from&to&q` → `{ orders }`
- `GET /api/admin/orders.csv?…` (cùng bộ lọc) → CSV UTF-8 có BOM để Excel đọc đúng tiếng Việt, tối đa 5000 dòng. Ô bắt đầu bằng `= + - @` được thêm `'` phía trước để chống chèn công thức.
- `POST /api/admin/orders/:id/confirm` · `/reject` `{ reason }` · `/complete`
- `GET /api/admin/stats?from&to` → `AdminStats`

`OrderView = { id, code, status, stall: { id, code, name }, buyer: { id, name, email }, items: [{ productId, name, price, qty }], total, note, payment: { bank, account, name }, createdAt, expiresAt, claimedAt, paidAt, completedAt, cancelledAt, cancelReason }`.

### Số liệu
- `from` và `to` dạng `YYYY-MM-DD` theo **giờ Việt Nam**, tính cả hai ngày. Mặc định là 30 ngày gần nhất; khoảng tối đa 366 ngày.
- **Doanh thu** = tổng `total` của các đơn `paid` và `completed` có `paid_at` nằm trong khoảng.
- **Đơn** = số đơn đó. **Đã bán** = tổng `qty` của các đơn đó.
- **Đang chờ** = số đơn và số tiền của các đơn `pending` và `claimed` ở thời điểm hiện tại (không lọc theo khoảng).
- `SellerStats = { range, totals, byDay: [{ day, revenue, orders }], byProduct: [{ productId, name, qty, revenue, stock }] }`. `byProduct` có cả sản phẩm chưa bán được (để sửa kho), và sản phẩm đã xoá nhưng từng bán (`stock = null`).
- `AdminStats = { range, totals, byDay, byStall: [{ stallId, code, name, revenue, orders, itemsSold, openOrders }] }`.

## 7. Giao diện

### Người mua (chợ 3D, DOM thuần)
- Popup sản phẩm (bước 4) dùng `buyButton(stall, product)`: hiện "Còn N" hoặc "Hết hàng", cùng hai nút **Thêm vào giỏ** và **Mua ngay**.
- Giỏ hàng chỉ chứa món của một sạp. Thêm món của sạp khác thì hỏi "Giỏ đang có hàng của sạp X. Bỏ giỏ cũ để mua ở sạp này?".
- HUD có nút **Giỏ (N)** khi giỏ có hàng, và nút **Đơn của tôi** khi đã đăng nhập.
- **Thanh toán:** gồm danh sách món (nút −/+, xoá), ghi chú, tổng tiền và nút **Đặt hàng**. Chưa đăng nhập thì nút này đổi thành "Đăng nhập Google để mua".
- **Màn hình QR:** mã QR, các dòng thông tin có nút Sao chép, đồng hồ đếm ngược, và hai nút **Tôi đã chuyển khoản** · **Huỷ đơn**. Sau khi người mua bấm "đã chuyển", màn hình hiện "Đang chờ người bán xác nhận". Khi đơn sang `paid`, màn hình hiện "Đã thanh toán ✓". Màn hình hỏi lại trạng thái mỗi 5 giây khi đang mở.
- Khi có modal mở, phím di chuyển bị khóa (`uiLock`).

### Người bán (`/seller`, bước 3) — thêm 3 tab
- **Đơn hàng:** mặc định hiện đơn đang mở; đơn `claimed` có nền nổi bật. Mỗi đơn có các nút **Đã nhận tiền** · **Đã giao** · **Huỷ** (hỏi lý do). Trang hỏi lại mỗi 15 giây khi tab đang hiện, và tiêu đề trang có dạng `(2) Quản lý sạp` để người bán thấy có đơn mới.
- **Doanh thu:** chọn khoảng ngày, các ô tổng (doanh thu, số đơn, đã bán, đang chờ), biểu đồ cột theo ngày, và bảng sản phẩm (đã bán, doanh thu, **tồn kho sửa ngay trong bảng**).
- **Thanh toán:** chọn ngân hàng, nhập số tài khoản và tên chủ tài khoản (tự viết hoa, bỏ dấu), xem trước mã QR không kèm số tiền. Có lời nhắc *"Quét thử bằng app ngân hàng để chắc chắn đúng tài khoản"*.

### Admin (`/admin`) — thêm 2 tab
- **Đơn hàng:** lọc theo trạng thái, sạp, khoảng ngày, từ khoá (mã đơn, email, tên). Thao tác giống người bán. Đơn `claimed` quá 24 giờ được tô đỏ. Có nút **Xuất CSV**.
- **Doanh thu:** các ô tổng, biểu đồ theo ngày, bảng theo sạp.

## 8. Xử lý lỗi và bảo mật
- Server kiểm tra mọi đầu vào (`server/orders/validate.ts`). Giá lấy từ DB, không bao giờ lấy từ client.
- Người bán chỉ thấy và thao tác được đơn của sạp mình; điều kiện `stall_id` nằm ngay trong câu `UPDATE`.
- Tên chủ tài khoản được chuẩn hoá thành IN HOA, không dấu, chỉ gồm `A–Z` và dấu cách. Số tài khoản chỉ gồm chữ số.
- Polling lỗi mạng thì giữ trạng thái cũ, hiện "Mất kết nối, đang thử lại".
- Job hết hạn chỉ chạy sau khi migration xong. Job lỗi thì ghi log rồi thử lại ở lần chạy sau.
- Người bán bị admin đổi khỏi sạp: người bán mới thấy toàn bộ đơn của sạp, kể cả đơn cũ.

## 9. Kiểm thử
- **Unit:** CRC và payload VietQR (vector `123456789` → `29B1`, cùng một payload mẫu viết tay), các hàm kiểm tra đầu vào, CSV.
- **DB (Postgres thật):** đặt hàng trừ kho; hết hàng; **hai người tranh món cuối cùng → đúng một người mua được**; giới hạn 10 đơn chờ; các chuyển trạng thái hợp lệ và không hợp lệ; trả kho khi huỷ hoặc hết hạn; đơn `claimed` không hết hạn; người bán sạp khác nhận 404; số liệu doanh thu theo ngày giờ Việt Nam.
- **API:** toàn bộ luồng đặt → báo đã chuyển → xác nhận → giao; phân quyền (khách 401, sạp khác 404, user thường gọi admin 403); CSV.
- **Thủ công:** quét QR bằng ít nhất hai app ngân hàng khác nhau và kiểm tra số tiền, nội dung, tên chủ tài khoản hiện đúng (chuyển thử 1.000 đ).

## 10. Thứ tự triển khai

**Phần A** — làm được ngay, không phụ thuộc bước 3–6: migration, VietQR, logic đơn hàng, API, tab admin, các modal mua hàng trong chợ (thử bằng hook dev `cho3d.addToCart`).

**Phần B** — sau khi xong bước 3 (`/seller`) và bước 4 (popup sản phẩm): ba tab của người bán, gắn `buyButton` vào popup sản phẩm.

Bước 7 không phụ thuộc bước 5 (người bán trong chợ) và bước 6 (banner). Sau bước 5, có thể thay polling bằng message đẩy qua phòng chơi; việc này không thuộc phạm vi spec này.
