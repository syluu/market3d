-- Nhật ký thao tác của admin / cộng tác viên (tab "Nhật ký", chỉ admin xem) và thời điểm người bán hiện tại nhận sạp.
create table admin_audit (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  actor_id     uuid references users(id) on delete set null,
  -- chép lại email lúc làm: tài khoản bị xóa / đổi email vẫn biết ai làm
  actor_email  text not null default '',
  action       text not null check (char_length(action) between 1 and 80),
  target       text not null default '' check (char_length(target) <= 200),
  detail       jsonb not null default '{}'::jsonb
);
create index admin_audit_at on admin_audit (at desc);
create index admin_audit_actor on admin_audit (actor_email, at desc);
create index admin_audit_action on admin_audit (action, at desc);

-- Đổi người bán: người bán mới chỉ thấy đơn / doanh thu từ lúc này (null = từ đầu).
alter table stalls add column seller_since timestamptz;
