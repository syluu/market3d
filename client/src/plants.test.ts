import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PLANT_KINDS, PLANT_RADIUS_MAX, PLANT_TRIS_MAX, plantKindFor, plantModel, plantsGeometry } from "./plants.ts";
import { triangleCount } from "./counterModels.ts";

describe("chậu cây trước sạp", () => {
  it("7 ô liên tiếp đủ 7 loại, hai ô liền nhau không trùng loại", () => {
    for (let start = 0; start < 30; start++) {
      const kinds = Array.from({ length: 7 }, (_, i) => plantKindFor(start + i));
      expect(new Set(kinds).size).toBe(PLANT_KINDS.length);
      expect(plantKindFor(start)).not.toBe(plantKindFor(start + 1));
    }
  });

  it.each(PLANT_KINDS)("%s: ít tam giác, đáy ở mặt đất, không chìa quá rộng, cao vừa tầm", (kind) => {
    for (const seed of [1, 42, 777, 123456]) {
      const g = plantModel(kind, seed);
      expect(triangleCount(g)).toBeLessThanOrEqual(PLANT_TRIS_MAX);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.min.y).toBeLessThan(0.02);
      expect(b.max.y).toBeGreaterThan(0.6);
      expect(b.max.y).toBeLessThan(1.6);
      expect(Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)).toBeLessThanOrEqual(PLANT_RADIUS_MAX);
      expect(g.getAttribute("color")).toBeTruthy();
    }
  });

  it("cùng ô thì cùng kiểu dáng (ổn định giữa các lần dựng chợ), khác ô cùng loại thì khác chi tiết", () => {
    const a = plantModel("flowers", 5).getAttribute("color").array;
    expect(plantModel("flowers", 5).getAttribute("color").array).toEqual(a);
    expect(plantModel("flowers", 6).getAttribute("position").array).not.toEqual(plantModel("flowers", 5).getAttribute("position").array);
  });

  it("gộp mọi chậu thành một geometry đã đặt vào chỗ", () => {
    expect(plantsGeometry([])).toBeNull();
    const g = plantsGeometry([{ slot: 0, x: 3, z: 10, yaw: 0, scale: 1 }, { slot: 1, x: -3, z: 20, yaw: 1, scale: 1.1 }])!;
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.containsPoint(new THREE.Vector3(3, 0.2, 10))).toBe(true);
    expect(b.containsPoint(new THREE.Vector3(-3, 0.2, 20))).toBe(true);
  });
});
