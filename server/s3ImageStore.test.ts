import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PENDING_BUCKET, PUBLIC_BUCKET, type SignedUpload } from "./imageStore.ts";
import { S3ImageStore, s3ImageBaseUrl } from "./s3ImageStore.ts";

/**
 * Chạy với MinIO thật: `npm run test:minio` (một lần, cần Docker — MinIO ở cổng 59000).
 * Mỗi lần chạy dùng thư mục riêng `t-xxxx/` trong hai bucket và xóa hết khi xong.
 */
const ENDPOINT = process.env.TEST_S3_ENDPOINT ?? "http://localhost:59000";
const store = new S3ImageStore({
  endpoint: ENDPOINT,
  publicUrl: ENDPOINT,
  accessKey: process.env.TEST_S3_ACCESS_KEY ?? "minio",
  secretKey: process.env.TEST_S3_SECRET_KEY ?? "minio-test-secret",
});
const DIR = `t-${randomBytes(4).toString("hex")}`;
const WEBP = { maxBytes: 1000, contentType: "image/webp" };

/**
 * POST form. MinIO từ chối upload sai policy rồi đóng kết nối mà không đọc hết body, nên request sau đi trên kết nối
 * keep-alive cũ có thể bị ECONNRESET → thử lại một lần như trình duyệt vẫn làm với kết nối tái sử dụng.
 */
async function send(url: string, form: FormData): Promise<Response> {
  try {
    return await fetch(url, { method: "POST", body: form });
  } catch (e) {
    if ((e as { cause?: { code?: string } }).cause?.code !== "ECONNRESET") throw e;
    return fetch(url, { method: "POST", body: form });
  }
}

/** Làm như trình duyệt (putFile ở client/src/ui/upload.ts): POST mọi field của vé rồi tới file. */
async function post(t: SignedUpload, body: Uint8Array<ArrayBuffer>, type: string): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(t.fields ?? {})) form.append(k, v);
  form.append("file", new Blob([body], { type }));
  return send(t.url, form);
}

const bytes = (n: number, fill = 7): Uint8Array<ArrayBuffer> => new Uint8Array(n).fill(fill);

async function upload(bucket: "public-images" | "pending", path: string, body = bytes(100)) {
  const res = await post(await store.createSignedUpload(bucket, path, WEBP), body, "image/webp");
  expect(res.status).toBeLessThan(300);
}

beforeAll(async () => {
  await store.ensureBuckets();
});

afterAll(async () => {
  for (const b of [PUBLIC_BUCKET, PENDING_BUCKET] as const) {
    await store.remove(b, (await store.list(b, DIR)).map((f) => f.path));
  }
});

describe("S3ImageStore (MinIO)", () => {
  it("ensureBuckets chạy lại nhiều lần được", async () => {
    await expect(store.ensureBuckets()).resolves.toBeUndefined();
  });

  it("vé upload: POST đúng MIME và cỡ → có file, size và readStart đúng; public-images đọc công khai được", async () => {
    const path = `${DIR}/a.webp`;
    const t = await store.createSignedUpload(PUBLIC_BUCKET, path, WEBP);
    expect(t.url).toBe(`${ENDPOINT}/${PUBLIC_BUCKET}`);
    expect(t.fields?.["Content-Type"]).toBe("image/webp");
    const body = Uint8Array.from({ length: 300 }, (_, i) => i % 256);
    expect((await post(t, body, "image/webp")).status).toBe(204);

    expect(await store.size(PUBLIC_BUCKET, path)).toBe(300);
    expect(await store.readStart(PUBLIC_BUCKET, path, 4)).toEqual(Uint8Array.from([0, 1, 2, 3]));
    expect(await store.readStart(PUBLIC_BUCKET, path, 1000)).toEqual(body);

    const pub = await fetch(s3ImageBaseUrl(ENDPOINT) + path);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toBe("image/webp");
  });

  it("vé upload: đổi MIME hoặc quá cỡ → kho từ chối, không có file", async () => {
    // Kẻ xấu đổi field Content-Type (vd. sang SVG để chạy script trên domain chợ) → sai policy đã ký.
    const svg = `${DIR}/x.webp`;
    const t = await store.createSignedUpload(PUBLIC_BUCKET, svg, WEBP);
    const form = new FormData();
    for (const [k, v] of Object.entries(t.fields ?? {})) form.append(k, k === "Content-Type" ? "image/svg+xml" : v);
    form.append("file", new Blob([bytes(10)]));
    expect((await send(t.url, form)).status).toBe(403);
    expect(await store.size(PUBLIC_BUCKET, svg)).toBeNull();

    const big = `${DIR}/big.webp`;
    const res3 = await post(await store.createSignedUpload(PUBLIC_BUCKET, big, WEBP), bytes(WEBP.maxBytes + 1), "image/webp");
    expect(res3.status).toBeGreaterThanOrEqual(400);
    expect(await store.size(PUBLIC_BUCKET, big)).toBeNull();
  });

  it("vé của một đường dẫn không ghi được đường dẫn khác", async () => {
    const t = await store.createSignedUpload(PUBLIC_BUCKET, `${DIR}/own.webp`, WEBP);
    const form = new FormData();
    for (const [k, v] of Object.entries(t.fields ?? {})) form.append(k, k === "key" ? `${DIR}/other.webp` : v);
    form.append("file", new Blob([bytes(10)]));
    expect((await send(t.url, form)).status).toBe(403);
    expect(await store.size(PUBLIC_BUCKET, `${DIR}/other.webp`)).toBeNull();
  });

  it("pending: không đọc công khai được; signed URL chỉ có cho file tồn tại và xem được", async () => {
    const path = `${DIR}/banner.webp`;
    await upload(PENDING_BUCKET, path);
    expect((await fetch(`${ENDPOINT}/${PENDING_BUCKET}/${path}`)).status).toBe(403);

    const urls = await store.createSignedUrls(PENDING_BUCKET, [path, `${DIR}/missing.webp`], 60);
    expect([...urls.keys()]).toEqual([path]);
    expect((await fetch(urls.get(path)!)).status).toBe(200);
    expect(await store.createSignedUrls(PENDING_BUCKET, [], 60)).toEqual(new Map());
  });

  it("copy pending → public-images", async () => {
    await upload(PENDING_BUCKET, `${DIR}/c.webp`, bytes(42));
    await store.copy(PENDING_BUCKET, `${DIR}/c.webp`, PUBLIC_BUCKET, `${DIR}/c2.webp`);
    expect(await store.size(PUBLIC_BUCKET, `${DIR}/c2.webp`)).toBe(42);
    expect((await fetch(s3ImageBaseUrl(ENDPOINT) + `${DIR}/c2.webp`)).headers.get("content-type")).toBe("image/webp");
  });

  it("list duyệt thư mục con, không lẫn thư mục trùng đầu tên; remove xóa được, file không có thì bỏ qua", async () => {
    await upload(PUBLIC_BUCKET, `${DIR}/l/1.webp`);
    await upload(PUBLIC_BUCKET, `${DIR}/l/sub/2.webp`);
    await upload(PUBLIC_BUCKET, `${DIR}/lx/3.webp`);
    const files = await store.list(PUBLIC_BUCKET, `${DIR}/l/`);
    expect(files.map((f) => f.path).sort()).toEqual([`${DIR}/l/1.webp`, `${DIR}/l/sub/2.webp`]);
    expect(files[0]!.size).toBe(100);
    expect(files[0]!.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await store.list(PUBLIC_BUCKET, `${DIR}/l`)).length).toBe(2);

    await store.remove(PUBLIC_BUCKET, [`${DIR}/l/1.webp`, `${DIR}/l/none.webp`]);
    expect(await store.size(PUBLIC_BUCKET, `${DIR}/l/1.webp`)).toBeNull();
    await store.remove(PUBLIC_BUCKET, []);
  });

  it("file không có: size null, readStart null", async () => {
    expect(await store.size(PUBLIC_BUCKET, `${DIR}/nope.webp`)).toBeNull();
    expect(await store.readStart(PUBLIC_BUCKET, `${DIR}/nope.webp`, 4)).toBeNull();
  });
});
