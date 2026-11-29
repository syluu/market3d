-- Cài đặt chung của chợ (cổng chào; sau này sân khấu…): mỗi cài đặt một dòng, giá trị jsonb.
-- Danh sách khóa và cách kiểm tra nằm ở shared/settings.ts (SETTING_FIELDS); khóa chưa có dòng = giá trị mặc định.
create table market_settings (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{0,63}$'),
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references users(id) on delete set null
);
