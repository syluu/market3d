# Deploy lên server riêng bằng Docker (Postgres + MinIO)

Chạy Chợ 3D trên một máy Linux có Docker (vd. server kudos của công ty), **database và kho file tự dựng**:

```
Trình duyệt ──HTTPS──▶ proxy của công ty (giữ SSL) ──HTTP──▶ máy:8080 (nginx trong compose)
                                                              ├─ /public-images/*, /pending/*  → MinIO (ảnh, nhạc sân khấu)
                                                              └─ còn lại (trang, API, WebSocket) → app (Node, cổng 2567)
                                                                                                   └─ Postgres 16
Đăng nhập Google: vẫn qua Supabase Auth (project cũ).
```

Tất cả nằm trong `deploy/docker-compose.yml` (project `cho3d`): `app`, `postgres`, `minio`, `nginx`, `backup`.
Không dùng chung Postgres / MinIO của ứng dụng khác trên máy. Bản trên Render vẫn chạy như cũ với Supabase:
server chỉ dùng MinIO khi có đủ biến `S3_*`, không có thì dùng Supabase Storage.

## 1. Chuẩn bị

**Nhờ IT** (proxy HTTPS phía trước):
- Tên miền (vd. `cho3d.smartosc.com`) có HTTPS, chuyển tiếp về `IP-máy:8080`.
- **Bật WebSocket** cho tên miền đó: chuyển tiếp header `Upgrade` / `Connection`, read timeout ≥ 60 giây.
- Cho phép tải lên tới 25 MB (file nhạc sân khấu tối đa 20 MB).
- Máy được ra internet qua HTTPS tới `*.supabase.co`, Google, Google Chat webhook.

**Supabase** (Authentication → URL Configuration): thêm `https://cho3d.smartosc.com` (và `https://cho3d.smartosc.com/**`)
vào **Redirect URLs**, nếu không đăng nhập Google xong sẽ bị đưa về trang Render.

**Trên máy**: Docker 24+ có `docker compose`.

## 2. Cài lần đầu

```bash
git clone <repo> cho3d && cd cho3d/deploy
cp env.example .env
# Sửa .env: PUBLIC_HOST, POSTGRES_PASSWORD, MINIO_ROOT_PASSWORD (openssl rand -hex 24),
#           SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAILS
docker compose up -d --build
```

Kiểm tra:

```bash
docker compose ps                                   # app "healthy"
curl -s localhost:8080/healthz                      # {"ok":true,"db":"ok",...}
curl -s localhost:8080/api/config                   # imageBaseUrl = https://PUBLIC_HOST/public-images/
docker compose logs app | grep -E "storage|db\]"    # bucket sẵn sàng, đã chạy migration
```

App tự chạy migration và tự tạo bucket `public-images` (đọc công khai) và `pending` (riêng tư) khi khởi động.

## 3. Cập nhật phiên bản

```bash
cd cho3d && git pull && cd deploy && docker compose up -d --build
```

Chỉ container `app` được build lại; dữ liệu Postgres / MinIO nằm trong volume `cho3d_pgdata`, `cho3d_miniodata`.
Người đang trong chợ bị ngắt vài giây rồi tự vào lại.

## 4. Chuyển dữ liệu cũ từ Supabase (một lần, lúc chuyển hẳn)

> Làm đúng lúc chuyển (tắt hoặc chuyển hướng bản Render trước), nếu không đơn / lượt ủng hộ mới trên Render sẽ bị sót.
> Các lệnh dưới chưa chạy thử với project Supabase thật: chạy từng bước và đọc kết quả.

**Database.** App đã tạo bảng (bước 2); chỉ chép dữ liệu:

```bash
cd deploy
docker compose stop app
# Xóa dữ liệu mặc định app vừa tạo (giữ bảng và schema_migrations)
docker compose exec -T postgres psql -U cho3d -d cho3d -c "do \$\$ declare r record; begin
  for r in select tablename from pg_tables where schemaname='public' and tablename <> 'schema_migrations' loop
    execute format('truncate table %I cascade', r.tablename); end loop; end \$\$;"
# Chép dữ liệu (DATABASE_URL cũ của Supabase; pg_dump 17 đọc được Supabase Postgres 15 / 17)
docker run --rm postgres:17-alpine pg_dump "postgresql://...supabase..." \
    --schema=public --data-only --disable-triggers --no-owner --no-privileges --exclude-table=schema_migrations \
  | docker compose exec -T postgres psql -U cho3d -d cho3d
docker compose start app
```

Lỗi `unrecognized configuration parameter "transaction_timeout"` (pg_dump 17 → Postgres 16) bỏ qua được; lỗi khác thì dừng lại xem.

**File (ảnh, nhạc).** Supabase Storage có cổng S3: Dashboard → Storage → S3 Connection → tạo access key, chép endpoint.
DB chỉ lưu đường dẫn tương đối (`stalls/…`, `stage/…`), nên chép đủ file là ảnh cũ hiện đúng ở tên miền mới.

```bash
docker compose exec minio sh -c '
  mc alias set supa https://<project-ref>.supabase.co/storage/v1/s3 <access-key> <secret-key> --api s3v4 --path on &&
  mc alias set local http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" &&
  mc mirror supa/public-images local/public-images &&
  mc mirror supa/pending local/pending'
```

## 5. Sao lưu và khôi phục

- Container `backup` chạy `pg_dump` mỗi 24 giờ (lần đầu ngay khi khởi động) vào `deploy/backups/`, giữ 14 ngày
  (`BACKUP_KEEP_DAYS`). File thuộc root: đọc bằng `sudo`.
- Khôi phục:
  ```bash
  docker compose stop app
  gunzip -c backups/cho3d-YYYYMMDD-HHMMSS.sql.gz | docker compose exec -T postgres psql -U cho3d -d cho3d
  docker compose start app
  ```
  (Khôi phục vào DB trống: `docker compose down`, `docker volume rm cho3d_pgdata`, `docker compose up -d postgres`, rồi lệnh trên.)
- File trong MinIO không nằm trong bản sao lưu DB: nhờ IT snapshot máy, hoặc định kỳ `mc mirror local/public-images <nơi khác>`.

## 6. Theo dõi

```bash
docker compose logs -f app          # [stats] mỗi 5 giây khi có người: CCU, CPU, event loop, RAM
docker stats --no-stream            # CPU / RAM từng container (app giới hạn 2 CPU, 1 GB)
```

Trang quản trị MinIO chỉ mở ở localhost của máy (`127.0.0.1:9101`): `ssh -L 9101:127.0.0.1:9101 <máy>` rồi mở
http://localhost:9101 (đăng nhập bằng `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`).

## Ghi chú kỹ thuật

- **Upload:** trình duyệt gửi thẳng lên MinIO bằng presigned POST. Policy ký sẵn đúng một MIME (ảnh: `image/webp`,
  nhạc: MIME chuẩn theo đuôi) và cỡ tối đa (2 MB / 20 MB), nên MinIO từ chối file khác ngay khi nhận
  (Supabase làm việc này bằng luật của bucket). Vé hạn 2 giờ.
- **Signed URL** (xem banner chờ duyệt) ký theo `PUBLIC_HOST`; nginx luôn gửi Host này cho MinIO nên vẫn đúng dù proxy
  phía trước có đổi Host.
- File trong kho được trả kèm `X-Content-Type-Options: nosniff` và `Content-Security-Policy: sandbox`: cùng tên miền với
  chợ nhưng không bao giờ chạy như trang web.
- Chạy thử ở máy không có HTTPS: trong `.env` đặt `PUBLIC_SCHEME=http`, `PUBLIC_HOST=localhost:8080`.
