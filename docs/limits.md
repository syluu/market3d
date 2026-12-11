# Các giới hạn trong chợ

Tổng hợp từ code tại commit `36e5e65`. Khi đổi một giới hạn trong code, nhớ cập nhật file này.

## 1. Phòng chợ, người chơi và mạng (`shared/config.ts`, `shared/crowd.ts`, `server/MarketRoom.ts`)

| Thông số | Giá trị |
|---|---|
| Số người tối đa một room (`MAX_CLIENTS`) | **600**. Quá số này thì mở room thứ hai và chợ bị tách làm hai |
| Số message mỗi client gửi được (`maxMessagesPerSecond`) | **60/giây**, gửi quá thì bị ngắt |
| Tần số server gửi state (`TICK_HZ`) / client gửi vị trí (`SEND_HZ`) | 10 Hz / 10 Hz |
| Tốc độ đi tối đa server chấp nhận (`MAX_SPEED`) | 7.5 m/s (đi thường 4.2 m/s) |
| Tầm nhìn (AOI): vào tầm / ra khỏi tầm | 26 m / 31 m |
| Số người mỗi người thấy (`AOI_MAX`) | **30**. Admin chỉnh được từ 1 đến 600, bán kính từ 5 đến 300 m (chỉ lưu trong RAM) |
| Chế độ chợ đông | Từ **150** người thật trở lên thì mỗi người chỉ thấy **20** người. Tắt lại khi dưới 100 người |
| Bot tự rút | Rút khi có từ **50** người thật trở lên, quay lại khi dưới 40 |
| Số bot tối đa (`BOTS_MAX`) | **150** (mặc định 30, mặc định tắt). Mỗi nhịp thêm tối đa 15 bot |
| Chờ kết nối lại khi rớt mạng (`RECONNECT_SECONDS`) | 15 giây |
| Chat | Dài tối đa **120 ký tự**, bán kính nghe 14 m. Tối đa **1 tin mỗi 1.5 giây**, gửi lại cùng nội dung trong 10 giây thì bị chặn |
| Tên hiển thị (`NAME_MAX_LEN`) | Tối đa 24 ký tự |
| Động tác / bong bóng cảm xúc | 1 lần mỗi 700 ms / 1 lần mỗi 250 ms |
| Âm thanh thanh toán | Chỉ người đứng trong 18 m mới nghe |
| Người bán được coi là online | Ping mỗi 30 giây, còn online tới 75 giây sau lần ping cuối |

## 2. Hoạt động trong chợ

| Thông số | Giá trị |
|---|---|
| Thắp hương (`shared/incense.ts`) | **10 chỗ quỳ**, giữ chỗ 12 giây, đứng trong 5 m thì hiện nút |
| Ném vòng (`shared/ringToss.ts`) | **3 làn**, mỗi lượt 5 vòng, giữ làn 15 giây, hai cú ném cách nhau ít nhất 500 ms |
| Tarot AI (`shared/tarotAi.ts`, `server/tarot.ts`) | Mặc định **10 lượt/người/ngày** và **2000 lượt/cả chợ/ngày**. Admin chỉnh được 1–100 lượt/người và 1–100.000 lượt/ngày. Ngoài ra còn rate limit **4 lần/phút**, câu hỏi tối đa 200 ký tự, timeout 25 giây |

## 3. Đơn hàng (`shared/orders.ts`)

| Thông số | Giá trị |
|---|---|
| Hạn thanh toán | **Không có**. Người mua thanh toán lúc nào cũng được (chuyển khoản sau, giao dịch ngoài, trả khi nhận hàng). Hàng được giữ đến khi người mua hủy hoặc người bán / admin từ chối đơn |
| Số món mỗi đơn / số lượng mỗi món | 20 / 99 |
| Số đơn chưa xong mỗi người được giữ cùng lúc | **10** (giới hạn duy nhất số hàng một người giữ được) |
| Tổng tiền tối đa mỗi đơn | **50.000.000đ** |
| Tồn kho tối đa | 9999 |
| Ghi chú / lý do hủy | 200 ký tự |
| Số đơn tối đa trả về trong danh sách | 200 |

## 4. Người bán và sạp (`shared/seller.ts`, `shared/admin.ts`, `shared/rent.ts`)

| Thông số | Giá trị |
|---|---|
| Số sản phẩm mỗi sạp | **100** |
| Số ảnh mỗi sản phẩm / ảnh menu | 10 / 5 |
| Kích thước ảnh tối đa | **2 MB** (webp) |
| Tên / mô tả sản phẩm | 80 / 2000 ký tự |
| Giá tối đa | 1.000.000.000đ |
| Số món bày trên quầy | 10 (trong đó 5 món ở mặt trước) |
| Số ô sạp tối đa (`MAX_SLOT`) / tên sạp | 127 / 40 ký tự |
| Rate limit | Ghi dữ liệu **60/phút**, upload **30/phút**, ping presence 10/phút |
| Thuê sạp | Ghi chú tối đa 300 ký tự, lý do 200 ký tự, rate limit **10/phút** |

## 5. Ủng hộ quỹ (`shared/donations.ts`)

| Thông số | Giá trị |
|---|---|
| Số tiền mỗi lượt | **1.000đ đến 100.000.000đ** |
| Số lượt ủng hộ chưa xong mỗi người | **10** |
| Mã chưa chuyển khoản tự hủy sau | **48 giờ** |
| Mục tiêu quỹ tối đa | 1.000 tỷ đồng |
| Bảng vinh danh | Hiện 20 lượt gần nhất. Tên tối đa 40 ký tự |
| Rate limit tạo lượt ủng hộ | **10/phút** |

## 6. Đấu giá (`shared/auction.ts`, `server/api/auctions.ts`)

| Thông số | Giá trị |
|---|---|
| Tiêu đề / mô tả / số ảnh | 80 ký tự / 1000 ký tự / 5 ảnh |
| Giá tối đa | 1.000.000.000đ |
| Bước giá | Từ 1.000đ đến 100.000.000đ. Mỗi lần trả giá tăng tối đa 100 bước |
| Thời lượng phiên | 30 giây đến 24 giờ (mặc định 5 phút) |
| Gia hạn khi có người trả giá sát giờ | Tối đa 600 giây (mặc định 60 giây) |
| Thời gian hiện kết quả / khoảng nghỉ giữa hai phiên | 10–120 giây / 10–600 giây |
| Danh sách phiên sắp tới | Hiện 10 phiên. Catalog tối đa 200 phiên sắp tới và 30 phiên đã qua |
| Rate limit trả giá | **20 lần / 10 giây** |
| Rate limit API công khai | **600/phút theo IP** |
| Rate limit upload ảnh | 30/phút |
| Luồng cập nhật trang `/auction` (SSE, `GET /api/auctions/stream`) | Tối đa **300** kết nối mỗi IP và **2000** tổng; quá giới hạn trả 503 và trang tự chuyển sang hỏi lại mỗi 3 giây. Server gửi ping mỗi 25 giây |
| Món đăng ký chờ duyệt | Tối đa **10** món mỗi người |

## 7. Sân khấu, thông báo và sự kiện (`shared/settings.ts`, `shared/stageAudio.ts`, `shared/events.ts`)

| Thông số | Giá trị |
|---|---|
| Số slide | **10**, mỗi slide chạy 3–60 giây (mặc định 8 giây) |
| Nhạc sân khấu | Tối đa **20 bài**, mỗi file tối đa **20 MB** |
| Số thông báo | **10**, mỗi cái chạy 3–120 giây |
| Số sự kiện | **30**, mỗi sự kiện kéo dài 5–720 phút |
| Số cộng tác viên | **200** |
| Rate limit upload | Ảnh sân khấu 30/phút, nhạc 10/phút |
| Độ dài chữ | Tiêu đề cổng 40, tiêu đề slide 60, URL 500, băng rôn 60/120, thông báo 80/500 ký tự |

## 8. Hạ tầng

| Thông số | Giá trị |
|---|---|
| Giới hạn upload của nginx (`client_max_body_size`) | **25 MB** |
| Timeout websocket của nginx | 3600 giây |
| Kích thước JSON body gửi lên | 2 KB (tarot), 4 KB (ủng hộ, đấu giá, thuê sạp, `/api/me`), 16 KB (admin, người bán, đơn hàng) |
| Cache người dùng | Giữ 30 giây, tối đa 5000 người |
| Link ảnh upload hết hạn sau | 2 giờ |

## Lưu ý

- Mọi rate limit (`server/rateLimit.ts`) đều đếm theo cửa sổ 1 phút trong RAM, theo user id (hoặc theo IP với route công khai), nên server khởi động lại là đếm lại từ đầu.
- Phần cấu hình tầm nhìn mà admin chỉnh ở tab Cài đặt cũng chỉ nằm trong RAM. Restart server là quay về giá trị trong biến môi trường `AOI_*`.
- Giới hạn lượt Tarot thì khác: số lượt được đếm trong DB.
