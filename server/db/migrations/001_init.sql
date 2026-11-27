create table users (
  id            uuid primary key,
  email         text not null unique,
  display_name  text not null,
  look          jsonb,
  role          text not null default 'user' check (role in ('user','seller','admin')),
  disabled      boolean not null default false,
  created_at    timestamptz not null default now()
);

create table stalls (
  id                   serial primary key,
  slot                 int not null check (slot >= 0),
  name                 text not null,
  awning_color         int not null default 0,
  seller_id            uuid references users(id),
  seller_email         text,
  menu_paths           text[] not null default '{}',
  banner_path          text,
  banner_pending_path  text,
  banner_status        text not null default 'none' check (banner_status in ('none','pending','approved','rejected')),
  banner_reject_reason text,
  version              int not null default 1,
  deleted_at           timestamptz,
  created_at           timestamptz not null default now()
);
-- Một ô chỉ có một sạp đang hoạt động; sạp đã gỡ (xóa mềm) không giữ ô.
create unique index stalls_slot_active on stalls(slot) where deleted_at is null;
create unique index stalls_one_per_seller on stalls(seller_id) where deleted_at is null and seller_id is not null;
create index stalls_seller_email on stalls(lower(seller_email)) where deleted_at is null;

create table products (
  id           serial primary key,
  stall_id     int not null references stalls(id),
  name         text not null,
  price        int not null check (price >= 0),
  description  text not null default '',
  category     text not null,
  image_paths  text[] not null default '{}',
  on_counter   boolean not null default false,
  sort_order   int not null default 0,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index products_stall on products(stall_id) where deleted_at is null;
