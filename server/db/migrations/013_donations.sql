-- Ủng hộ quỹ: người ủng hộ tạo mã (UH<id>) → chuyển khoản → báo đã chuyển → admin / cộng tác viên xác nhận → lên bảng vinh danh.
create table donations (
  id             serial primary key,
  user_id        uuid references users(id) on delete set null,
  display_name   text not null check (char_length(display_name) between 1 and 40),
  anonymous      boolean not null default false,
  amount         int not null check (amount between 1000 and 100000000),
  status         text not null default 'pending' check (status in ('pending','claimed','confirmed','rejected')),
  created_at     timestamptz not null default now(),
  claimed_at     timestamptz,
  decided_at     timestamptz,
  decided_by     uuid references users(id) on delete set null,
  reject_reason  text check (char_length(reject_reason) <= 200)
);
create index donations_status on donations(status, created_at desc);
create index donations_user on donations(user_id, created_at desc);
create index donations_confirmed on donations(decided_at desc) where status = 'confirmed';
