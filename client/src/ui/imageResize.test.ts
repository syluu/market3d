import { describe, expect, it } from "vitest";
import { fitSize } from "./imageResize.ts";

describe("fitSize", () => {
  it("thu nhỏ theo cạnh dài, giữ tỉ lệ; ảnh nhỏ giữ nguyên; không bao giờ về 0", () => {
    expect(fitSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(3000, 4000, 400)).toEqual({ w: 300, h: 400 });
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
    expect(fitSize(10000, 1, 400)).toEqual({ w: 400, h: 1 });
  });
});
