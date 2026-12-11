-- Món do người dùng đăng ký đấu giá: chờ admin duyệt (pending) hoặc bị từ chối (rejected); chủ món nhận tiền qua owner_payout.
alter table auction_lots drop constraint if exists auction_lots_status_check;
alter table auction_lots add constraint auction_lots_status_check
  check (status in ('draft','pending','rejected','scheduled','live','ended','cancelled'));

alter table auction_lots
  add column submitted_by  uuid references users(id),
  add column owner_payout  jsonb,
  add column reject_reason text check (char_length(reject_reason) <= 200),
  add column submitted_at  timestamptz,
  add column reviewed_at   timestamptz,
  add column reviewed_by   uuid references users(id),
  add column owner_paid_at timestamptz,
  add column owner_paid_by uuid references users(id);

alter table auction_lots add constraint auction_lots_rejected_reason
  check (status <> 'rejected' or reject_reason is not null);

create index auction_submitted on auction_lots (submitted_by, id desc) where submitted_by is not null;
