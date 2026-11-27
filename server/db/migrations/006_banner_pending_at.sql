-- Bước 6: mỗi lần người bán gửi banner (confirm) có thời điểm riêng. Admin duyệt/từ chối phải gửi kèm
-- đúng thời điểm này: hủy rồi upload nội dung khác vào cùng đường dẫn (vé upload còn hạn) sẽ không lọt qua.
alter table stalls add column banner_pending_at timestamptz;
