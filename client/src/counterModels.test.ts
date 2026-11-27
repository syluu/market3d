import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../../shared/catalog.ts";
import { COUNTER_GAP, MODEL_SCALE } from "./counterLayout.ts";
import { MODEL_TRIS_MAX, counterModel, triangleCount } from "./counterModels.ts";

describe("counterModel", () => {
  for (const { id } of CATEGORIES) {
    it(`${id}: ít tam giác, có màu đỉnh, đứng trên mặt quầy, vừa một vị trí bày`, () => {
      const g = counterModel(id);
      expect(triangleCount(g)).toBeGreaterThan(0);
      expect(triangleCount(g)).toBeLessThanOrEqual(MODEL_TRIS_MAX);
      expect(g.getAttribute("color")?.itemSize).toBe(3);
      expect(g.getAttribute("normal")).toBeTruthy();
      const b = g.boundingBox!;
      expect(b.min.y).toBeGreaterThanOrEqual(-0.005);
      expect(b.min.y).toBeLessThan(0.02);
      const size = b.getSize(new THREE.Vector3());
      // Sau khi phóng to, bề ngang và bề sâu không lấn sang vị trí bên cạnh (và vừa quầy sâu 1.1 m).
      expect(Math.max(size.x, size.z) * MODEL_SCALE).toBeLessThan(COUNTER_GAP);
      expect(size.y).toBeLessThanOrEqual(0.4);
    });
  }
});
