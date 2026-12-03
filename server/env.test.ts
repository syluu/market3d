import { describe, expect, it } from "vitest";
import { configuredPublicUrl, parseDomains, s3Config } from "./env.ts";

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

describe("parseDomains", () => {
  it("tách dấu phẩy, bỏ @ đầu và khoảng trắng, chữ thường; trống → rỗng", () => {
    expect([...parseDomains(" smartosc.com, @Foo.VN ,,")]).toEqual(["smartosc.com", "foo.vn"]);
    expect(parseDomains(undefined).size).toBe(0);
    expect(parseDomains("  ").size).toBe(0);
  });
});

describe("configuredPublicUrl", () => {
  it("PUBLIC_URL → RENDER_EXTERNAL_URL, bỏ / cuối; chưa đặt → rỗng", () => {
    expect(configuredPublicUrl({ PUBLIC_URL: "https://cho.vn/", RENDER_EXTERNAL_URL: "https://r.onrender.com" })).toBe("https://cho.vn");
    expect(configuredPublicUrl({ RENDER_EXTERNAL_URL: "https://r.onrender.com" })).toBe("https://r.onrender.com");
    expect(configuredPublicUrl({})).toBe("");
  });
});
