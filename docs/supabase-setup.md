# Cài Supabase cho Chợ 3D

## 1. Tạo project
1. https://supabase.com → New project → region **Southeast Asia (Singapore)**.
2. Project Settings → API: chép **Project URL** (`SUPABASE_URL`) và **anon / publishable key** (`SUPABASE_ANON_KEY`).
3. Project Settings → Database → Connection string → **Session pooler** (cổng 5432): chép vào `DATABASE_URL`, thay `[YOUR-PASSWORD]` bằng mật khẩu DB.
4. Project Settings → JWT Keys: bảo đảm project dùng **khóa ký bất đối xứng (JWT signing keys)**. Server kiểm tra token qua JWKS, không dùng JWT secret cũ. Project tạo trước 2025 có thể cần bấm "Migrate JWT secret" rồi "Rotate keys".

## 2. Google OAuth
1. Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → **Web application**.
2. Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Supabase → Authentication → Sign In / Providers → **Google** → bật, dán Client ID và Client Secret.
4. Supabase → Authentication → URL Configuration:
   - Site URL: `https://<tên-service>.onrender.com`
   - Redirect URLs: thêm `http://localhost:5173/**` và `https://<tên-service>.onrender.com/**`
5. Authentication → Sign In / Providers → **Email**: tắt. Server chỉ chấp nhận token đăng nhập Google.

## 3. Biến môi trường
Local: tạo `.env.local` (không commit) rồi chạy `set -a; . ./.env.local; set +a; npm run dev`.
Render: Dashboard → service → Environment.

| Biến | Ví dụ |
|---|---|
| `DATABASE_URL` | `postgresql://postgres.<ref>:<mật khẩu>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | `eyJ…` hoặc `sb_publishable_…` |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_…` (hoặc khóa `service_role` dạng `eyJ…`). **Chỉ đặt ở server** |
| `ADMIN_EMAILS` | `ban@gmail.com` |

Server tự chạy migration khi khởi động. Muốn có 24 sạp mẫu: `DATABASE_URL=… npm run db:seed`.

## 4. Ảnh sản phẩm và menu (Storage)

1. Lấy khóa bí mật: Supabase → **Project Settings → API Keys**.
   - Tab **API Keys** → mục **Secret keys** → bấm hiện rồi chép khóa `sb_secret_…`.
   - Project cũ dùng tab **Legacy API Keys** → khóa **`service_role`** (`eyJ…`).
   - Dùng một trong hai.
2. Đặt `SUPABASE_SERVICE_ROLE_KEY=…` vào `.env.local` khi chạy local, và vào Render → service → **Environment** khi deploy.
   Khóa này bỏ qua mọi quyền trong project, nên **không** dán vào chat, không commit, không đặt trong code client.
   Server chỉ dùng khóa này để gọi Storage, và `/api/config` không bao giờ trả khóa này xuống client.
3. Khi khởi động, server tự tạo (hoặc cập nhật) hai bucket:
   - `public-images` (công khai): ảnh sản phẩm, ảnh menu, banner đã duyệt.
   - `pending` (riêng tư): banner chờ duyệt. Không ai đọc trực tiếp được; server (khóa service role) tạo link xem trước hạn 10 phút cho người bán và admin. Khi admin duyệt, server chép file sang `public-images` rồi xóa bản trong `pending`.
     Kiểm tra bằng mắt: bucket `pending` trong Supabase → Storage phải có biểu tượng khóa (Private). Nếu đang để Public (ai đó bật tay), server sẽ đặt lại về riêng tư ở lần khởi động sau (`ensureBuckets`).
   - Cả hai giới hạn 2 MB mỗi file và chỉ nhận `image/webp`, `image/jpeg`, `image/png`.
   - Log khi xong: `[storage] Bucket public-images và pending đã sẵn sàng`.
4. Thiếu khóa: trang `/seller/` vẫn sửa được sản phẩm nhưng không upload được ảnh (`/api/uploads` trả 503).
5. Mỗi 24 giờ (lần đầu là 5 phút sau khi khởi động), server xóa ảnh trong `public-images/stalls/` cũ hơn 24 giờ mà không gắn với sản phẩm, menu hay banner đã duyệt nào, và file trong `pending/stalls/` cũ hơn 24 giờ mà không còn là banner chờ duyệt của sạp nào. Đặt `IMAGE_CLEANUP=0` để tắt.
6. Lỗi thường gặp:
   - Log `[storage] Chưa tạo/cập nhật được bucket …` → khóa sai, hoặc dán nhầm anon key. Nếu đang dùng `sb_secret_…` mà vẫn lỗi 401/403, thử khóa `service_role` ở tab Legacy.
   - Upload trên trình duyệt báo `HTTP 4xx` → mở DevTools → Network, xem request `PUT …/object/upload/sign/…` để biết lý do.
