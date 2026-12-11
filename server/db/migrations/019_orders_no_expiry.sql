-- Đơn không còn tự hết hạn sau 15 phút: người mua có thể thanh toán sau (chuyển khoản lúc khác, giao dịch ngoài, trả khi nhận hàng).
-- Đơn chờ chuyển khoản giữ hàng tới khi người mua hủy hoặc người bán / admin từ chối. Đơn cũ đã "expired" giữ nguyên.
alter table orders alter column expires_at drop not null;
update orders set expires_at = null where status = 'pending';
