import { describe, expect, it } from "vitest";
import { MIN_ROWS, boundsForRows, marketEndZ, stageZone } from "./config.ts";
import {
  STAGE_DECK_HALF_W, STAGE_DECK_Y, STAGE_PLAZA_HALF_W, STAGE_RAIL_GAP, STAGE_STEPS_HALF_W,
  clampWalk, groundHeight, stageLayout, walkExtent, walkRects, walkSegment,
} from "./stage.ts";

describe("bố cục sân khấu", () => {
  it("nằm trong stageZone, đi theo số hàng; sân trước bắt đầu ở cuối chợ", () => {
    for (const rows of [MIN_ROWS, 6, 12]) {
      const L = stageLayout(rows), Z = stageZone(rows);
      expect(L.z0).toBe(marketEndZ(rows));
      expect(L.stepsZ).toBeGreaterThan(L.z0 + 10); // chỗ cho khán giả
      expect(L.frontZ).toBeGreaterThan(L.stepsZ);
      expect(L.screenZ).toBeLessThan(L.backZ);
      expect(L.backZ).toBeLessThan(Z.maxZ);
      expect(STAGE_DECK_HALF_W).toBeLessThan(Z.maxX);
    }
    expect(stageLayout(7).z0 - stageLayout(5).z0).toBeCloseTo(13);
  });
  it("vùng đi: lối đi chợ giữ nguyên, sân trước rộng ±15 m, nằm trong stageZone", () => {
    const rects = walkRects(MIN_ROWS);
    expect(rects[0]).toEqual(boundsForRows(MIN_ROWS));
    const ext = walkExtent(rects), Z = stageZone(MIN_ROWS);
    expect(ext.maxX).toBe(STAGE_PLAZA_HALF_W);
    expect(ext.maxZ).toBeLessThan(Z.maxZ);
    expect(ext.minZ).toBe(boundsForRows(MIN_ROWS).minZ);
  });
});

describe("clampWalk / walkSegment", () => {
  const rects = walkRects(MIN_ROWS);
  const L = stageLayout(MIN_ROWS);
  it("điểm trong vùng giữ nguyên; ngoài thì về điểm gần nhất", () => {
    expect(clampWalk(rects, 0, 10)).toEqual({ x: 0, z: 10 });
    expect(clampWalk(rects, 12, L.z0 + 3)).toEqual({ x: 12, z: L.z0 + 3 }); // sân trước rộng
    expect(clampWalk(rects, 12, 10)).toEqual({ x: 6.2, z: 10 }); // giữa chợ: lối đi ±6.2 (ô sạp)
    expect(clampWalk(rects, 0, -50)).toEqual({ x: 0, z: -6 });
    const back = clampWalk(rects, 0, 500);
    expect(back.z).toBeLessThan(L.screenZ);
  });
  it("không bước thẳng từ mặt đất lên sàn: bị giữ ở mép dải trước sân khấu", () => {
    const from = { x: 8, z: L.frontZ - STAGE_RAIL_GAP - 0.05 };
    const to = walkSegment(rects, from.x, from.z, 8, L.frontZ + 0.4);
    expect(to.z).toBeCloseTo(L.frontZ - STAGE_RAIL_GAP);
    // Từ cạnh bậc sang ngang ra mặt đất cũng không được (lan can).
    const side = walkSegment(rects, STAGE_STEPS_HALF_W - 0.05, L.stepsZ + 1, STAGE_STEPS_HALF_W + 0.6, L.stepsZ + 1);
    expect(side.x).toBeCloseTo(STAGE_STEPS_HALF_W);
  });
  it("đi bậc lên sàn được; cắt góc lối đi ↔ sân trước một chút vẫn được", () => {
    expect(walkSegment(rects, 0, L.stepsZ - 0.3, 0, L.frontZ + 0.3)).toEqual({ x: 0, z: L.frontZ + 0.3 });
    expect(walkSegment(rects, 6.0, L.z0 - 0.3, 6.5, L.z0 + 0.2)).toEqual({ x: 6.5, z: L.z0 + 0.2 });
  });
  it("xuất phát ngoài vùng đi (vừa đổi số hàng) → chỉ kẹp điểm đến", () => {
    expect(walkSegment(rects, 30, 30, 0, 10)).toEqual({ x: 0, z: 10 });
  });
});

describe("groundHeight", () => {
  const L = stageLayout(MIN_ROWS);
  it("mặt đất 0, sàn = deckY, bậc tăng dần", () => {
    expect(groundHeight(L, 0, L.z0 + 2)).toBe(0);
    expect(groundHeight(L, 0, L.frontZ + 2)).toBe(STAGE_DECK_Y);
    expect(groundHeight(L, 9, L.frontZ + 2)).toBe(STAGE_DECK_Y);
    expect(groundHeight(L, 0, L.stepsZ)).toBe(0);
    const mid = groundHeight(L, 0, (L.stepsZ + L.frontZ) / 2);
    expect(mid).toBeCloseTo(STAGE_DECK_Y / 2);
    expect(groundHeight(L, 8, (L.stepsZ + L.frontZ) / 2)).toBe(0); // cạnh bậc là mặt đất
    expect(groundHeight(L, 0, L.backZ + 1)).toBe(0);
  });
});
