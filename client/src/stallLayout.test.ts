import { describe, expect, it } from "vitest";
import { BOUNDS } from "../../shared/config.ts";
import { slotPosition } from "../../shared/catalog.ts";
import { STALL_W, stallFront } from "./counterLayout.ts";
import {
  BULB_R, FLAP_H, FLAP_Y, FOLLOW_CAM, LANTERN_R, ROOF_FRONT_Y, SIGN_BOTTOM, SIGN_TOP, SIGN_W,
  bulbPositions, flapX, lanternPositions, signBoardX, signX,
} from "./stallLayout.ts";

const A = slotPosition(4); // A03: x = −8.6, z = 13
const B = slotPosition(1); // B01: x = 8.6, z = 0

/** "Ở phía lối đi so với mặt biển": |x| nhỏ hơn (lối đi ở x = 0). */
const aisleSide = (x: number, s: { side: -1 | 1 }, sx: number) => s.side * (x - sx) < 0;

/** Các vật có thể nằm giữa camera và biển tên: [x gần lối đi nhất, đỉnh y, z min, z max]. */
function occluders(s: typeof A) {
  const out: { name: string; x: number; top: number; z0: number; z1: number }[] = [];
  out.push({ name: "diềm", x: flapX(s) - s.side * 0.025, top: FLAP_Y + FLAP_H / 2, z0: s.z - 3, z1: s.z + 3 });
  for (const [x, y, z] of bulbPositions(s)) out.push({ name: "bóng đèn", x: x - s.side * BULB_R, top: y + BULB_R, z0: z, z1: z });
  for (const [x, y, z] of lanternPositions(s)) out.push({ name: "lồng đèn", x: x - s.side * LANTERN_R, top: y + LANTERN_R, z0: z, z1: z });
  out.push({ name: "cột trước", x: stallFront(s) - s.side * 0.09, top: 3.1, z0: s.z - STALL_W / 2, z1: s.z + STALL_W / 2 });
  return out;
}

describe("biển tên trên mép trước mái", () => {
  it("dựng trên mép trước mái, nhô ra trước diềm; tấm nền ở sau mặt chữ", () => {
    for (const s of [A, B]) {
      expect(SIGN_BOTTOM).toBeGreaterThan(ROOF_FRONT_Y);
      expect(aisleSide(signX(s), s, flapX(s) - s.side * 0.025)).toBe(true);
      expect(aisleSide(signX(s), s, signBoardX(s))).toBe(true);
      // ngoài vùng người chơi đi được → camera đi theo không bao giờ đứng sát mặt biển
      expect(Math.abs(signX(s))).toBeGreaterThan(BOUNDS.maxX);
    }
  });

  it("mọi vật ở phía lối đi so với mặt biển (diềm, dây đèn, lồng đèn, cột) đều thấp hơn mép dưới biển", () => {
    // Camera luôn cao hơn mép dưới biển, nên vật thấp hơn mép dưới chiếu lên mặt biển càng thấp hơn → không che chữ.
    expect(FOLLOW_CAM.height).toBeGreaterThan(SIGN_TOP);
    for (const s of [A, B]) {
      for (const o of occluders(s)) {
        if (!aisleSide(o.x, s, signX(s))) continue;
        expect(o.top, o.name).toBeLessThan(SIGN_BOTTOM);
      }
    }
  });

  it("vật cao hơn mép dưới biển chỉ nằm sau mặt biển (bị biển che, không che biển)", () => {
    for (const s of [A, B]) {
      for (const o of occluders(s)) if (o.top >= SIGN_BOTTOM) expect(aisleSide(o.x, s, signX(s)), o.name).toBe(false);
    }
  });

  it("biển rộng 4.2 m, nằm gọn giữa hai cột trước", () => {
    expect(SIGN_W).toBeLessThan(STALL_W);
  });
});
