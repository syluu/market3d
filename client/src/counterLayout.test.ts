import { describe, expect, it } from "vitest";
import {
  COUNTER_GAP, COUNTER_TOP_Y, MODEL_SCALE, SHELF_TOP_Y, counterPlacements, shelfX, counterX, menuBoardPlacement, pickAnchor, skipLegacyItemRand,
} from "./counterLayout.ts";

const A = { x: -8.6, z: 13, side: -1 as const }; // ô bên trái (A)
const B = { x: 8.6, z: 13, side: 1 as const }; // ô bên phải (B)
const goods = (n: number) => Array.from({ length: n }, (_, i) => ({ productId: i + 1, category: "phone" as const }));

describe("counterPlacements", () => {
  it("5 món: cách đều 0.95 m, căn giữa quầy, trên mặt quầy, quay ra lối đi", () => {
    const pl = counterPlacements(B, goods(5));
    expect(pl.map((p) => p.productId)).toEqual([1, 2, 3, 4, 5]);
    pl.forEach((p, i) => {
      expect(p.p[0]).toBeCloseTo(7.5);
      expect(p.p[1]).toBeCloseTo(COUNTER_TOP_Y);
      expect(p.p[2]).toBeCloseTo(13 + (i - 2) * COUNTER_GAP);
      expect(p.r[1]).toBeCloseTo(-Math.PI / 2); // mặt trước (+z) quay về −x, tức về lối đi
      expect(p.s).toEqual([MODEL_SCALE, MODEL_SCALE, MODEL_SCALE]);
      expect(p.index).toBe(i);
    });
  });

  it("bên trái: quầy ở x = −7.5, quay về +x", () => {
    const [p] = counterPlacements(A, goods(1));
    expect(p.p[0]).toBeCloseTo(-7.5);
    expect(p.r[1]).toBeCloseTo(Math.PI / 2);
    expect(counterX(A)).toBeCloseTo(-7.5);
  });

  it("món thứ 6 trở đi lên kệ sau lưng (mặt tủ y 1.6, x = 9.85 bên phải), căn giữa theo số món trên kệ; tối đa 10 món", () => {
    const pl = counterPlacements(B, goods(7));
    expect(pl.map((p) => p.productId)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const p of pl.slice(0, 5)) { expect(p.p[0]).toBeCloseTo(7.5); expect(p.p[1]).toBeCloseTo(COUNTER_TOP_Y); }
    const back = pl.slice(5);
    for (const p of back) { expect(p.p[0]).toBeCloseTo(9.85); expect(p.p[1]).toBeCloseTo(SHELF_TOP_Y); expect(p.r[1]).toBeCloseTo(-Math.PI / 2); }
    expect(back.map((p) => p.p[2])).toEqual([expect.closeTo(13 - COUNTER_GAP / 2), expect.closeTo(13 + COUNTER_GAP / 2)]);
    expect(shelfX(A)).toBeCloseTo(-9.85);
    expect(counterPlacements(B, goods(12)).map((p) => p.productId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("ít món thì căn giữa", () => {
    expect(counterPlacements(B, goods(1))[0].p[2]).toBeCloseTo(13);
    expect(counterPlacements(B, goods(2)).map((p) => p.p[2])).toEqual([
      expect.closeTo(13 - COUNTER_GAP / 2), expect.closeTo(13 + COUNTER_GAP / 2),
    ]);
    expect(counterPlacements(B, [])).toEqual([]);
  });
});

describe("bảng menu và điểm đại diện", () => {
  it("bảng menu treo ở góc trước bên phải sạp (nhìn từ lối đi), quay ra lối đi", () => {
    const b = menuBoardPlacement(B);
    expect(b.p).toEqual([expect.closeTo(6.85), 0, expect.closeTo(13 + 5.4 / 2 - 0.6)]);
    expect(b.r).toEqual([0, expect.closeTo(-Math.PI / 2), 0]);
    expect(b.s).toEqual([1, 1, 1]);
    // Sạp bên trái: nhìn về −x thì bên phải là −z.
    expect(menuBoardPlacement(A).p).toEqual([expect.closeTo(-6.85), 0, expect.closeTo(A.z - 5.4 / 2 + 0.6)]);
    expect(menuBoardPlacement(A).r[1]).toBeCloseTo(Math.PI / 2);
  });
  it("điểm đại diện là giữa quầy", () => {
    expect(pickAnchor(B)).toEqual({ x: expect.closeTo(7.5), z: 13 });
  });
});

describe("skipLegacyItemRand", () => {
  it("gọi rand() đúng số lần như vòng bày hộp giả cũ: 1 + 4n, n = 3 + floor(r·3)", () => {
    for (const first of [0, 0.4, 0.99]) {
      let calls = 0;
      const seq = [first, 0.5];
      const rand = () => seq[calls++ % seq.length];
      skipLegacyItemRand(rand);
      expect(calls).toBe(1 + 4 * (3 + Math.floor(first * 3)));
    }
  });
});
