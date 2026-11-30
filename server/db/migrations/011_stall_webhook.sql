-- Webhook Google Chat của sạp: người mua báo đã chuyển khoản → server gửi tin vào Space của người bán. null = không gửi.
alter table stalls add column notify_webhook text check (char_length(notify_webhook) <= 600);
