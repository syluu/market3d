import { describe, expect, it } from "vitest";
import { STALL_SPACING, boundsForRows } from "../../shared/config.ts";
import { STAGE_AUDIENCE_DEPTH, STAGE_PLAZA_HALF_W, stageLayout, walkArea, walkable } from "../../shared/stage.ts";
import { DEFAULT_STREET_BANNERS, type BannerSlot, type StreetBanners } from "../../shared/settings.ts";
import { BANNER_H, BANNER_Y } from "./bannerLayout.ts";
import { FOLLOW_CAM } from "./stallLayout.ts";
import { CLOTH_SAG, ROW_MAX_W, bannerPlacements, rowSpan, stallRoofY } from "./streetBannerLayout.ts";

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

  it("nóc dãy sạp (vải): cao hơn banner của sạp và camera, ngoài lối đi, quay vào lối đi, dài ≤ 3 sạp, treo trên 3 sào", () => {
    for (const rows of [5, 6, 8, 12]) {
      for (const p of bannerPlacements(on("rowA", "rowB"), rows, ROOF)) {
        expect(p.y - p.h / 2 - CLOTH_SAG).toBeGreaterThan(BANNER_Y + BANNER_H / 2 + 0.3);
        expect(p.y - p.h / 2 - CLOTH_SAG).toBeGreaterThan(FOLLOW_CAM.height);
        expect(Math.abs(p.x)).toBeGreaterThan(boundsForRows(rows).maxX); // trên dãy sạp, không trên lối đi
        expect(normal(p.rotY).x * Math.sign(p.x)).toBeCloseTo(-1);
        expect(p.w).toBeLessThanOrEqual(ROW_MAX_W);
        expect(Math.sign(p.x)).toBe(p.slot === "rowB" ? 1 : -1);
        const poles = p.poles!;
        expect(poles).toHaveLength(3);
        // Hai sào đầu ở khe giữa hai sạp (z = k·6.5 + 3.25), dựng từ đất; vải nằm giữa hai sào đầu.
        for (const q of [poles[0], poles[2]]) {
          expect(((q.z - STALL_SPACING / 2) / STALL_SPACING) % 1).toBeCloseTo(0);
          expect(q.fromY).toBe(0);
          expect(walkable(walkArea(rows), q.x, q.z)).toBe(false); // sào dựng ở khe sạp: không ai đi xuyên
        }
        expect(poles[0].z).toBeLessThan(p.z - p.w / 2);
        expect(poles[2].z).toBeGreaterThan(p.z + p.w / 2);
        // Sào giữa đứng trên mái sạp giữa.
        expect(poles[1].z % STALL_SPACING).toBe(0);
        expect(poles[1].fromY).toBeCloseTo(stallRoofY(Math.abs(p.x)));
        // Đoạn nằm trong chợ.
        expect(poles[0].z).toBeGreaterThan(-STALL_SPACING / 2 - 0.01);
        expect(poles[2].z).toBeLessThan((rows - 1) * STALL_SPACING + STALL_SPACING / 2 + 0.01);
      }
    }
  });

  it("đoạn dãy sạp ở giữa chợ, chợ ngắn vẫn có độ dài dương", () => {
    expect(rowSpan(5)).toEqual({ z: 13, w: ROW_MAX_W });
    expect(rowSpan(6)).toEqual({ z: 13, w: ROW_MAX_W });
    expect(rowSpan(2).w).toBeGreaterThan(0);
    expect(rowSpan(1).w).toBeGreaterThan(0);
  });
});
