import { describe, expect, it } from "vitest";
import { configuredPublicUrl, keycloakConfig, parseDomains, s3Config } from "./env.ts";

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

describe("keycloakConfig", () => {
  const full = { KC_ISSUER: "https://sso.smartosc.com/realms/smartosc/", KC_CLIENT_ID: "marketonline-web-prod", KC_AUDIENCE: "marketonline-api-prod" };

  it("không đặt KC_ISSUER → null (đăng nhập Supabase như cũ)", () => {
    expect(keycloakConfig({})).toBeNull();
    expect(keycloakConfig({ KC_ISSUER: " " })).toBeNull();
  });

  it("tách gốc máy chủ và realm từ issuer (bỏ / cuối)", () => {
    expect(keycloakConfig(full)).toEqual({
      issuer: "https://sso.smartosc.com/realms/smartosc", url: "https://sso.smartosc.com", realm: "smartosc",
      clientId: "marketonline-web-prod", audience: "marketonline-api-prod",
    });
    expect(keycloakConfig({ ...full, KC_ISSUER: "http://localhost:8180/auth/realms/dev" })).toMatchObject({ url: "http://localhost:8180/auth", realm: "dev" });
  });

  it("issuer sai dạng, hoặc thiếu KC_CLIENT_ID / KC_AUDIENCE → báo lỗi khi khởi động", () => {
    expect(() => keycloakConfig({ ...full, KC_ISSUER: "https://sso.smartosc.com" })).toThrow(/realms/);
    expect(() => keycloakConfig({ ...full, KC_CLIENT_ID: "" })).toThrow(/KC_CLIENT_ID/);
    expect(() => keycloakConfig({ ...full, KC_AUDIENCE: undefined })).toThrow(/KC_AUDIENCE/);
  });
});
