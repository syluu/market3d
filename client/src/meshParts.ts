import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Dựng nhiều khối nhỏ thành MỘT geometry có màu đỉnh (một draw call). Dùng chung cho cổng chào và sân khấu. */

export type V3 = [number, number, number];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

// Khối đơn vị dùng chung khi dựng (bị gộp vào geometry của cổng, giải phóng ngay sau khi dựng).
export const unit = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  cyl: (seg = 8) => new THREE.CylinderGeometry(0.5, 0.5, 1, seg),
  cone: (seg = 7) => new THREE.ConeGeometry(0.5, 1, seg),
  ico: (detail = 0) => new THREE.IcosahedronGeometry(0.5, detail),
};

/** Gom nhiều khối, mỗi khối một màu (màu đỉnh), thành một geometry → một draw call. */
export class Parts {
  private list: THREE.BufferGeometry[] = [];
  /** Thêm geo (bị dispose sau khi chép) với màu, vị trí, góc xoay (Euler XYZ), tỉ lệ. */
  add(geo: THREE.BufferGeometry, color: number, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    const n = g.attributes.position.count;
    _c.setHex(color);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    _e.set(r[0], r[1], r[2]);
    g.applyMatrix4(_m.compose(_p.set(...p), _q.setFromEuler(_e), _s.set(...s)));
    this.list.push(g);
    return this;
  }
  box(color: number, p: V3, s: V3, r: V3 = [0, 0, 0]) { return this.add(unit.box(), color, p, r, s); }
  get empty() { return this.list.length === 0; }
  /** Gộp thành một geometry (null nếu rỗng). Các phần con được giải phóng. */
  build(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list)!;
    for (const x of this.list) x.dispose();
    this.list = [];
    g.computeBoundingSphere();
    return g;
  }
}

