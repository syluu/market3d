import { describe, expect, it } from "vitest";
import { s3Config } from "./env.ts";

describe("s3Config", () => {
  const full = { S3_ENDPOINT: "http://minio:9000", S3_PUBLIC_URL: "https://cho3d.example.com/", S3_ACCESS_KEY: "k", S3_SECRET_KEY: "s" };

  it("đủ 4 biến → cấu hình S3 (bỏ / cuối của URL công khai)", () => {
    expect(s3Config(full)).toEqual({ endpoint: "http://minio:9000", publicUrl: "https://cho3d.example.com", accessKey: "k", secretKey: "s" });
    expect(s3Config({ ...full, S3_REGION: "ap-southeast-1" })?.region).toBe("ap-southeast-1");
  });

  it("thiếu biến nào (hoặc để trống) → null, server dùng Supabase Storage như cũ", () => {
    expect(s3Config({})).toBeNull();
    for (const k of Object.keys(full)) {
      expect(s3Config({ ...full, [k]: undefined }), k).toBeNull();
      expect(s3Config({ ...full, [k]: "  " }), k).toBeNull();
    }
  });
});
