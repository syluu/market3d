-- Bước 7: mua hàng. Tồn kho, tài khoản nhận tiền của sạp, đơn hàng.
alter table products add column stock int not null default 0 check (stock >= 0);

alter table stalls
  add column pay_bank    text check (pay_bank ~ '^[0-9]{6}$'),
  add column pay_account text check (pay_account ~ '^[0-9]{6,19}$'),
  add column pay_name    text check (char_length(pay_name) between 2 and 50);

create table orders (
  id            serial primary key,
  code          text not null unique,
  buyer_id      uuid not null references users(id),
  stall_id      int  not null references stalls(id),
  total         int  not null check (total >= 0),
  note          text not null default '',
  status        text not null default 'pending'
                check (status in ('pending','claimed','paid','completed','cancelled','expired')),
  pay_bank      text not null,
  pay_account   text not null,
  pay_name      text not null,
  expires_at    timestamptz not null,
  claimed_at    timestamptz,
  paid_at       timestamptz,
  completed_at  timestamptz,
  cancelled_at  timestamptz,
  cancel_reason text,
  confirmed_by  uuid references users(id),
  created_at    timestamptz not null default now()
);
create index orders_stall on orders (stall_id, id desc);
create index orders_buyer on orders (buyer_id, id desc);
create index orders_open on orders (status, expires_at) where status in ('pending','claimed');
create index orders_paid on orders (paid_at) where status in ('paid','completed');

create table order_items (
  order_id   int  not null references orders(id) on delete cascade,
  product_id int  not null references products(id),
  name       text not null,
  price      int  not null check (price >= 0),
  qty        int  not null check (qty between 1 and 99),
  primary key (order_id, product_id)
);
