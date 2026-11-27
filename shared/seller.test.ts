import { describe, expect, it } from "vitest";
import { formatVnd, thumbPath } from "./seller.ts";

describe("shared/seller", () => {
  it("thumbPath: <uuid>.webp → <uuid>_s.webp", () => {
    expect(thumbPath("stalls/1/menu/ab-cd.webp")).toBe("stalls/1/menu/ab-cd_s.webp");
  });
  it("formatVnd theo vi-VN", () => {
    expect(formatVnd(25000)).toBe("25.000 ₫");
    expect(formatVnd(0)).toBe("0 ₫");
  });
});
