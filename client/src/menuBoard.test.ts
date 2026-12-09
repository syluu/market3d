import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { STALL_W, menuBoardPlacement, stallFront } from "./counterLayout.ts";
import { BOARD, BOARD_TOP, FACE_U, ROPE_TOP, WOOD_UV, menuBoardGeometry } from "./menuBoard.ts";
import { FLAP_H, FLAP_Y, ROOF_FRONT_Y, flapX } from "./stallLayout.ts";

describe("menuBoardGeometry (bảng treo)", () => {
  const g = menuBoardGeometry();
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const isWood = (i: number) => uv.getX(i) === Math.fround(WOOD_UV[0]) && uv.getY(i) === Math.fround(WOOD_UV[1]);

  it("treo cao hơn đầu người, dây lên tới mái, mỏng", () => {
    const b = g.boundingBox!;
    expect(b.min.y).toBeGreaterThan(1.6); // cao hơn đầu nhân vật: camera sau lưng nhìn qua đầu người đứng trước sạp
    expect(BOARD_TOP).toBeLessThan(FLAP_Y - FLAP_H / 2); // dưới mép dưới diềm mái: diềm không che chữ
    expect(b.max.y).toBeCloseTo(ROPE_TOP, 5);
    expect(ROPE_TOP).toBeGreaterThan(ROOF_FRONT_Y); // dây chạm mái, không lơ lửng
    expect(b.max.z - b.min.z).toBeLessThan(0.1);
    expect(b.max.x - b.min.x).toBeLessThan(0.95);
    expect(BOARD_TOP - BOARD.bottom).toBeCloseTo(BOARD.h);
  });

  it("ít tam giác (một instance cho mỗi sạp)", () => {
    expect(g.index!.count / 3).toBeLessThanOrEqual(6 * 12);
  });

  it("mặt trước bảng dùng phần bảng đen của texture, mọi mặt khác dùng dải gỗ", () => {
    let face = 0, wood = 0, other = 0;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      if (isWood(i)) wood++;
      else if (u >= 0 && u <= FACE_U + 1e-6) face++;
      else other++;
    }
    expect(face).toBe(4);
    expect(other).toBe(0);
    expect(wood).toBe(uv.count - 4);
    expect(BOARD.w / BOARD.h).toBeCloseTo(128 / 136, 1);
  });

  it("đặt vào sạp: dưới mái giữa diềm và cột trước, nằm trong bề ngang sạp, mặt chữ quay ra lối đi", () => {
    for (const s of [{ x: -8.6, z: 13, side: -1 as const }, { x: 8.6, z: 0, side: 1 as const }]) {
      const p = menuBoardPlacement(s);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.r));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...p.p), q, new THREE.Vector3(...p.s));
      const b = g.boundingBox!.clone().applyMatrix4(m);
      const near = s.side < 0 ? -b.max.x : b.min.x; // |x| nhỏ nhất (phía lối đi)
      const far = s.side < 0 ? -b.min.x : b.max.x; // |x| lớn nhất (phía sạp)
      expect(near).toBeGreaterThan(Math.abs(flapX(s)) + 0.05);
      expect(far).toBeLessThan(Math.abs(stallFront(s)) - 0.05);
      // Không chạm cột góc sạp (z ± STALL_W / 2, bán kính 0.09)
      expect(Math.max(Math.abs(b.min.z - s.z), Math.abs(b.max.z - s.z))).toBeLessThan(STALL_W / 2 - 0.15);
      // Góc phải nhìn từ lối đi
      expect(Math.sign(p.p[2] - s.z)).toBe(s.side);
      // Mặt trước (+z cục bộ) hướng về lối đi
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      expect(Math.sign(n.x)).toBe(-s.side);
    }
  });
});
