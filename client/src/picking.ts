import * as THREE from "three";

/** Chỉ thử các sạp có giữa quầy cách người chơi ≤ 8 m (spec §7). */
export const PICK_RADIUS = 8;

/** Một vật chọn được trong sạp: bảng menu (productId = null) hoặc một món trên quầy. */
export interface Pickable {
  kind: "menu" | "product";
  stallId: number;
  productId: number | null;
  /** Hộp va chạm theo trục toạ độ thế giới. */
  box: THREE.Box3;
  /** Instance để tô sáng khi rê chuột (null trong test). */
  mesh: THREE.InstancedMesh | null;
  index: number;
}

/** Các vật chọn được của một sạp, kèm điểm đại diện (giữa quầy) để lọc theo khoảng cách. */
export interface StallPicks {
  stallId: number;
  ax: number;
  az: number;
  items: Pickable[];
}

const _hit = new THREE.Vector3();

/**
 * Vật gần gốc tia (camera) nhất mà tia trúng. Chỉ xét sạp cách người chơi (px, pz) ≤ radius,
 * và chỉ thử tia–hộp (rẻ: vài chục phép thử mỗi lần), không raycast vào mesh.
 */
export function pickNearest(
  ray: THREE.Ray, stalls: readonly StallPicks[], px: number, pz: number, radius = PICK_RADIUS,
): Pickable | null {
  const r2 = radius * radius;
  let best: Pickable | null = null;
  let bestD = Infinity;
  for (const s of stalls) {
    if ((s.ax - px) ** 2 + (s.az - pz) ** 2 > r2) continue;
    for (const it of s.items) {
      if (!ray.intersectBox(it.box, _hit)) continue;
      const d = ray.origin.distanceToSquared(_hit);
      if (d < bestD) { bestD = d; best = it; }
    }
  }
  return best;
}

/** Hộp va chạm của một instance: hộp cục bộ của geometry biến đổi theo ma trận instance, nới thêm pad cho dễ bấm. */
export function instanceBox(local: THREE.Box3, matrix: THREE.Matrix4, pad = 0.06): THREE.Box3 {
  return local.clone().applyMatrix4(matrix).expandByScalar(pad);
}

/** Màu instance khi rê chuột. Được nhân với màu đỉnh/texture, nên đặt > 1 để vật sáng lên. */
export const HOVER_COLOR = new THREE.Color(1.9, 1.9, 1.45);
/** Màu instance gốc của mọi vật chọn được. */
const BASE_COLOR = new THREE.Color(1, 1, 1);

export function setHighlight(p: Pickable, on: boolean): void {
  if (!p.mesh?.instanceColor) return;
  p.mesh.setColorAt(p.index, on ? HOVER_COLOR : BASE_COLOR);
  p.mesh.instanceColor.needsUpdate = true;
}
