-- Đấu giá (docs/superpowers/specs/2026-11-29-auction-design.md): danh sách món riêng do admin quản lý, không liên quan
-- hàng của sạp. Mỗi lúc chỉ một món live (auction_one_live). Giá sàn (reserve_price) không bao giờ gửi ra API công khai.
create table auction_lots (
  id                 serial primary key,
  title              text not null check (char_length(title) between 1 and 80),
  description        text not null default '' check (char_length(description) <= 1000),
  images             text[] not null default '{}' check (cardinality(images) <= 5),
  start_price        int  not null check (start_price between 0 and 1000000000),
  step               int  not null check (step between 1000 and 100000000),
  reserve_price      int  check (reserve_price between 0 and 1000000000),
  duration_sec       int  not null check (duration_sec between 30 and 86400),
  extend_window_sec  int  not null default 60 check (extend_window_sec between 0 and 600),
  extend_sec         int  not null default 60 check (extend_sec between 0 and 600),
  sort               int  not null default 0,
  status             text not null default 'draft' check (status in ('draft','scheduled','live','ended','cancelled')),
  starts_at          timestamptz,
  started_at         timestamptz,
  -- live: giờ kết thúc hiện tại (đã cộng giờ khi có người trả giá phút chót)
  ends_at            timestamptz,
  -- lúc chốt / hủy khi đang live (để tính khoảng hiện kết quả trước món kế tiếp)
  ended_at           timestamptz,
  current_price      int,
  leader_id          uuid references users(id),
  bid_count          int  not null default 0,
  result             text check (result in ('sold','no_bids','reserve_not_met')),
  cancel_reason      text,
  winner_id          uuid references users(id),
  final_price        int,
  pay_status         text check (pay_status in ('unpaid','claimed','paid','delivered')),
  -- nội dung chuyển khoản, "DG" || id
  pay_code           text unique,
  claimed_at         timestamptz,
  paid_at            timestamptz,
  delivered_at       timestamptz,
  pay_updated_by     uuid references users(id),
  created_by         uuid references users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status <> 'scheduled' or starts_at is not null),
  check (status <> 'live' or (ends_at is not null and started_at is not null)),
  check ((winner_id is null) = (pay_status is null))
);
create unique index auction_one_live on auction_lots ((true)) where status = 'live';
create index auction_queue on auction_lots (status, starts_at, sort) where status in ('scheduled','live');
create index auction_last_ended on auction_lots (ended_at desc) where ended_at is not null;
create index auction_won on auction_lots (winner_id, id desc) where winner_id is not null;

create table auction_bids (
  id         bigserial primary key,
  lot_id     int  not null references auction_lots(id) on delete cascade,
  user_id    uuid not null references users(id),
  amount     int  not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index auction_bids_lot on auction_bids (lot_id, id desc);
