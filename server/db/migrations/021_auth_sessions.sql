-- Phiên đăng nhập do server tự cấp khi đăng nhập Google trực tiếp (GOOGLE_CLIENT_ID, server/googleAuth.ts).
-- Refresh token nằm trong cookie httpOnly của trình duyệt; ở đây chỉ lưu băm SHA-256 của nó.
-- Danh tính Google (sub, email, tên) lưu kèm để cấp access token mới mà không phải hỏi lại Google.
create table auth_sessions (
  token_hash   text primary key,
  google_sub   text not null check (google_sub ~ '^[0-9]{1,32}$'),
  email        text not null,
  name         text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz
);
create index auth_sessions_expires_idx on auth_sessions (expires_at);
create index auth_sessions_sub_idx on auth_sessions (google_sub);
