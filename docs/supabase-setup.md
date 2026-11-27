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
| `ADMIN_EMAILS` | `ban@gmail.com` |

Server tự chạy migration khi khởi động. Muốn có 24 sạp mẫu: `DATABASE_URL=… npm run db:seed`.
