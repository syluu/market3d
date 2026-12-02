import type { Bucket, ImageStore, StoredObject, UploadRules } from "../imageStore.ts";

/** ImageStore trong RAM cho test: không gọi Supabase. `put` giả lập trình duyệt PUT file qua signed URL. */
export class MemoryImageStore implements ImageStore {
  private files = new Map<string, { size: number; createdAt: Date; head?: Uint8Array }>();
  private key = (b: Bucket, p: string) => `${b}/${p}`;

  /** head: vài byte đầu của file (cho readStart); không có → readStart trả null (như Storage không đọc được). */
  put(bucket: Bucket, path: string, size = 1000, createdAt = new Date(), head?: Uint8Array) {
    this.files.set(this.key(bucket, path), { size, createdAt, head });
  }

  has(bucket: Bucket, path: string): boolean {
    return this.files.has(this.key(bucket, path));
  }

  /** Luật upload cuối cùng được xin, theo đường dẫn (để test kiểm tra MIME / cỡ đã ký). */
  readonly rules = new Map<string, UploadRules>();

  async createSignedUpload(bucket: Bucket, path: string, rules: UploadRules) {
    this.rules.set(this.key(bucket, path), rules);
    return { url: `https://storage.test/upload/sign/${bucket}/${path}?token=t` };
  }

  async size(bucket: Bucket, path: string) {
    return this.files.get(this.key(bucket, path))?.size ?? null;
  }

  async copy(fromBucket: Bucket, from: string, toBucket: Bucket, to: string) {
    const f = this.files.get(this.key(fromBucket, from));
    if (!f) throw new Error(`Không có file ${fromBucket}/${from}`);
    this.files.set(this.key(toBucket, to), { ...f });
  }


  async createSignedUrls(bucket: Bucket, paths: string[], expiresIn: number) {
    const out = new Map<string, string>();
    for (const p of paths) {
      if (this.has(bucket, p)) out.set(p, `https://storage.test/object/sign/${bucket}/${p}?token=t&expiresIn=${expiresIn}`);
    }
    return out;
  }
  async remove(bucket: Bucket, paths: string[]) {
    for (const p of paths) this.files.delete(this.key(bucket, p));
  }

  async readStart(bucket: Bucket, path: string, n: number) {
    return this.files.get(this.key(bucket, path))?.head?.slice(0, n) ?? null;
  }

  async list(bucket: Bucket, prefix: string): Promise<StoredObject[]> {
    const head = this.key(bucket, prefix);
    return [...this.files]
      .filter(([k]) => k.startsWith(head))
      .map(([k, f]) => ({ path: k.slice(bucket.length + 1), size: f.size, createdAt: f.createdAt }));
  }
}
