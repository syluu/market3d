# Tin đấu giá công khai qua Google Chat — thiết kế ngắn

**Mục đích:** mọi người trong chợ theo dõi đấu giá trong một Space Google Chat riêng: biết ngay khi một món mở (kèm link vào
trả giá) và khi món chốt (giá cuối, tag người thắng). Admin bật/tắt được.

**Không làm:** không gửi khi admin hủy món; không nhắc giờ trước khi mở; không đổi tin thanh toán gửi admin hiện có.
**Tránh:** lộ email / mã chuyển khoản người thắng ra Space công khai; lỗi Google Chat làm hỏng đấu giá; gửi trùng.

## Cách làm (đã chọn)
Gắn vào `AuctionHub.tick()` — chỗ duy nhất biết chắc món vừa mở (`r.started`) và vừa chốt (`r.closed`); bộ lập lịch đã
bảo đảm mỗi món chỉ được báo mở/chốt một lần (cả khi server khởi động lại). Các cách khác (gửi từ trình duyệt, cron riêng)
bị loại vì sai giờ hoặc trùng tin.

Phương án Space: **Space mới riêng** (người dùng chọn), không dùng chung webhook thanh toán của admin.

## Thiết kế
- **Cài đặt mới (private):** `auctionPublicWebhook: string | null` (key `auction_public_webhook`, parse `parseChatWebhook`)
  và `auctionPublicNotify: boolean` (key `auction_public_notify`, mặc định false). Tắt công tắc không xóa link.
- **Admin → Cài đặt → Đấu giá:** hai thẻ ghi rõ:
  - "Webhook thông tin đấu giá (Space cho mọi người trong chợ)" — công tắc "Bật gửi tin đấu giá", ô link, nút Gửi thử.
  - "Webhook theo dõi thanh toán đấu giá (Space admin)" — thẻ hiện có, chỉ đổi tiêu đề / chú thích.
- **Tên chợ:** mọi tin mở đầu bằng tên chợ trong cài đặt (`gateTitle`, qua `head()` / `plain()` như các tin hiện có),
  chỉ khi trống mới dùng "Chợ 3D". Tin Gửi thử cũng vậy.
- **Tin mở món:** tên chợ · "Đấu giá DG{id} bắt đầu!", tên món, giá khởi điểm, bước giá, giờ kết thúc (giờ VN, ghi chú có
  thể kéo dài khi trả sát giờ), link `<PUBLIC_URL>/auction/` (không có PUBLIC_URL → không kèm link).
- **Tin chốt:** có người thắng → tên món, giá cuối, số lượt trả, "Chúc mừng" + tag `<users/{googleId}>`; chưa có Google ID
  → tên hiển thị in đậm. Không người thắng (không ai trả / chưa đạt giá sàn) → "đã kết thúc, không có người thắng".
- **Gửi:** fire-and-forget (`notifyChat`), đọc settings mỗi lần; công tắc tắt hoặc chưa có link → không gửi. Lỗi chỉ ghi log.
- Chữ người dùng nhập (tên món, tên người) qua `plain()`.

## Để người làm tự quyết
Câu chữ chi tiết, bố cục thẻ cài đặt theo mẫu `WebhookCard` hiện có.
