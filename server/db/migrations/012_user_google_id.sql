-- ID tài khoản Google (user_metadata.provider_id của Supabase) — cũng là ID để tag người dùng trong Google Chat (<users/ID>).
-- Ghi mỗi lần đăng nhập; null = chưa đăng nhập lại từ khi có cột này.
alter table users add column google_id text check (google_id ~ '^[0-9]{1,32}$');
