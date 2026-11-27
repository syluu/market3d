import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_MAX_BYTES } from "../shared/seller.ts";

export const PUBLIC_BUCKET = "public-images";
export const PENDING_BUCKET = "pending";
export type Bucket = typeof PUBLIC_BUCKET | typeof PENDING_BUCKET;

const ALLOWED_MIME = ["image/webp", "image/jpeg", "image/png"];
const PAGE = 1000;

export interface StoredObject { path: string; size: number; createdAt: Date }

/** Kho ảnh. Bản thật là Supabase Storage (khóa service role, chỉ ở server); test dùng MemoryImageStore. */
export interface ImageStore {
  /** URL để trình duyệt PUT file (hạn 2 giờ, không ghi đè file đã có). Token nằm sẵn trong URL. */
  createSignedUpload(bucket: Bucket, path: string): Promise<{ url: string }>;
  /** Kích thước file (byte); null nếu không có file. */
  size(bucket: Bucket, path: string): Promise<number | null>;
  copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string): Promise<void>;
  /**
   * Signed URL để xem file trong bucket riêng tư, hạn `expiresIn` giây. Một request cho cả danh sách.
   * File không có (hoặc Storage báo lỗi riêng cho file đó) thì không có trong Map.
   */
  createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number): Promise<Map<string, string>>;
  /** Xóa nhiều file; file không tồn tại thì bỏ qua. */
  remove(bucket: Bucket, paths: string[]): Promise<void>;
  /** Mọi file dưới prefix (duyệt cả thư mục con). */
  list(bucket: Bucket, prefix: string): Promise<StoredObject[]>;
}

export class SupabaseImageStore implements ImageStore {
  private sb: SupabaseClient;

  /** fetchImpl chỉ dùng trong test (fetch giả). */
  constructor(supabaseUrl: string, serviceKey: string, fetchImpl?: typeof fetch) {
    this.sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
    });
  }

  private bucket(b: Bucket) { return this.sb.storage.from(b); }

  /** Tạo bucket nếu chưa có, hoặc đặt lại public/giới hạn cỡ/kiểu file nếu đã có. Gọi lúc server khởi động. */
  async ensureBuckets(): Promise<void> {
    for (const [id, isPublic] of [[PUBLIC_BUCKET, true], [PENDING_BUCKET, false]] as const) {
      const opts = { public: isPublic, fileSizeLimit: IMAGE_MAX_BYTES, allowedMimeTypes: ALLOWED_MIME };
      const found = await this.sb.storage.getBucket(id);
      const { error } = found.error
        ? await this.sb.storage.createBucket(id, opts)
        : await this.sb.storage.updateBucket(id, opts);
      if (error) throw new Error(`Bucket ${id}: ${error.message}`);
    }
  }

  async createSignedUpload(bucket: Bucket, path: string) {
    const { data, error } = await this.bucket(bucket).createSignedUploadUrl(path);
    if (error) throw error;
    return { url: data.signedUrl };
  }

  async size(bucket: Bucket, path: string): Promise<number | null> {
    const { data, error } = await this.bucket(bucket).info(path);
    // size có thể thiếu ở Storage cũ → 0; bucket đã chặn file > 2 MB nên vẫn an toàn.
    if (!error) return data.size ?? 0;
    // Storage báo không có file (404 / NoSuchKey) → null; lỗi khác (mạng, khóa sai…) thì throw.
    const e = error as { status?: number; code?: string };
    if (e.code === "NoSuchKey" || (e.status === 404 && e.code === undefined)) return null;
    throw error;
  }

  async copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string): Promise<void> {
    const { error } = await this.bucket(fromBucket).copy(from, to, { destinationBucket: toBucket });
    if (error) throw error;
  }


  async createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (paths.length === 0) return out;
    const { data, error } = await this.bucket(bucket).createSignedUrls(paths, expiresIn);
    if (error) throw error;
    for (const d of data) if (d.path && d.signedUrl && !d.error) out.set(d.path, d.signedUrl);
    return out;
  }
  async remove(bucket: Bucket, paths: string[]): Promise<void> {
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await this.bucket(bucket).remove(paths.slice(i, i + PAGE));
      if (error) throw error;
    }
  }

  async list(bucket: Bucket, prefix: string): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await this.bucket(bucket).list(dir, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw error;
        for (const f of data) {
          const path = dir ? `${dir}/${f.name}` : f.name;
          if (f.id === null) await walk(path); // thư mục
          else out.push({ path, size: f.metadata?.size ?? 0, createdAt: new Date(f.created_at ?? 0) });
        }
        if (data.length < PAGE) break;
      }
    };
    await walk(prefix.replace(/\/+$/, ""));
    return out;
  }
}
