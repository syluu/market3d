import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { clampWalk, walkRects } from "../../shared/stage.ts";
import { MIN_ROWS } from "../../shared/config.ts";
import { approachPoint, atStall } from "./stallApproach.ts";

const A0 = slotPosition(0); // bên trái, z = 0
const B0 = slotPosition(1); // bên phải, đối diện A0
const A1 = slotPosition(2); // bên trái, sạp kế tiếp (z = 6.5)

describe("đứng trước sạp nào thì xem / mua sạp đó", () => {
  it("đứng trước quầy A0: là ở A0, không phải sạp đối diện hay sạp bên cạnh", () => {
    const x = -5.5, z = 0.5;
    expect(atStall(A0, x, z)).toBe(true);
    expect(atStall(B0, x, z)).toBe(false);
    expect(atStall(A1, x, z)).toBe(false);
  });
  it("giữa lối đi không thuộc sạp nào; người bán ngồi sau quầy vẫn là ở sạp mình", () => {
    expect(atStall(A0, 0, 0)).toBe(false);
    expect(atStall(B0, 0, 0)).toBe(false);
    expect(atStall(B0, 8.6, 0)).toBe(true);
  });
  it("chỗ tự đi tới: trước quầy, trong vùng đi được, đối diện món vừa bấm, và tính là đang ở sạp đó", () => {
    const rects = walkRects(MIN_ROWS);
    for (const [s, z] of [[B0, 1.2], [A1, 6.5 + 9], [A0, -9]] as const) {
      const p = approachPoint(s, z);
      expect(clampWalk(rects, p.x, p.z)).toEqual(p);
      expect(atStall(s, p.x, p.z)).toBe(true);
    }
    expect(approachPoint(B0, 1.2).z).toBeCloseTo(1.2);
    expect(Math.sign(approachPoint(B0, 0).x)).toBe(1);
    expect(Math.sign(approachPoint(A0, 0).x)).toBe(-1);
  });
});
