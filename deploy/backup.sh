#!/bin/sh
# Sao lưu Chợ 3D (chạy trong container backup, xem docker-compose.yml và docs/deploy-docker.md mục "Sao lưu và khôi phục").
#
#   sh /backup.sh          vòng lặp: sao lưu 1 phút sau khi khởi động rồi mỗi BACKUP_INTERVAL_SECONDS giây (mặc định 24 giờ)
#   sh /backup.sh once     sao lưu một lần, lỗi thì cũng báo (chạy tay: docker compose exec backup sh /backup.sh once)
#
# Mỗi lần:
#   1. pg_dump → file tạm → kiểm tra (gzip -t, có dòng "dump complete" ở cuối, đủ BACKUP_MIN_BYTES) → mới đổi tên thành
#      backups/cho3d-YYYYMMDD-HHMMSS.sql.gz. pg_dump lỗi giữa chừng (pipefail) thì không bao giờ có file .sql.gz cụt.
#   2. Chỉ khi bước 1 thành công mới dọn bản cũ: xóa bản cũ hơn BACKUP_KEEP_DAYS ngày nhưng LUÔN giữ BACKUP_KEEP_MIN bản mới nhất.
#   3. Ảnh / nhạc trong MinIO: mc mirror mọi bucket vào backups/minio/ (chỉ thêm / cập nhật, không xóa theo nguồn).
#   4. Tùy chọn, chép ra ngoài máy: BACKUP_RCLONE_REMOTE (rclone copy) và / hoặc BACKUP_S3_URL (mc). Không đặt → bỏ qua, ghi log.
#   5. Bước nào lỗi → POST tin Google Chat tới BACKUP_ALERT_WEBHOOK (nếu đặt).
set -eu
set -o pipefail

DIR="${BACKUP_DIR:-/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-${KEEP_DAYS:-14}}"
KEEP_MIN="${BACKUP_KEEP_MIN:-7}"
MIN_BYTES="${BACKUP_MIN_BYTES:-1024}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
PGHOST="${PGHOST:-postgres}"
PGUSER="${PGUSER:-cho3d}"
PGDATABASE="${PGDATABASE:-cho3d}"
MINIO_URL="${MINIO_URL:-http://minio:9000}"
export PGHOST PGUSER PGDATABASE
# mc lưu cấu hình alias ở đây (không cần ổ ghi trong $HOME).
export MC_CONFIG_DIR="${MC_CONFIG_DIR:-/tmp/.mc}"

log() { echo "[backup] $(date '+%Y-%m-%d %H:%M:%S') $*"; }
has() { command -v "$1" >/dev/null 2>&1; }

# ---- Báo lỗi qua Google Chat (BACKUP_ALERT_WEBHOOK = link Incoming Webhook) ----
alert() {
  url="${BACKUP_ALERT_WEBHOOK:-}"
  if [ -z "$url" ]; then log "(chưa đặt BACKUP_ALERT_WEBHOOK, không gửi cảnh báo)"; return 0; fi
  # Chuỗi JSON: thoát \ và " ; xuống dòng thành \n.
  text=$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | awk 'BEGIN{ORS="\\n"} {print}')
  body="{\"text\": \"$text\"}"
  if has curl; then
    curl -fsS -m 15 -H 'Content-Type: application/json; charset=UTF-8' -d "$body" "$url" >/dev/null \
      || log "Không gửi được cảnh báo Google Chat"
  else
    wget -q -T 15 -O /dev/null --header 'Content-Type: application/json; charset=UTF-8' --post-data "$body" "$url" \
      || log "Không gửi được cảnh báo Google Chat"
  fi
}

# ---- 1. Dump DB ----
dump_db() {
  ts=$(date +%Y%m%d-%H%M%S)
  out="$DIR/cho3d-$ts.sql.gz"
  tmp="$DIR/.cho3d-$ts.sql.gz.tmp" # lỗi → trap trong run_once xóa file tạm
  STEP="pg_dump"
  pg_dump --no-owner | gzip > "$tmp"
  STEP="kiểm tra file dump"
  gzip -t "$tmp"
  size=$(wc -c < "$tmp" | tr -d ' ')
  if [ "$size" -lt "$MIN_BYTES" ]; then
    echo "file dump chỉ $size byte (< BACKUP_MIN_BYTES=$MIN_BYTES)" >&2
    return 1
  fi
  # pg_dump dạng chữ luôn kết thúc bằng "-- PostgreSQL database dump complete"; thiếu dòng này = dump bị cắt.
  if ! gunzip -c "$tmp" | tail -n 20 | grep -q 'PostgreSQL database dump complete'; then
    echo "file dump thiếu dòng kết thúc của pg_dump (bị cắt?)" >&2
    return 1
  fi
  mv "$tmp" "$out"
  log "DB: $out ($(du -h "$out" | cut -f1))"
}

# ---- 2. Dọn bản DB cũ (chỉ gọi sau khi dump thành công) ----
prune_db() {
  STEP="dọn bản cũ"
  n=0
  # Tên file có thời gian dạng YYYYMMDD-HHMMSS → sắp xếp chữ = sắp xếp theo thời gian, mới nhất trước.
  for f in $(ls -1 "$DIR"/cho3d-*.sql.gz 2>/dev/null | sort -r); do
    n=$((n + 1))
    if [ "$n" -le "$KEEP_MIN" ]; then continue; fi
    if [ -n "$(find "$f" -mtime "+$KEEP_DAYS" 2>/dev/null)" ]; then rm -f "$f"; log "Đã xóa bản cũ $(basename "$f")"; fi
  done
}

# ---- 3. MinIO (ảnh, nhạc sân khấu) ----
backup_minio() {
  if [ -z "${MINIO_ROOT_USER:-}" ] || [ -z "${MINIO_ROOT_PASSWORD:-}" ]; then log "MinIO: chưa có MINIO_ROOT_USER/PASSWORD, bỏ qua"; return 0; fi
  if ! has mc; then log "MinIO: không có lệnh mc trong container (xem backup.Dockerfile), bỏ qua"; return 0; fi
  STEP="MinIO mirror"
  mc alias set cho3d "$MINIO_URL" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
  mkdir -p "$DIR/minio"
  for b in $(mc ls cho3d | awk '{print $NF}' | tr -d '/'); do
    # Không --remove: file bị xóa nhầm ở MinIO vẫn còn trong bản sao lưu.
    mc mirror --quiet --overwrite "cho3d/$b" "$DIR/minio/$b" >/dev/null
  done
  log "MinIO: $DIR/minio ($(du -sh "$DIR/minio" | cut -f1))"
}

# ---- 4. Chép ra ngoài máy (tùy chọn) ----
offsite() {
  copied=0
  if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
    STEP="rclone copy"
    has rclone || { echo "đặt BACKUP_RCLONE_REMOTE nhưng container không có rclone" >&2; return 1; }
    # copy (không sync): bản đã chép ra ngoài không bị xóa theo việc dọn bản cũ ở máy này.
    rclone copy "$DIR/$(basename "$out")" "$BACKUP_RCLONE_REMOTE/db/"
    if [ -d "$DIR/minio" ]; then rclone copy "$DIR/minio" "$BACKUP_RCLONE_REMOTE/minio/"; fi
    log "Ngoài máy: đã chép lên $BACKUP_RCLONE_REMOTE"
    copied=1
  fi
  if [ -n "${BACKUP_S3_URL:-}" ]; then
    STEP="chép S3 ngoài máy"
    has mc || { echo "đặt BACKUP_S3_URL nhưng container không có mc" >&2; return 1; }
    mc alias set offsite "$BACKUP_S3_URL" "${BACKUP_S3_ACCESS_KEY:?thiếu BACKUP_S3_ACCESS_KEY}" "${BACKUP_S3_SECRET_KEY:?thiếu BACKUP_S3_SECRET_KEY}" >/dev/null
    dest="offsite/${BACKUP_S3_PATH:?thiếu BACKUP_S3_PATH (bucket/thư mục)}"
    mc cp --quiet "$out" "$dest/db/" >/dev/null
    if [ -d "$DIR/minio" ]; then mc mirror --quiet --overwrite "$DIR/minio" "$dest/minio" >/dev/null; fi
    log "Ngoài máy: đã chép lên S3 $BACKUP_S3_URL/$BACKUP_S3_PATH"
    copied=1
  fi
  if [ "$copied" = 1 ]; then return 0; fi
  log "Ngoài máy: chưa đặt BACKUP_RCLONE_REMOTE / BACKUP_S3_URL → bản sao lưu CHỈ nằm trên máy này"
}

# Lỗi (gọi từ trap EXIT): ghi tên bước vào $DIR/.last-error, log, báo Google Chat.
on_fail() {
  echo "$STEP" > "$DIR/.last-error" 2>/dev/null || true
  log "LỖI ở bước: $STEP"
  alert "⚠️ *Sao lưu Chợ 3D LỖI* (máy $(hostname 2>/dev/null || echo '?'), $(date '+%Y-%m-%d %H:%M'))
Bước lỗi: $STEP
Xem log: docker compose logs --tail 100 backup"
}

# Một lần sao lưu đầy đủ. set -e: lỗi ở bất kỳ lệnh nào dừng ngay; trap EXIT xóa file tạm và báo lỗi (kể cả lỗi bất ngờ).
run_once() {
  mkdir -p "$DIR"
  STEP="bắt đầu"
  rm -f "$DIR/.last-error"
  trap 'rc=$?; rm -f "$DIR"/.cho3d-*.tmp; if [ "$rc" -ne 0 ]; then on_fail; fi' EXIT
  dump_db
  prune_db
  backup_minio
  offsite
  date '+%Y-%m-%d %H:%M:%S' > "$DIR/.last-success"
}

if [ "${1:-}" = "once" ]; then
  run_once
  exit 0
fi

# Lần đầu chờ một chút: lúc vừa `docker compose up`, app có thể chưa chạy xong migration (DB rỗng → dump quá nhỏ → báo lỗi nhầm).
sleep "${BACKUP_FIRST_DELAY_SECONDS:-60}"
while true; do
  # Chạy trong tiến trình con để set -e có hiệu lực đầy đủ (trong `if` thì sh tắt set -e).
  # Lỗi thì tiến trình con đã tự ghi log và báo Google Chat; vòng lặp chỉ việc chờ lần sau.
  if sh "$0" once; then log "Xong."; fi
  sleep "$INTERVAL"
done
