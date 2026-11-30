import { describe, expect, it } from "vitest";
import { STALL_SPACING } from "../../shared/config.ts";
import { STAGE_AUDIENCE_DEPTH, STAGE_PLAZA_HALF_W, stageLayout, walkRects } from "../../shared/stage.ts";
import { DEFAULT_STREET_BANNERS, type BannerSlot, type StreetBanners } from "../../shared/settings.ts";
import { BANNER_H, BANNER_Y } from "./bannerLayout.ts";
import { FOLLOW_CAM } from "./stallLayout.ts";
import { ROW_MAX_W, bannerPlacements, rowSpan, stallRoofY } from "./streetBannerLayout.ts";

const ROOF = 12.98;
const on = (...slots: BannerSlot[]): StreetBanners => {
  const out = { ...DEFAULT_STREET_BANNERS };
  for (const s of slots) out[s] = { enabled: true, image: "", title: s, text: "", color: 0 };
  return out;
};
const all = on("stage", "plazaLeft", "plazaRight", "rowA", "rowB");
/** Mặt trước quay về phía nào (rotY: mặt phẳng quay quanh trục đứng, mặt trước ban đầu +z). */
const normal = (rotY: number) => ({ x: Math.sin(rotY), z: Math.cos(rotY) });

describe("bannerPlacements", () => {
  it("chỉ chỗ đang bật; đủ 5 chỗ khi bật hết", () => {
    expect(bannerPlacements(DEFAULT_STREET_BANNERS, 5, ROOF)).toEqual([]);
    expect(bannerPlacements(on("rowB"), 5, ROOF).map((p) => p.slot)).toEqual(["rowB"]);
    expect(bannerPlacements(all, 5, ROOF).map((p) => p.slot).sort()).toEqual(["plazaLeft", "plazaRight", "rowA", "rowB", "stage"]);
  });

  it("sân khấu: trên mái, quay về phía cổng", () => {
    const [p] = bannerPlacements(on("stage"), 5, ROOF);
    expect(p.y - p.h / 2).toBeGreaterThan(ROOF);
    expect(normal(p.rotY).z).toBeCloseTo(-1);
  });

  it("sân trước: ngoài vùng đi, trong chiều dài sân, quay vào giữa; trái = x > 0 (đứng nhìn về sân khấu)", () => {
    const L = stageLayout(5);
    for (const p of bannerPlacements(on("plazaLeft", "plazaRight"), 5, ROOF)) {
      expect(Math.abs(p.x)).toBeGreaterThan(STAGE_PLAZA_HALF_W);
      expect(p.z - p.w / 2).toBeGreaterThanOrEqual(L.z0);
      expect(p.z + p.w / 2).toBeLessThanOrEqual(L.z0 + STAGE_AUDIENCE_DEPTH);
      expect(normal(p.rotY).x * Math.sign(p.x)).toBeCloseTo(-1);
      expect(Math.sign(p.x)).toBe(p.slot === "plazaLeft" ? 1 : -1);
    }
  });

  it("nóc dãy sạp: cao hơn banner của sạp và camera, ngoài lối đi, quay vào lối đi, dài ≤ 3 sạp, chân đứng trên mái", () => {
    const aisle = walkRects(5)[0];
    for (const rows of [5, 8, 12]) {
      for (const p of bannerPlacements(on("rowA", "rowB"), rows, ROOF)) {
        expect(p.y - p.h / 2).toBeGreaterThan(BANNER_Y + BANNER_H / 2 + 0.3);
        expect(p.y - p.h / 2).toBeGreaterThan(FOLLOW_CAM.height);
        expect(Math.abs(p.x)).toBeGreaterThan(aisle.maxX);
        expect(normal(p.rotY).x * Math.sign(p.x)).toBeCloseTo(-1);
        expect(p.w).toBeLessThanOrEqual(ROW_MAX_W);
        expect(Math.sign(p.x)).toBe(p.slot === "rowB" ? 1 : -1);
        expect(p.legs.length).toBeGreaterThanOrEqual(2);
        for (const l of p.legs) {
          expect(l.z % STALL_SPACING).toBe(0); // giữa sạp (có mái), không ở khe
          expect(Math.abs(l.z - p.z)).toBeLessThan(p.w / 2);
          expect(l.fromY).toBeCloseTo(stallRoofY(Math.abs(p.x)));
        }
      }
    }
  });

  it("đoạn dãy sạp ở giữa chợ, chợ ngắn vẫn có độ dài dương", () => {
    expect(rowSpan(5)).toEqual({ z: 13, w: ROW_MAX_W });
    expect(rowSpan(2).w).toBeGreaterThan(0);
    expect(rowSpan(1).w).toBeGreaterThan(0);
  });
});
