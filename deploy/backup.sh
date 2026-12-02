#!/bin/sh
# Chạy trong container backup: pg_dump mỗi 24 giờ (lần đầu ngay khi khởi động), xóa bản cũ hơn KEEP_DAYS ngày.
# Khôi phục: gunzip -c backups/cho3d-YYYYMMDD-HHMMSS.sql.gz | docker compose exec -T postgres psql -U cho3d -d cho3d
set -u
while true; do
  f="/backups/cho3d-$(date +%Y%m%d-%H%M%S).sql.gz"
  if pg_dump -h postgres -U cho3d -d cho3d --no-owner | gzip > "$f.tmp"; then
    mv "$f.tmp" "$f" && echo "[backup] $f ($(du -h "$f" | cut -f1))"
  else
    rm -f "$f.tmp"; echo "[backup] LỖI: pg_dump thất bại"
  fi
  find /backups -name 'cho3d-*.sql.gz' -mtime "+${KEEP_DAYS}" -delete
  sleep 86400
done
