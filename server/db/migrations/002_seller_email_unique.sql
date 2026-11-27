-- Mỗi email người bán chỉ gắn với một sạp đang hoạt động; index duy nhất thay cho index thường ở 001.
drop index if exists stalls_seller_email;
create unique index stalls_seller_email_active on stalls (lower(seller_email))
  where deleted_at is null and seller_email is not null;
