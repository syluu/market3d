import type { S3Config } from "./s3ImageStore.ts";

/** Đọc biến môi trường một lần. Thiếu biến nào thì tính năng tương ứng bị tắt (server vẫn chạy). */
export function parseEmails(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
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
  /** Cho khách (không token) vào chợ dù đã cấu hình Supabase — CHỈ dùng khi chạy bot load test. */
  allowGuests: process.env.ALLOW_GUESTS === "1",
  /**
   * Kho file S3 / MinIO (tự dựng). Đủ 4 biến thì dùng thay Supabase Storage; thiếu thì vẫn dùng Supabase như cũ.
   * S3_ENDPOINT: server gọi kho (vd. http://minio:9000). S3_PUBLIC_URL: origin trình duyệt dùng (vd. https://cho3d.smartosc.com).
   */
  s3: s3Config(process.env),
};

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
