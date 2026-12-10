-- Ủng hộ nhập tay (admin / cộng tác viên thêm cho người chuyển qua QR mà không tạo mã trong chợ): email người ủng hộ ghi
-- thẳng vào lượt (không cần có tài khoản trong chợ). Lượt tạo trong chợ vẫn lấy email từ users.
alter table donations add column email text check (char_length(email) <= 254);
