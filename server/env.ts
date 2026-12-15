import type { S3Config } from "./s3ImageStore.ts";

/** Đọc biến môi trường một lần. Thiếu biến nào thì tính năng tương ứng bị tắt (server vẫn chạy). */
export function parseEmails(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/** "smartosc.com, @Foo.vn" → {"smartosc.com", "foo.vn"}: tên miền email, bỏ @ đầu, chữ thường. */
export function parseDomains(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase().replace(/^@+/, "")).filter(Boolean));
}

/** URL công khai của chợ (PUBLIC_URL → RENDER_EXTERNAL_URL), bỏ / cuối; "" nếu chưa đặt. */
export function configuredPublicUrl(e: NodeJS.ProcessEnv = process.env): string {
  return (e.PUBLIC_URL || e.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "");
}

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  supabaseUrl: (process.env.SUPABASE_URL ?? "").replace(/\/+$/, ""),
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? "",
  /** Khóa service role / Secret key của Supabase. CHỈ dùng ở server cho Storage, không bao giờ gửi xuống client. */
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  /** IMAGE_CLEANUP=0 tắt job dọn ảnh mồ côi mỗi 24 giờ. */
  imageCleanup: process.env.IMAGE_CLEANUP !== "0",
  adminEmails: parseEmails(process.env.ADMIN_EMAILS),
  /**
   * ALLOWED_EMAIL_DOMAINS (vd. "smartosc.com"): chỉ email thuộc các tên miền này đăng nhập được (chợ, trang người bán, quản trị).
   * Để trống = mọi tài khoản Google (như trước).
   */
  allowedEmailDomains: parseDomains(process.env.ALLOWED_EMAIL_DOMAINS),
  /** BID_EMAIL_DOMAINS: chỉ các tên miền này được trả giá đấu giá và ủng hộ; người khác vẫn dạo và mua. Trống = ai cũng được. */
  bidEmailDomains: parseDomains(process.env.BID_EMAIL_DOMAINS),
  /** Cho khách (không token) vào chợ dù đã cấu hình Supabase — CHỈ dùng khi chạy bot load test. */
  allowGuests: process.env.ALLOW_GUESTS === "1",
  /**
   * Kho file S3 / MinIO (tự dựng). Đủ 4 biến thì dùng thay Supabase Storage; thiếu thì vẫn dùng Supabase như cũ.
   * S3_ENDPOINT: server gọi kho (vd. http://minio:9000). S3_PUBLIC_URL: origin trình duyệt dùng (vd. https://cho3d.smartosc.com).
   */
  s3: s3Config(process.env),
  /**
   * SSO công ty (Keycloak): đặt KC_ISSUER (+ KC_CLIENT_ID, KC_AUDIENCE) thì đăng nhập bằng Keycloak thay cho Supabase Auth.
   * Không đặt = đăng nhập Google qua Supabase như cũ.
   */
  keycloak: keycloakConfig(process.env),
  /**
   * Đăng nhập Google trực tiếp (không qua Supabase): đặt GOOGLE_CLIENT_ID (+ GOOGLE_CLIENT_SECRET, AUTH_SESSION_SECRET).
   * Đặt KC_ISSUER thì Keycloak được ưu tiên, các biến này bị bỏ qua. Xem server/googleAuth.ts.
   */
  google: googleConfig(process.env),
  /** Khóa OpenRouter cho thầy Tarot AI (server/tarot.ts). Trống = AI tắt, lều Tarot dùng lời giải cố định. Chỉ ở server. */
  openRouterKey: (process.env.OPENROUTER_API_KEY ?? "").trim(),
};

export interface KeycloakConfig {
  /** https://sso.example.com/realms/<realm> (không có / cuối) */
  issuer: string;
  /** Gốc máy chủ Keycloak cho keycloak-js, vd. https://sso.example.com */
  url: string;
  realm: string;
  /** Client public mà trình duyệt dùng để đăng nhập (vd. marketonline-web-prod). Token phải có azp = client này. */
  clientId: string;
  /** Client của API (vd. marketonline-api-prod): phải có trong claim aud (audience mapper). */
  audience: string;
}

/** Đọc KC_*: không đặt KC_ISSUER → null; đặt mà thiếu / sai dạng → báo lỗi ngay khi khởi động (cấu hình hỏng thì không chạy). */
export function keycloakConfig(e: NodeJS.ProcessEnv): KeycloakConfig | null {
  const issuer = e.KC_ISSUER?.trim().replace(/\/+$/, "");
  if (!issuer) return null;
  const m = /^(https?:\/\/[^/]+(?:\/[^/]+)*?)\/realms\/([^/?#]+)$/.exec(issuer);
  if (!m) throw new Error(`KC_ISSUER phải có dạng https://<máy chủ>/realms/<realm>, đang là "${issuer}"`);
  const clientId = e.KC_CLIENT_ID?.trim(), audience = e.KC_AUDIENCE?.trim();
  if (!clientId || !audience) throw new Error("Đã đặt KC_ISSUER thì phải đặt cả KC_CLIENT_ID và KC_AUDIENCE");
  return { issuer, url: m[1], realm: decodeURIComponent(m[2]), clientId, audience };
}

export interface GoogleConfig {
  /** OAuth client (Web application) tạo trên Google Cloud Console. */
  clientId: string;
  /** Chỉ ở server, không bao giờ gửi xuống trình duyệt. */
  clientSecret: string;
  /** Phải trùng từng ký tự với "Authorized redirect URI" khai trên Google, vd. https://cho3d.example.com/auth/google/callback */
  redirectUri: string;
  /** Khóa bí mật (≥ 32 ký tự) để server ký access token và cookie đăng nhập của chính nó. Đổi khóa = mọi người phải đăng nhập lại. */
  sessionSecret: string;
  /** GOOGLE_HD: chỉ nhận tài khoản Google Workspace của tên miền này (claim hd của Google). "" = không bắt buộc. */
  hd: string;
}

/**
 * Đọc GOOGLE_*: không đặt GOOGLE_CLIENT_ID → null (tắt). Đặt mà thiếu / sai → báo lỗi ngay khi khởi động.
 * Redirect URI: GOOGLE_REDIRECT_URI, không có thì PUBLIC_URL + /auth/google/callback.
 */
export function googleConfig(e: NodeJS.ProcessEnv): GoogleConfig | null {
  const clientId = e.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return null;
  const clientSecret = e.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientSecret) throw new Error("Đã đặt GOOGLE_CLIENT_ID thì phải đặt cả GOOGLE_CLIENT_SECRET");
  const sessionSecret = e.AUTH_SESSION_SECRET?.trim() ?? "";
  if (sessionSecret.length < 32) throw new Error("Đã đặt GOOGLE_CLIENT_ID thì phải đặt AUTH_SESSION_SECRET dài ít nhất 32 ký tự (openssl rand -hex 32)");
  const base = configuredPublicUrl(e);
  const redirectUri = e.GOOGLE_REDIRECT_URI?.trim() || (base ? `${base}/auth/google/callback` : "");
  if (!redirectUri) throw new Error("Đăng nhập Google cần GOOGLE_REDIRECT_URI hoặc PUBLIC_URL (để ghép /auth/google/callback)");
  let url: URL;
  try { url = new URL(redirectUri); } catch { throw new Error(`GOOGLE_REDIRECT_URI không phải URL hợp lệ: "${redirectUri}"`); }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new Error(`GOOGLE_REDIRECT_URI phải là https (trừ localhost), đang là "${redirectUri}"`);
  }
  if (url.pathname !== "/auth/google/callback") throw new Error(`GOOGLE_REDIRECT_URI phải kết thúc bằng /auth/google/callback, đang là "${redirectUri}"`);
  const hd = (e.GOOGLE_HD ?? "").trim().toLowerCase().replace(/^@+/, "");
  return { clientId, clientSecret, redirectUri, sessionSecret, hd };
}

export function s3Config(e: NodeJS.ProcessEnv): S3Config | null {
  const endpoint = e.S3_ENDPOINT?.trim(), publicUrl = e.S3_PUBLIC_URL?.trim().replace(/\/+$/, "");
  const accessKey = e.S3_ACCESS_KEY?.trim(), secretKey = e.S3_SECRET_KEY?.trim();
  if (!endpoint || !publicUrl || !accessKey || !secretKey) return null;
  return { endpoint, publicUrl, accessKey, secretKey, ...(e.S3_REGION ? { region: e.S3_REGION } : {}) };
}

/** URL công khai của ảnh trong bucket public-images (bước 3 mới có ảnh thật). */
export function imageBaseUrl(supabaseUrl: string): string {
  return supabaseUrl ? `${supabaseUrl}/storage/v1/object/public/public-images/` : "";
}
