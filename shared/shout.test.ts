import { describe, expect, it } from "vitest";
import { shoutUrl } from "./shout.ts";

describe("shoutUrl", () => {
  it("rỗng, http(s), đường dẫn nội bộ", () => {
    expect(shoutUrl("")).toBe("");
    expect(shoutUrl(" https://a.vn/x ")).toBe("https://a.vn/x");
    expect(shoutUrl("/auction/")).toBe("/auction/");
  });
  it("từ chối link lạ / quá dài", () => {
    for (const bad of ["javascript:alert(1)", "//evil.com", "data:text/html,x", "ftp://a", "a.vn", "/\\evil.com", "https://a.vn\\@evil.com", "/a\u0000b", "/" + "x".repeat(500)]) {
      expect(shoutUrl(bad)).toBeNull();
    }
  });
});
