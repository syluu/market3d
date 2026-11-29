import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CategoryId } from "../../shared/catalog.ts";

/**
 * Mô hình low-poly cho đồ bày trên quầy, mỗi loại sản phẩm một mô hình (scene.ts vẽ mỗi loại bằng một InstancedMesh).
 * Quy ước: mặt trước quay về +z, đáy ở y = 0, đơn vị mét theo cỡ thật. Màu nằm trong màu đỉnh.
 */

export const MODEL_TRIS_MAX = 150;

export type V3 = [number, number, number];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Một khối của mô hình: đưa về non-indexed (để gộp được với khối 20 mặt), đặt vị trí, gắn màu đỉnh. */
export function part(geo: THREE.BufferGeometry, color: number, p: V3, r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.applyMatrix4(_m.compose(new THREE.Vector3(...p), _q.setFromEuler(_e.set(...r)), new THREE.Vector3(...s)));
  _c.setHex(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

const box = () => new THREE.BoxGeometry(1, 1, 1);
const cyl = (top: number, bottom: number, h: number, seg: number) => new THREE.CylinderGeometry(top, bottom, h, seg);
const ico = () => new THREE.IcosahedronGeometry(1, 0);

const DARK = 0x2b2f36, SILVER = 0xc8ccd2, SCREEN = 0x5fa8e8, RED = 0xe0675a, YELLOW = 0xf2c14e, WHITE = 0xf4f1ea;

const BUILDERS: Record<CategoryId, () => THREE.BufferGeometry[]> = {
  // Điện thoại dựng trên đế, ngả ra sau.
  phone: () => [
    part(box(), 0x8a8f98, [0, 0.015, 0.02], [0, 0, 0], [0.16, 0.03, 0.12]),
    part(box(), DARK, [0, 0.17, 0], [-0.25, 0, 0], [0.15, 0.3, 0.02]),
    part(box(), SCREEN, [0, 0.173, 0.0116], [-0.25, 0, 0], [0.13, 0.26, 0.004]),
  ],
  // Tai nghe chụp tai: nửa vòng xuyến đứng + hai chụp tai.
  headphones: () => [
    part(new THREE.TorusGeometry(0.13, 0.018, 4, 10, Math.PI), DARK, [0, 0.07, 0]),
    part(cyl(0.055, 0.055, 0.05, 8), RED, [-0.13, 0.06, 0], [0, 0, Math.PI / 2]),
    part(cyl(0.055, 0.055, 0.05, 8), RED, [0.13, 0.06, 0], [0, 0, Math.PI / 2]),
  ],
  // Laptop mở, màn hình ngả ra sau.
  laptop: () => [
    part(box(), SILVER, [0, 0.012, 0.04], [0, 0, 0], [0.42, 0.024, 0.28]),
    part(box(), 0x3a3f47, [0, 0.026, 0.06], [0, 0, 0], [0.36, 0.004, 0.14]),
    part(box(), SILVER, [0, 0.14, -0.1], [-0.3, 0, 0], [0.42, 0.26, 0.016]),
    part(box(), SCREEN, [0, 0.143, -0.0905], [-0.3, 0, 0], [0.38, 0.22, 0.004]),
  ],
  // Bánh burger trên đĩa: vỏ bánh dưới, nhân thịt, lát phô mai (góc chìa ra), vỏ bánh trên hình vòm.
  food: () => [
    part(cyl(0.15, 0.12, 0.02, 8), WHITE, [0, 0.01, 0]),
    part(cyl(0.085, 0.075, 0.03, 8), 0xd99a4e, [0, 0.035, 0]),
    part(cyl(0.092, 0.092, 0.022, 8), 0x6b3a22, [0, 0.061, 0]),
    part(box(), YELLOW, [0, 0.075, 0], [0, Math.PI / 4, 0], [0.15, 0.008, 0.15]),
    part(new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), 0xe0a458, [0, 0.078, 0], [0, 0, 0], [0.088, 0.065, 0.088]),
  ],
  // Ly trà sữa: ly màu trà sữa, lớp trân châu đen ở đáy, nắp, ống hút.
  drink: () => [
    part(cyl(0.06, 0.045, 0.2, 8), 0xe2c08d, [0, 0.1, 0]),
    part(cyl(0.0495, 0.0465, 0.04, 8), 0x3b2416, [0, 0.02, 0]),
    part(cyl(0.063, 0.063, 0.015, 8), 0xffffff, [0, 0.2075, 0]),
    part(cyl(0.008, 0.008, 0.12, 4), RED, [0.015, 0.27, 0], [0, 0, 0.15]),
  ],
  // Gấu bông: thân, đầu, hai tai, mõm.
  toy: () => [
    part(ico(), 0xc68b59, [0, 0.08, 0], [0, 0, 0], [0.085, 0.09, 0.075]),
    part(ico(), 0xc68b59, [0, 0.2, 0.01], [0, 0, 0], [0.07, 0.065, 0.065]),
    part(ico(), 0xc68b59, [-0.055, 0.255, 0], [0, 0, 0], [0.025, 0.025, 0.02]),
    part(ico(), 0xc68b59, [0.055, 0.255, 0], [0, 0, 0], [0.025, 0.025, 0.02]),
    part(ico(), 0xf1d3b3, [0, 0.19, 0.065], [0, 0, 0], [0.03, 0.022, 0.02]),
  ],
  // Áo thun treo trên giá nhỏ, mặt áo quay ra lối đi (nhìn từ xa vẫn ra dáng áo).
  clothing: () => [
    part(box(), 0x8a8f98, [0, 0.01, 0], [0, 0, 0], [0.18, 0.02, 0.1]),
    part(cyl(0.008, 0.008, 0.36, 4), 0x8a8f98, [0, 0.19, -0.02]),
    part(box(), 0x3a7bd5, [0, 0.235, 0], [0, 0, 0], [0.2, 0.22, 0.03]),
    part(box(), 0x3a7bd5, [-0.135, 0.31, 0], [0, 0, 0.55], [0.1, 0.07, 0.028]),
    part(box(), 0x3a7bd5, [0.135, 0.31, 0], [0, 0, -0.55], [0.1, 0.07, 0.028]),
    part(box(), WHITE, [0, 0.338, 0.002], [0, 0, 0], [0.07, 0.016, 0.032]),
  ],
  // "Khác": hộp quà có ruy băng và nơ.
  other: () => [
    part(box(), 0xe85d8a, [0, 0.1, 0], [0, 0, 0], [0.22, 0.2, 0.22]),
    part(box(), YELLOW, [0, 0.1, 0], [0, 0, 0], [0.04, 0.204, 0.224]),
    part(box(), YELLOW, [0, 0.1, 0], [0, 0, 0], [0.224, 0.204, 0.04]),
    part(new THREE.TorusGeometry(0.035, 0.012, 3, 6), YELLOW, [-0.03, 0.225, 0], [0, 0, 0.5]),
    part(new THREE.TorusGeometry(0.035, 0.012, 3, 6), YELLOW, [0.03, 0.225, 0], [0, 0, -0.5]),
  ],
};

/** Geometry đã gộp của một loại (có boundingBox để scene.ts tính hộp va chạm). */
export function counterModel(cat: CategoryId): THREE.BufferGeometry {
  const parts = BUILDERS[cat]();
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!g) throw new Error(`Không gộp được mô hình ${cat}`);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Vật liệu chung: màu đỉnh × màu instance (trắng, hoặc HOVER_COLOR khi rê chuột). */
export const counterMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

export const triangleCount = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
