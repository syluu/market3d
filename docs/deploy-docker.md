# Deploy lên server riêng bằng Docker (Postgres + MinIO)

Chạy Chợ 3D trên một máy Linux có Docker (vd. server kudos của công ty), **database và kho file tự dựng**:

```
Trình duyệt ──HTTPS──▶ proxy của công ty (giữ SSL) ──HTTP──▶ máy:8080 (nginx trong compose)
                                                              ├─ /public-images/*, /pending/*  → MinIO (ảnh, nhạc sân khấu)
                                                              └─ còn lại (trang, API, WebSocket) → app (Node, cổng 2567)
                                                                                                   └─ Postgres 16
Đăng nhập: SSO công ty (Keycloak, đặt KC_*) hoặc Google qua Supabase Auth (project cũ).
```

Tất cả nằm trong `deploy/docker-compose.yml` (project `cho3d`): `app`, `postgres`, `minio`, `nginx`, `backup`.
Không dùng chung Postgres / MinIO của ứng dụng khác trên máy. Bản trên Render vẫn chạy như cũ với Supabase:
server chỉ dùng MinIO khi có đủ biến `S3_*`, không có thì dùng Supabase Storage.

## 1. Chuẩn bị

**Nhờ IT** (proxy HTTPS phía trước):
- Tên miền (vd. `cho3d.smartosc.com`) có HTTPS, chuyển tiếp về `IP-máy:8080`.
- **Bật WebSocket** cho tên miền đó: chuyển tiếp header `Upgrade` / `Connection`, read timeout ≥ 60 giây.
- Cho phép tải lên tới 25 MB (file nhạc sân khấu tối đa 20 MB).
- Máy được ra internet qua HTTPS tới máy chủ đăng nhập (Keycloak của công ty; Google trực tiếp: `oauth2.googleapis.com`,
  `www.googleapis.com`; hoặc `*.supabase.co`), Google Chat webhook.

**Đăng nhập — chọn một:**

- **SSO công ty (Keycloak)**, không cần Supabase. Nhờ đội SSO tạo 2 client:
  - client **web**: public, PKCE S256, tắt Direct Access Grants; Redirect URI đúng từng ký tự
    `https://cho3d.smartosc.com/`, `…/seller/`, `…/admin/`, `…/silent-check-sso.html`; Post logout redirect `https://cho3d.smartosc.com/`;
    Web origin `https://cho3d.smartosc.com`; token có claim `email` (và `name`).
  - client **api**: chỉ để làm audience; **audience mapper** trên client web thêm client api vào `aud`.

  Rồi đặt trong `.env`: `KC_ISSUER=https://<máy chủ SSO>/realms/<realm>`, `KC_CLIENT_ID=<client web>`, `KC_AUDIENCE=<client api>`.
  Trình duyệt giữ token trong bộ nhớ (không localStorage), tự làm mới; đã đăng nhập SSO (vd. qua proxy của công ty, cùng realm)
  thì vào chợ không phải đăng nhập lại. Người dùng nhận theo **email**: tài khoản chuyển từ bản Supabase sang (mục 4) giữ nguyên sạp,
  đơn, quyền. Kiểm tra: `curl https://<máy chủ SSO>/realms/<realm>/.well-known/openid-configuration` từ trong container app.
- **Google trực tiếp** (không cần Supabase, không cần đội SSO) — xem mục "Đăng nhập Google trực tiếp" bên dưới.
  Đặt trong `.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SESSION_SECRET` (và nên có `GOOGLE_HD`).
- **Google qua Supabase Auth** (Authentication → URL Configuration): thêm `https://cho3d.smartosc.com` (và `https://cho3d.smartosc.com/**`)
  vào **Redirect URLs**, nếu không đăng nhập Google xong sẽ bị đưa về trang Render.

Thứ tự ưu tiên khi đặt nhiều cách: `KC_ISSUER` (Keycloak) → `GOOGLE_CLIENT_ID` (Google trực tiếp) → `SUPABASE_URL` (Google qua Supabase).

### Đăng nhập Google trực tiếp

Server chợ tự làm OAuth client với Google (Authorization Code + PKCE, `server/googleAuth.ts`); trình duyệt chỉ cần vào được
`accounts.google.com`. Phiên đăng nhập do server cấp: cookie httpOnly 30 ngày (trượt, tối đa 90 ngày), DB chỉ lưu băm (bảng `auth_sessions`);
trình duyệt giữ access token 15 phút trong bộ nhớ, tự xin mới qua `/auth/refresh`.

1. **Google Cloud Console** (đăng nhập bằng tài khoản Google Workspace của công ty): tạo project. Nếu chọn được Organization
   của công ty thì OAuth consent screen chọn **Internal** (chỉ tài khoản công ty đăng nhập được); không thì **External** và bấm
   **Publish app** (In production — scope cơ bản không cần Google duyệt). Scope: `openid`, `email`, `profile`.
2. **Credentials → Create credentials → OAuth client ID → Web application**. Authorized redirect URI (đúng từng ký tự):
   `https://<PUBLIC_HOST>/auth/google/callback`. Không cần Authorized JavaScript origins.
3. `.env`:
   ```
   GOOGLE_CLIENT_ID=<…>.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=<…>
   AUTH_SESSION_SECRET=<openssl rand -hex 32>   # đổi khóa = mọi người phải đăng nhập lại
   GOOGLE_HD=smartosc.com                       # nên đặt: chỉ nhận tài khoản Workspace của tên miền này
   ALLOWED_EMAIL_DOMAINS=smartosc.com
   ```
   Redirect URI mặc định là `PUBLIC_URL` + `/auth/google/callback` (compose tự đặt `PUBLIC_URL`); khác thì đặt `GOOGLE_REDIRECT_URI`.
4. `docker compose up -d --build`, rồi `docker compose logs app | grep '\[auth\]'` phải thấy `Đăng nhập Google trực tiếp: client …`.
   Kiểm tra máy ra được Google: `docker compose exec app node -e "fetch('https://www.googleapis.com/oauth2/v3/certs').then(r=>console.log(r.status))"` → `200`.

Người dùng nhận theo **ID Google** rồi tới **email**: tài khoản cũ từ bản Google qua Supabase giữ nguyên sạp, đơn, quyền.
Thu hồi đăng nhập của ai đó ngay: `delete from auth_sessions where email = '…';` (hoặc khóa tài khoản trong trang quản trị).

**Trên máy**: Docker 24+ có `docker compose`.

## 2. Cài lần đầu

```bash
git clone <repo> cho3d && cd cho3d/deploy
cp env.example .env
# Sửa .env: PUBLIC_HOST, POSTGRES_PASSWORD, MINIO_ROOT_PASSWORD (openssl rand -hex 24),
#           KC_ISSUER, KC_CLIENT_ID, KC_AUDIENCE (SSO) hoặc GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SESSION_SECRET
#           (Google trực tiếp) hoặc SUPABASE_URL, SUPABASE_ANON_KEY (Google qua Supabase); ADMIN_EMAILS
#           (tùy chọn) ALLOWED_EMAIL_DOMAINS, BID_EMAIL_DOMAINS, BACKUP_* — xem mục 5 và "Ai được vào chợ"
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

**Bản vá bảo mật của image** (Node `node:22-bookworm-slim`, `postgres:16-alpine`, `nginx:1.30-alpine` là tag trôi: lệnh trên
không tự tải bản mới). Mỗi tháng, hoặc khi Node / PostgreSQL / nginx ra bản vá:

```bash
cd cho3d/deploy && docker compose pull --ignore-pull-failures && docker compose build --pull && docker compose up -d
docker compose exec app node -v          # vd. ≥ v22.24.0 (vá 12/2026)
docker compose exec postgres postgres -V # vd. ≥ 16.16 (vá 11/2026)
```

Bản minor của PostgreSQL (16.x → 16.y) không cần dump / restore. Lưu ý: image MinIO community đã ngừng phát hành (10/2025),
`--ignore-pull-failures` để lỗi tải `minio` (nếu Docker Hub không còn image) không chặn các image khác; container đang chạy không bị ảnh hưởng.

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

Container `backup` (image `cho3d-backup` build từ `deploy/backup.Dockerfile`: `pg_dump` 16 + `mc` + `rclone` + `curl`)
chạy `deploy/backup.sh` 1 phút sau khi khởi động rồi mỗi 24 giờ. Không cần đặt thêm biến nào; mỗi lần:

1. **DB:** `pg_dump` ra file tạm, kiểm tra (`gzip -t`, có dòng `PostgreSQL database dump complete` ở cuối, ≥ 1 KB) rồi
   mới đổi tên thành `deploy/backups/cho3d-YYYYMMDD-HHMMSS.sql.gz`. `pg_dump` lỗi giữa chừng → không có file cụt.
2. **Dọn bản cũ** chỉ sau khi bước 1 thành công: xóa bản cũ hơn `BACKUP_KEEP_DAYS` ngày (mặc định 14) nhưng luôn giữ
   `BACKUP_KEEP_MIN` bản mới nhất (mặc định 7). DB lỗi nhiều ngày liền thì bản tốt cuối cùng vẫn còn.
3. **MinIO** (ảnh, nhạc sân khấu): `mc mirror` mọi bucket vào `deploy/backups/minio/<bucket>/`. Chỉ thêm / cập nhật,
   không xóa theo nguồn: file bị xóa nhầm ở MinIO vẫn còn trong bản sao lưu.
4. **Ra ngoài máy (nên bật):** `deploy/backups/` nằm cùng máy với DB, máy hỏng ổ là mất cả hai. Đặt trong `.env`:
   - `BACKUP_RCLONE_REMOTE=<remote>:<thư mục>` (Google Drive, S3, SFTP…): tạo cấu hình bằng
     `docker compose run --rm --entrypoint rclone backup config` (lưu vào `deploy/rclone/rclone.conf`); hoặc
   - `BACKUP_S3_URL`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_S3_PATH=<bucket>/<thư mục>` (S3 / MinIO khác).

   Bản DB được `copy` lên `…/db/`, ảnh lên `…/minio/`; bản đã chép ra ngoài không bị xóa theo việc dọn bản cũ trên máy
   (đặt vòng đời / lifecycle ở nơi nhận nếu muốn tự xóa). Không đặt → log ghi "bản sao lưu CHỈ nằm trên máy này".
5. **Báo lỗi:** `BACKUP_ALERT_WEBHOOK=<link Incoming Webhook Google Chat>` → bước nào lỗi (DB, MinIO, chép ra ngoài)
   là có tin vào Space. Lần thành công gần nhất ghi ở `backups/.last-success`, bước lỗi gần nhất ở `backups/.last-error`.

Sau khi đổi biến trong `.env`: `docker compose up -d backup`. Sao lưu ngay một lần (vd. trước khi cập nhật):

```bash
docker compose exec backup sh /backup.sh once && docker compose logs --tail 20 backup
```

File trong `deploy/backups/` thuộc root: đọc bằng `sudo`.

### Khôi phục DB

```bash
cd deploy
docker compose stop app backup
# Đè lên DB đang có (bảng trùng tên sẽ báo lỗi): nên khôi phục vào DB trống như dưới.
docker compose exec -T postgres psql -U cho3d -d postgres -c "drop database cho3d with (force)" -c "create database cho3d owner cho3d"
gunzip -c backups/cho3d-YYYYMMDD-HHMMSS.sql.gz | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U cho3d -d cho3d
docker compose start app backup
```

Bản lấy từ ngoài máy: tải file `.sql.gz` về `deploy/backups/` (vd. `rclone copy <remote>:<thư mục>/db/<file> backups/`
hoặc `mc cp`) rồi làm như trên.

### Khôi phục ảnh MinIO

```bash
docker compose exec backup sh -c 'mc alias set cho3d http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" &&
  mc mirror --overwrite /backups/minio/public-images cho3d/public-images &&
  mc mirror --overwrite /backups/minio/pending cho3d/pending'
```

(Bucket chưa có thì cứ khởi động app trước: app tự tạo bucket và quyền đọc công khai.)

### Diễn tập khôi phục hằng tháng (~15 phút)

Bản sao lưu chưa từng khôi phục thử thì chưa chắc dùng được. Mỗi tháng một lần:

- [ ] `cat backups/.last-success` là hôm nay / hôm qua; `ls -lh backups/` có đủ bản ≈ 14 ngày, cỡ file không tụt bất thường.
- [ ] Nếu đã bật chép ra ngoài: thấy bản mới nhất ở nơi nhận (`rclone ls <remote>:<thư mục>/db | tail` hoặc `mc ls`).
- [ ] Khôi phục bản mới nhất vào DB tạm, không đụng DB thật:
  ```bash
  docker compose exec -T postgres createdb -U cho3d cho3d_restore_test
  gunzip -c backups/<bản mới nhất>.sql.gz | docker compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U cho3d -d cho3d_restore_test
  docker compose exec -T postgres psql -U cho3d -d cho3d_restore_test -c "select count(*) from stalls" -c "select count(*) from orders" -c "select max(name) from schema_migrations"
  docker compose exec -T postgres dropdb -U cho3d cho3d_restore_test
  ```
  Số sạp / đơn khớp gần đúng với trang quản trị; migration mới nhất có mặt.
- [ ] Ảnh: chọn ngẫu nhiên vài ảnh sản phẩm trong chợ, thấy file tương ứng trong `backups/minio/public-images/`.
- [ ] Thử cảnh báo: `docker compose exec -e PGHOST=khong-co backup sh /backup.sh once` phải báo lỗi ở bước `pg_dump`
  và có tin vào Space của `BACKUP_ALERT_WEBHOOK` (`backups/.last-error` ghi bước lỗi; lần chạy tốt kế tiếp sẽ xóa nó).
- [ ] Ghi lại ngày diễn tập và thời gian khôi phục vào sổ vận hành.

## Ai được vào chợ (giới hạn tên miền email)

Mặc định mọi tài khoản Google đăng nhập được (như trước). Hai biến trong `.env` (cách nhau dấu phẩy, không phân biệt
hoa thường, so khớp đúng tên miền — `mail.smartosc.com` không tính là `smartosc.com`):

| Biến | Tác dụng |
|---|---|
| `ALLOWED_EMAIL_DOMAINS=smartosc.com` | Chỉ email thuộc các tên miền này đăng nhập được (chợ, `/seller`, `/admin`). Người khác thấy "Chợ chỉ dành cho email @smartosc.com". Đúng **một** tên miền thì nút đăng nhập Google còn gợi ý luôn tài khoản công ty (`hd`). |
| `BID_EMAIL_DOMAINS=smartosc.com` | Chỉ các tên miền này được trả giá đấu giá và ủng hộ; người khác vẫn dạo, mua hàng. |

Đổi biến xong: `docker compose up -d app`. Admin trong `ADMIN_EMAILS` cũng phải thuộc tên miền được phép.

`PUBLIC_URL` được compose đặt sẵn bằng `PUBLIC_SCHEME://PUBLIC_HOST`: link trong tin Google Chat lấy từ đây. Khi chạy thật
(`NODE_ENV=production`) mà thiếu biến này, server không lấy địa chỉ theo header của request (có thể bị giả) — tin gửi
không kèm link và log cảnh báo một lần.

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
