import { describe, expect, it } from "vitest";
import { configureUploads, uploadRequest } from "./upload.ts";

describe("uploadRequest", () => {
  const blob = new Blob(["abc"], { type: "image/webp" });

  it("vé Supabase (không có fields): PUT multipart như supabase-js, kèm apikey và x-upsert", () => {
    configureUploads("anon-key");
    const r = uploadRequest(blob);
    expect(r.method).toBe("PUT");
    expect(r.headers).toEqual({ "x-upsert": "false", apikey: "anon-key" });
    expect([...r.body.keys()]).toEqual(["cacheControl", ""]);
    expect(r.body.get("cacheControl")).toBe("31536000");
  });

  it("vé S3/MinIO (có fields): POST, field của vé đúng thứ tự rồi file đứng cuối, không thêm header", () => {
    configureUploads("anon-key");
    const fields = { bucket: "public-images", key: "stalls/1/a.webp", "Content-Type": "image/webp", policy: "p", "x-amz-signature": "s" };
    const r = uploadRequest(blob, fields);
    expect(r.method).toBe("POST");
    expect(r.headers).toEqual({});
    expect([...r.body.keys()]).toEqual([...Object.keys(fields), "file"]);
    expect(r.body.get("key")).toBe("stalls/1/a.webp");
    expect((r.body.get("file") as Blob).size).toBe(3);
  });
});
