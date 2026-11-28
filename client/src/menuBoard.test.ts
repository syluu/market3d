import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BOUNDS } from "../../shared/config.ts";
import { menuBoardPlacement, stallFront } from "./counterLayout.ts";
import { BACK_FOOT_Z, BOARD, FACE_U, WOOD_UV, menuBoardGeometry } from "./menuBoard.ts";

describe("menuBoardGeometry (giá vẽ chữ A)", () => {
  const g = menuBoardGeometry();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const isWood = (i: number) => uv.getX(i) === Math.fround(WOOD_UV[0]) && uv.getY(i) === Math.fround(WOOD_UV[1]);

  it("đứng trên đất: đáy y = 0, cao ≈ 1.45 m, chân sau chĩa ra sau (−z), mặt trước không nhô quá 10 cm", () => {
    const b = g.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 5);
    expect(b.max.y).toBeGreaterThan(1.35);
    expect(b.max.y).toBeLessThan(1.5);
    expect(b.min.z).toBeLessThan(BACK_FOOT_Z + 0.05);
    expect(b.max.z).toBeLessThan(0.1);
    expect(b.max.x - b.min.x).toBeLessThan(0.85);
  });

  it("ít tam giác (một instance cho mỗi sạp)", () => {
    expect(g.index!.count / 3).toBeLessThanOrEqual(10 * 12);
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
    expect(WOOD_UV[0]).toBeGreaterThan(FACE_U);
  });

  it("mặt bảng nghiêng ra sau: đỉnh bảng lùi về −z so với đáy bảng", () => {
    let topZ = 0, botZ = 0;
    for (let i = 0; i < uv.count; i++) {
      if (isWood(i)) continue;
      if (uv.getY(i) > 0.5) topZ = pos.getZ(i); else botZ = pos.getZ(i);
    }
    expect(topZ).toBeLessThan(botZ - 0.05);
    expect(BOARD.w / BOARD.h).toBeCloseTo(128 / 170, 1);
  });

  it("đặt vào sạp: nằm giữa mép lối đi và mép trước sạp, không chạm sạp, không lấn vào chỗ đi", () => {
    for (const s of [{ x: -8.6, z: 13, side: -1 as const }, { x: 8.6, z: 0, side: 1 as const }]) {
      const p = menuBoardPlacement(s);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(...p.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.r)), new THREE.Vector3(...p.s));
      const b = g.boundingBox!.clone().applyMatrix4(m);
      const near = s.side < 0 ? -b.max.x : b.min.x; // |x| nhỏ nhất (phía lối đi)
      const far = s.side < 0 ? -b.min.x : b.max.x; // |x| lớn nhất (phía sạp)
      expect(near).toBeGreaterThan(BOUNDS.maxX);
      expect(far).toBeLessThan(Math.abs(stallFront(s)) - 0.05);
    }
  });
});
