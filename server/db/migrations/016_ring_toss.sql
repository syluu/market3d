-- Trò ném vòng cổ chai: mỗi lượt chơi đủ 5 vòng một dòng (server tự tính điểm). Bảng điểm trong chợ = điểm cao nhất
-- (bằng điểm thì ai đạt trước) + 10 lượt gần nhất. Tên chép lại lúc chơi (đổi tên sau không đổi bảng); khách: user_id null.
create table ring_toss_games (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  user_id  uuid references users(id) on delete set null,
  name     text not null check (char_length(name) between 1 and 60),
  score    smallint not null check (score between 0 and 15),
  hits     smallint not null check (hits between 0 and 5)
);
create index ring_toss_games_at on ring_toss_games (at desc);
create index ring_toss_games_top on ring_toss_games (score desc, at asc);
