-- Thầy Tarot AI: số lượt mỗi người đã xem bằng AI trong ngày (giờ Việt Nam). Giới hạn mỗi người / cả chợ một ngày do admin
-- đặt trong Cài đặt (tarot_ai_limit). Lượt gọi model lỗi được trả lại (n − 1). Giữ dòng cũ để xem lại; mỗi ngày tối đa vài nghìn dòng.
create table tarot_ai_usage (
  day      date not null,
  user_id  uuid not null references users(id) on delete cascade,
  n        integer not null check (n >= 0),
  primary key (day, user_id)
);
