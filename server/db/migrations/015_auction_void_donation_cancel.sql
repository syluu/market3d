-- Đấu giá: admin hủy kết quả khi người thắng không thanh toán (result = 'void', bỏ người thắng, giữ lại ai đã bị hủy và lý do)
-- → được "Đấu lại" hoặc "Mời người giá cao thứ hai" (người đó thành người thắng với giá họ đã trả).
alter table auction_lots drop constraint if exists auction_lots_result_check;
alter table auction_lots add constraint auction_lots_result_check check (result in ('sold','no_bids','reserve_not_met','void'));
alter table auction_lots
  add column void_reason     text check (char_length(void_reason) <= 200),
  add column voided_at       timestamptz,
  add column voided_by       uuid references users(id),
  -- mọi người thắng đã bị hủy của món này (không mời lại họ khi mời người giá cao kế tiếp)
  add column void_user_ids   uuid[] not null default '{}';

-- Ủng hộ: người ủng hộ tự hủy mã chưa chuyển, hoặc mã chờ chuyển quá 48 giờ tự hủy (lý do ghi ở reject_reason).
alter table donations drop constraint if exists donations_status_check;
alter table donations add constraint donations_status_check check (status in ('pending','claimed','confirmed','rejected','cancelled'));
