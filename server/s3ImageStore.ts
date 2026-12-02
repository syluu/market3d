import { Client, CopyDestinationOptions, CopySourceOptions } from "minio";
import type { Readable } from "node:stream";
import { PENDING_BUCKET, PUBLIC_BUCKET, UPLOAD_TTL_S, type Bucket, type ImageStore, type SignedUpload, type StoredObject, type UploadRules } from "./imageStore.ts";

const BATCH = 1000;

export interface S3Config {
  /** Địa chỉ server dùng để nói chuyện với kho (trong docker-compose: http://minio:9000). */
  endpoint: string;
  /**
   * Gốc URL trình duyệt dùng để tới kho (vd. https://cho3d.smartosc.com, nginx chuyển /public-images/ và /pending/ sang
   * MinIO). Chỉ là origin, không có path. Signed URL ký theo host này nên phải đúng host người dùng gõ.
   */
  publicUrl: string;
  accessKey: string;
  secretKey: string;
  /** MinIO không quan tâm region, nhưng phải đặt cố định để thư viện không gọi mạng hỏi region khi ký URL. */
  region?: string;
}

function clientFor(url: string, c: S3Config): Client {
  const u = new URL(url);
  const useSSL = u.protocol === "https:";
  return new Client({
    endPoint: u.hostname,
    port: u.port ? Number(u.port) : useSSL ? 443 : 80,
    useSSL,
    accessKey: c.accessKey,
    secretKey: c.secretKey,
    region: c.region ?? "us-east-1",
    pathStyle: true,
  });
}

const isNotFound = (e: unknown): boolean => {
  const code = (e as { code?: string }).code;
  return code === "NotFound" || code === "NoSuchKey";
};

/** URL gốc của bucket public trên kho S3 (ghép với đường dẫn ảnh `stalls/…`, `stage/…`). */
export function s3ImageBaseUrl(publicUrl: string): string {
  return `${publicUrl.replace(/\/+$/, "")}/${PUBLIC_BUCKET}/`;
}

/**
 * Kho file trên S3 / MinIO, cùng hành vi với SupabaseImageStore:
 *  - public-images: ai cũng đọc được (bucket policy), ghi chỉ qua vé upload có chữ ký;
 *  - pending: riêng tư, xem qua signed URL.
 * Server gọi kho qua `endpoint` (mạng nội bộ); URL đưa cho trình duyệt (vé upload, signed URL) ký bằng client thứ hai
 * theo `publicUrl`. Client đó chỉ dùng để ký, không gửi request nào (region đặt sẵn).
 *
 * Khác Supabase: presigned POST không chặn được việc ghi đè file đã có. Đường dẫn do server sinh (uuid) và chỉ người
 * giữ vé ghi được, trong 2 giờ, đúng MIME và cỡ đã ký, nên chấp nhận.
 */
export class S3ImageStore implements ImageStore {
  private readonly s3: Client;
  private readonly signer: Client;

  constructor(config: S3Config) {
    this.s3 = clientFor(config.endpoint, config);
    this.signer = clientFor(config.publicUrl, config);
  }

  /** Tạo bucket nếu chưa có; public-images cho đọc công khai, pending riêng tư. Gọi lúc server khởi động. */
  async ensureBuckets(): Promise<void> {
    for (const b of [PUBLIC_BUCKET, PENDING_BUCKET] as const) {
      if (!(await this.s3.bucketExists(b))) await this.s3.makeBucket(b);
    }
    await this.s3.setBucketPolicy(PUBLIC_BUCKET, JSON.stringify({
      Version: "2012-10-17",
      Statement: [{ Effect: "Allow", Principal: { AWS: ["*"] }, Action: ["s3:GetObject"], Resource: [`arn:aws:s3:::${PUBLIC_BUCKET}/*`] }],
    }));
    await this.s3.setBucketPolicy(PENDING_BUCKET, ""); // xóa policy → chỉ đọc được bằng signed URL
  }

  async createSignedUpload(bucket: Bucket, path: string, rules: UploadRules): Promise<SignedUpload> {
    const policy = this.signer.newPostPolicy();
    policy.setBucket(bucket);
    policy.setKey(path);
    policy.setContentType(rules.contentType);
    policy.setContentLengthRange(1, rules.maxBytes);
    policy.setExpires(new Date(Date.now() + UPLOAD_TTL_S * 1000));
    const { postURL, formData } = await this.signer.presignedPostPolicy(policy);
    return { url: postURL, fields: Object.fromEntries(Object.entries(formData).map(([k, v]) => [k, String(v)])) };
  }

  async size(bucket: Bucket, path: string): Promise<number | null> {
    try {
      return (await this.s3.statObject(bucket, path)).size;
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  async copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string): Promise<void> {
    await this.s3.copyObject(
      new CopySourceOptions({ Bucket: fromBucket, Object: from }),
      new CopyDestinationOptions({ Bucket: toBucket, Object: to }),
    );
  }

  async createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number): Promise<Map<string, string>> {
    // Ký URL không cần hỏi kho, nhưng file không có thì không đưa vào Map (như Supabase) → kiểm tra từng file.
    const found = await Promise.all(paths.map(async (p) => ((await this.size(bucket, p).catch(() => null)) === null ? null : p)));
    const out = new Map<string, string>();
    for (const p of found) if (p) out.set(p, await this.signer.presignedGetObject(bucket, p, expiresIn));
    return out;
  }

  async remove(bucket: Bucket, paths: string[]): Promise<void> {
    for (let i = 0; i < paths.length; i += BATCH) await this.s3.removeObjects(bucket, paths.slice(i, i + BATCH));
  }

  async list(bucket: Bucket, prefix: string): Promise<StoredObject[]> {
    const dir = prefix.replace(/\/+$/, "");
    const out: StoredObject[] = [];
    const stream = this.s3.listObjectsV2(bucket, dir ? `${dir}/` : "", true);
    for await (const item of stream as AsyncIterable<{ name?: string; size: number; lastModified: Date }>) {
      if (item.name) out.push({ path: item.name, size: item.size, createdAt: item.lastModified });
    }
    return out;
  }

  /** Đọc bằng Range nên không tải cả file 20 MB. */
  async readStart(bucket: Bucket, path: string, n: number): Promise<Uint8Array | null> {
    let stream: Readable;
    try {
      stream = await this.s3.getPartialObject(bucket, path, 0, n);
    } catch {
      return null;
    }
    const out = new Uint8Array(n);
    let off = 0;
    try {
      for await (const chunk of stream as AsyncIterable<Uint8Array>) {
        const take = Math.min(chunk.length, n - off);
        out.set(chunk.subarray(0, take), off);
        off += take;
        if (off >= n) break;
      }
    } catch {
      return null;
    } finally {
      stream.destroy();
    }
    return out.slice(0, off);
  }
}
