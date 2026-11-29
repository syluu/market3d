import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { clampWalk, walkRects } from "../../shared/stage.ts";
import { MIN_ROWS, STREET_HALF_WIDTH } from "../../shared/config.ts";
import {
  FINAL_STEP, OCCUPIED_R, VIEW_ROW_GAP, VIEW_SIDE_GAP, VIEW_X, atStall, chooseViewSpot, faceStallYaw, preSpot, viewSpots,
} from "./stallApproach.ts";

const A0 = slotPosition(0); // bên trái, z = 0
const B0 = slotPosition(1); // bên phải, đối diện A0
const A1 = slotPosition(2); // bên trái, sạp kế tiếp (z = 6.5)

describe("atStall", () => {
  it("đứng trước quầy A0 là ở A0; giữa lối đi không thuộc sạp nào; người bán ngồi sau quầy là ở sạp mình", () => {
    expect(atStall(A0, -5.5, 0.5)).toBe(true);
    expect(atStall(B0, -5.5, 0.5)).toBe(false);
    expect(atStall(A1, -5.5, 0.5)).toBe(false);
    expect(atStall(A0, 0, 0)).toBe(false);
    expect(atStall(B0, 8.6, 0)).toBe(true);
  });
});

describe("chỗ đứng xem hàng", () => {
  it("chỗ đầu tiên: sát vạch xanh phía lối đi, đối diện món vừa bấm; trong vùng đi được", () => {
    const [p] = viewSpots(B0, 1.2);
    expect(p).toEqual({ x: VIEW_X, z: 1.2 });
    expect(p.x).toBeLessThan(STREET_HALF_WIDTH);
    expect(viewSpots(A0, 0)[0].x).toBe(-VIEW_X);
    const rects = walkRects(MIN_ROWS);
    for (const s of [A0, B0, A1]) for (const q of viewSpots(s, s.z + 9)) {
      expect(clampWalk(rects, q.x, q.z)).toEqual(q);
      expect(clampWalk(rects, preSpot(s, q).x, q.z)).toEqual(preSpot(s, q));
    }
  });

  it("có người đứng rồi: đứng cạnh (dọc quầy) trước, kín hàng đầu thì đứng sau (lùi ra lối đi); không trùng ai", () => {
    const first = chooseViewSpot(B0, 0, []);
    expect(first).toEqual({ x: VIEW_X, z: 0 });
    const second = chooseViewSpot(B0, 0, [first]);
    expect(second).toEqual({ x: VIEW_X, z: VIEW_SIDE_GAP });
    const third = chooseViewSpot(B0, 0, [first, second]);
    expect(third).toEqual({ x: VIEW_X, z: -VIEW_SIDE_GAP });
    const row0 = viewSpots(B0, 0).filter((p) => p.x === VIEW_X);
    const behind = chooseViewSpot(B0, 0, row0);
    expect(behind).toEqual({ x: VIEW_X - VIEW_ROW_GAP, z: 0 });
    // Người đứng lệch một chút vẫn tính là chiếm chỗ.
    expect(chooseViewSpot(B0, 0, [{ x: VIEW_X + 0.3, z: 0.2 }])).not.toEqual(first);
    for (const p of [first, second, third, behind]) {
      for (const q of [first, second, third, behind]) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(OCCUPIED_R);
    }
  });

  it("bước cuối hướng thẳng vào sạp; hướng mặt quay vào sạp", () => {
    const s = chooseViewSpot(A0, 0, []);
    const pre = preSpot(A0, s);
    expect(pre).toEqual({ x: s.x + FINAL_STEP, z: s.z }); // A0 bên trái: lối đi ở phía x dương
    expect(Math.atan2(s.x - pre.x, s.z - pre.z)).toBeCloseTo(faceStallYaw(A0));
    expect(faceStallYaw(B0)).toBeCloseTo(Math.PI / 2);
  });
});
