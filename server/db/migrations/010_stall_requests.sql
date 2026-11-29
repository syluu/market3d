-- Đăng ký thuê sạp: người dùng đứng trước ô trống bấm "Thuê sạp", điền tên sạp + ghi chú loại hàng → chờ chủ chợ duyệt.
-- Nhiều người được đăng ký cùng một ô khi ô chưa được duyệt; duyệt một người thì tạo sạp cho người đó, các đăng ký còn
-- chờ của ô đó bị từ chối tự động. Mỗi người chỉ có một đăng ký đang chờ (stall_requests_one_pending).
create table stall_requests (
  id             serial primary key,
  slot           int  not null check (slot between 0 and 127),
  user_id        uuid not null references users(id) on delete cascade,
  email          text not null,
  stall_name     text not null check (char_length(stall_name) between 1 and 40),
  note           text not null default '' check (char_length(note) <= 500),
  status         text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reject_reason  text check (char_length(reject_reason) <= 200),
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references users(id) on delete set null,
  stall_id       int references stalls(id)
);
create unique index stall_requests_one_pending on stall_requests(user_id) where status = 'pending';
create index stall_requests_slot_pending on stall_requests(slot) where status = 'pending';
create index stall_requests_created on stall_requests(created_at desc);
