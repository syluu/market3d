import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_MAX_BYTES, thumbPath, type UploadTicket } from "../shared/seller.ts";
import { STAGE_AUDIO_MAX_BYTES, STAGE_AUDIO_MIMES } from "../shared/stageAudio.ts";

export const PUBLIC_BUCKET = "public-images";
export const PENDING_BUCKET = "pending";
export type Bucket = typeof PUBLIC_BUCKET | typeof PENDING_BUCKET;

const ALLOWED_MIME = ["image/webp", "image/jpeg", "image/png"];
const PAGE = 1000;

export interface StoredObject { path: string; size: number; createdAt: Date }

/**
 * Luật cho một lần upload: cỡ tối đa và đúng một MIME. Supabase đã chặn ở bucket (allowedMimeTypes, fileSizeLimit) nên
 * bỏ qua; S3/MinIO không có luật theo bucket nên ghi vào POST policy (server MinIO từ chối file sai ngay khi nhận).
 */
export interface UploadRules { maxBytes: number; contentType: string }

/**
 * Vé upload cho trình duyệt.
 *  - Không có `fields` (Supabase): PUT multipart lên `url` (token nằm sẵn trong URL), xem client/src/ui/upload.ts.
 *  - Có `fields` (S3/MinIO presigned POST): POST multipart lên `url` gồm mọi field này rồi tới field `file`.
 */
export interface SignedUpload { url: string; fields?: Record<string, string> }

/** Hạn của vé upload (giây). */
export const UPLOAD_TTL_S = 2 * 3600;

/** Ảnh nào cũng được client nén thành WebP ≤ 2 MB (client/src/ui/imageResize.ts). */
export const IMAGE_RULES: UploadRules = { maxBytes: IMAGE_MAX_BYTES, contentType: "image/webp" };

/** Vé upload ảnh: bản lớn ở `path` và bản nhỏ ở `thumbPath(path)`. */
export async function imageTicket(store: ImageStore, bucket: Bucket, path: string): Promise<UploadTicket> {
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(bucket, path, IMAGE_RULES),
    store.createSignedUpload(bucket, thumbPath(path), IMAGE_RULES),
  ]);
  return {
    path, uploadUrl: full.url, thumbUploadUrl: thumb.url,
    ...(full.fields ? { uploadFields: full.fields } : {}),
    ...(thumb.fields ? { thumbUploadFields: thumb.fields } : {}),
  };
}

/** Kho ảnh. Bản thật là Supabase Storage hoặc S3/MinIO (khóa chỉ ở server); test dùng MemoryImageStore. */
export interface ImageStore {
  /** Vé để trình duyệt upload thẳng lên kho (hạn 2 giờ). */
  createSignedUpload(bucket: Bucket, path: string, rules: UploadRules): Promise<SignedUpload>;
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
  /** n byte đầu của file (để nhận dạng loại file); null nếu không đọc được (không có file, lỗi mạng…). */
  readStart(bucket: Bucket, path: string, n: number): Promise<Uint8Array | null>;
}

export class SupabaseImageStore implements ImageStore {
  private sb: SupabaseClient;

  /** fetchImpl chỉ dùng trong test (fetch giả). */
  constructor(private readonly supabaseUrl: string, private readonly serviceKey: string, private readonly fetchImpl?: typeof fetch) {
    this.sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
    });
  }

  private bucket(b: Bucket) { return this.sb.storage.from(b); }

  /**
   * Tạo bucket nếu chưa có, hoặc đặt lại public/giới hạn cỡ/kiểu file nếu đã có. Gọi lúc server khởi động.
   * public-images còn chứa nhạc sân khấu (`stage-audio/`) nên nhận thêm file âm thanh tới 20 MB; ảnh vẫn bị giới hạn 2 MB
   * ở bước xác nhận (quá thì xóa). Bucket pending chỉ có banner: ảnh, 2 MB.
   */
  async ensureBuckets(): Promise<void> {
    const conf = {
      [PUBLIC_BUCKET]: { public: true, fileSizeLimit: Math.max(IMAGE_MAX_BYTES, STAGE_AUDIO_MAX_BYTES), allowedMimeTypes: [...ALLOWED_MIME, ...STAGE_AUDIO_MIMES] },
      [PENDING_BUCKET]: { public: false, fileSizeLimit: IMAGE_MAX_BYTES, allowedMimeTypes: ALLOWED_MIME },
    };
    for (const id of [PUBLIC_BUCKET, PENDING_BUCKET] as const) {
      const opts = conf[id];
      const found = await this.sb.storage.getBucket(id);
      const { error } = found.error
        ? await this.sb.storage.createBucket(id, opts)
        : await this.sb.storage.updateBucket(id, opts);
      if (error) throw new Error(`Bucket ${id}: ${error.message}`);
    }
  }

  /** `rules` bỏ qua: bucket Supabase đã giới hạn cỡ / MIME (ensureBuckets). Không ghi đè file đã có. */
  async createSignedUpload(bucket: Bucket, path: string, _rules: UploadRules): Promise<SignedUpload> {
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

  /** Đọc vài byte đầu bằng Range (không tải cả file 20 MB). Storage không hỗ trợ Range thì đọc rồi cắt (vẫn chỉ lấy n byte). */
  async readStart(bucket: Bucket, path: string, n: number): Promise<Uint8Array | null> {
    const url = `${this.supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/authenticated/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
    try {
      const res = await (this.fetchImpl ?? fetch)(url, {
        headers: { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, Range: `bytes=0-${n - 1}` },
      });
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      const out = new Uint8Array(n);
      let off = 0;
      while (off < n) {
        const { done, value } = await reader.read();
        if (done) break;
        const take = Math.min(value.length, n - off);
        out.set(value.subarray(0, take), off);
        off += take;
      }
      void reader.cancel().catch(() => {});
      return out.slice(0, off);
    } catch {
      return null;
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
