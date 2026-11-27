import { describe, expect, it } from "vitest";
import { bannerPlan, centerCrop, fitSize } from "./imageResize.ts";

describe("fitSize", () => {
  it("thu nhỏ theo cạnh dài, giữ tỉ lệ; ảnh nhỏ giữ nguyên; không bao giờ về 0", () => {
    expect(fitSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(3000, 4000, 400)).toEqual({ w: 300, h: 400 });
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
    expect(fitSize(10000, 1, 400)).toEqual({ w: 400, h: 1 });
  });
});

describe("centerCrop / bannerPlan", () => {
  it("cắt giữa theo 2:1, số nguyên, rộng đúng gấp đôi cao", () => {
    expect(centerCrop(4000, 3000, 2)).toEqual({ sx: 0, sy: 500, sw: 4000, sh: 2000 });
    expect(centerCrop(1000, 300, 2)).toEqual({ sx: 200, sy: 0, sw: 600, sh: 300 });
    expect(centerCrop(801, 400, 2)).toEqual({ sx: 0, sy: 0, sw: 800, sh: 400 });
    expect(centerCrop(1080, 1920, 2)).toEqual({ sx: 0, sy: 690, sw: 1080, sh: 540 });
  });

  it("bannerPlan: bản lớn ≤ 1600×800 (không phóng to), bản nhỏ đúng 400×200; nhỏ hơn 400×200 thì báo lỗi", () => {
    expect(bannerPlan(4000, 3000)).toEqual({
      crop: { sx: 0, sy: 500, sw: 4000, sh: 2000 }, full: { w: 1600, h: 800 }, thumb: { w: 400, h: 200 },
    });
    expect(bannerPlan(1000, 300)).toMatchObject({ full: { w: 600, h: 300 }, thumb: { w: 400, h: 200 } });
    expect(bannerPlan(400, 200)).toMatchObject({ full: { w: 400, h: 200 }, thumb: { w: 400, h: 200 } });
    expect(() => bannerPlan(399, 1000)).toThrow(/quá nhỏ/);
    expect(() => bannerPlan(1000, 199)).toThrow(/quá nhỏ/);
  });
});
