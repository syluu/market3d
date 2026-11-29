import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { part, type V3 } from "./counterModels.ts";

/**
 * Chậu cây / chậu hoa ở góc trước mỗi sạp. Mỗi sạp một loại cố định theo ô (hai ô liền nhau luôn khác loại),
 * màu hoa, chậu, độ cao, góc xoay thay đổi theo ô. Tất cả gộp thành MỘT geometry màu đỉnh → một draw call cho cả chợ.
 * Quy ước mô hình: đáy ở y = 0, tâm chậu ở (0, 0), đơn vị mét.
 */

export const PLANT_KINDS = ["bush", "flowers", "kumquat", "palm", "cactus", "tulips", "snake"] as const;
export type PlantKind = (typeof PLANT_KINDS)[number];
/** Tam giác tối đa của một chậu (24–40 sạp → ≤ ~16k tam giác cho cả chợ). */
export const PLANT_TRIS_MAX = 420;
/** Bán kính tối đa của chậu + lá nhìn từ trên xuống (m): không chìa vào quầy hay ra giữa lối đi. */
export const PLANT_RADIUS_MAX = 0.42;

/** Loại chậu của ô `slot`: bước 3 trên vòng 7 loại → 7 ô liên tiếp đủ 7 loại, hai ô liền nhau không trùng. */
export const plantKindFor = (slot: number): PlantKind => PLANT_KINDS[(((slot * 3) % 7) + 7) % 7];

function rng(seed: number) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
type R = () => number;
const pick = <T>(r: R, list: readonly T[]) => list[Math.floor(r() * list.length) % list.length];
const between = (r: R, a: number, b: number) => a + (b - a) * r();

const box = () => new THREE.BoxGeometry(1, 1, 1);
const cyl = (top: number, bottom: number, h: number, seg = 8) => new THREE.CylinderGeometry(top, bottom, h, seg);
const ico = () => new THREE.IcosahedronGeometry(1, 0);
const octa = () => new THREE.OctahedronGeometry(1, 0);
const cone = (rad: number, h: number, seg: number) => new THREE.ConeGeometry(rad, h, seg);

const LEAF = [0x4caf6a, 0x3f9a5a, 0x5cbf74, 0x449e5e];
const DARK_LEAF = 0x2f7d4a;
const SOIL = 0x4a3426;
const TERRACOTTA = [0xc0623d, 0xb4583a, 0xcf7448];
const GLAZE = [0x3f7fbf, 0x2a9d8f, 0xe9e2d0, 0x8e5bb5, 0x2f4f6f];
const BLOOM = [0xf28cb1, 0xe5484d, 0xf6c945, 0xf7f3ea, 0xb07ce0, 0xf39c4a, 0xff7aa8];

/** Điểm trên mặt cầu bán kính rad quanh tâm c, chỉ nửa trên (y ≥ −0.2·rad) để quả / hoa không lọt xuống gầm tán. */
function onDome(r: R, c: V3, rad: number): V3 {
  const a = r() * Math.PI * 2, y = between(r, -0.2, 1);
  const k = Math.sqrt(1 - y * y);
  return [c[0] + Math.cos(a) * k * rad, c[1] + y * rad, c[2] + Math.sin(a) * k * rad];
}

/** Chậu tròn: thân + vành + mặt đất. Trả về độ cao mặt đất. */
function roundPot(out: THREE.BufferGeometry[], color: number, rim: number, top: number, bottom: number, h: number): number {
  out.push(part(cyl(top, bottom, h), color, [0, h / 2, 0]));
  out.push(part(cyl(top + 0.03, top + 0.03, 0.06), rim, [0, h - 0.01, 0]));
  out.push(part(cyl(top - 0.01, top - 0.01, 0.02), SOIL, [0, h + 0.02, 0]));
  return h + 0.03;
}

const BUILDERS: Record<PlantKind, (r: R) => THREE.BufferGeometry[]> = {
  // Bụi cây tròn trong chậu đất nung: 4 khối lá chồng nhau, hai sắc xanh.
  bush: (r) => {
    const o: THREE.BufferGeometry[] = [];
    const c = pick(r, TERRACOTTA);
    const y = roundPot(o, c, 0xa9502f, 0.25, 0.18, 0.4);
    const k = between(r, 0.9, 1.15);
    o.push(part(ico(), pick(r, LEAF), [0, y + 0.3 * k, 0], [r(), r(), r()], [0.33 * k, 0.3 * k, 0.33 * k]));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + r();
      o.push(part(ico(), pick(r, LEAF), [Math.cos(a) * 0.15, y + 0.22 * k + r() * 0.12, Math.sin(a) * 0.15], [r(), r(), r()], [0.22 * k, 0.2 * k, 0.22 * k]));
    }
    return o;
  },
  // Chậu sứ men màu, bụi lá thấp, 8 bông hoa một hoặc hai màu.
  flowers: (r) => {
    const o: THREE.BufferGeometry[] = [];
    const glaze = pick(r, GLAZE);
    const y = roundPot(o, glaze, 0xf2efe6, 0.24, 0.17, 0.36);
    o.push(part(ico(), pick(r, LEAF), [0, y + 0.12, 0], [r(), r(), r()], [0.3, 0.18, 0.3]));
    o.push(part(ico(), DARK_LEAF, [0.05, y + 0.18, -0.04], [r(), r(), r()], [0.2, 0.14, 0.2]));
    const c1 = pick(r, BLOOM), c2 = r() < 0.5 ? c1 : pick(r, BLOOM);
    for (let i = 0; i < 8; i++) {
      const p = onDome(r, [0, y + 0.14, 0], 0.27);
      o.push(part(ico(), i % 2 ? c1 : c2, [p[0], Math.max(p[1], y + 0.12), p[2]], [r(), r(), r()], [0.065, 0.05, 0.065]));
    }
    return o;
  },
  // Cây quất (Tết): chậu đỏ viền vàng, thân ngắn, tán tròn xanh đậm, quả cam vàng.
  kumquat: (r) => {
    const o: THREE.BufferGeometry[] = [];
    const y = roundPot(o, 0xb3262b, 0xd9a441, 0.25, 0.19, 0.38);
    const h = between(r, 0.32, 0.42);
    o.push(part(cyl(0.025, 0.035, h, 5), 0x6b4a2f, [0, y + h / 2, 0]));
    const c: V3 = [0, y + h + 0.22, 0];
    o.push(part(ico(), DARK_LEAF, c, [r(), r(), r()], [0.34, 0.3, 0.34]));
    o.push(part(ico(), 0x3a8a52, [c[0] + 0.08, c[1] + 0.1, c[2] - 0.05], [r(), r(), r()], [0.24, 0.22, 0.24]));
    for (let i = 0; i < 11; i++) o.push(part(octa(), i % 4 ? 0xf59a23 : 0xf7b733, onDome(r, c, 0.31), [r(), r(), 0], [0.045, 0.045, 0.045]));
    return o;
  },
  // Cau cảnh: chậu vuông trắng, 3 thân mảnh hơi nghiêng, mỗi thân 5 tàu lá rủ ra ngoài.
  palm: (r) => {
    const o: THREE.BufferGeometry[] = [];
    o.push(part(box(), 0xeeeae2, [0, 0.19, 0], [0, 0, 0], [0.44, 0.38, 0.44]));
    o.push(part(box(), 0xd9d4c8, [0, 0.39, 0], [0, 0, 0], [0.48, 0.04, 0.48]));
    o.push(part(box(), SOIL, [0, 0.405, 0], [0, 0, 0], [0.4, 0.02, 0.4]));
    for (let t = 0; t < 3; t++) {
      const a = (t / 3) * Math.PI * 2 + r() * 0.8;
      const lean = between(r, 0.03, 0.08), h = between(r, 0.7, 1.05);
      const bx = Math.cos(a) * 0.05, bz = Math.sin(a) * 0.05;
      const tx = bx + Math.cos(a) * lean * h, tz = bz + Math.sin(a) * lean * h, ty = 0.41 + h;
      o.push(part(cyl(0.018, 0.026, h, 5), 0x8d6e4a, [(bx + tx) / 2, 0.41 + h / 2, (bz + tz) / 2], [Math.sin(a) * lean, 0, -Math.cos(a) * lean]));
      // Tàu lá: hình thoi dẹt (thon hai đầu như lá thật), gốc ở ngọn thân, 6 lá rủ nhiều ít khác nhau.
      for (let f = 0; f < 6; f++) {
        const fa = (f / 6) * Math.PI * 2 + r() * 0.6;
        const len = between(r, 0.3, 0.36), droop = between(r, 0.6, 0.95);
        const dx = Math.cos(fa), dz = Math.sin(fa), half = len / 2;
        o.push(part(octa(), pick(r, LEAF), [tx + dx * half * Math.cos(droop), ty - Math.sin(droop) * half, tz + dz * half * Math.cos(droop)],
          [0, -fa, -droop], [half, 0.012, 0.075]));
      }
      // Chỏm lá non dựng đứng trên ngọn.
      o.push(part(cone(0.035, 0.18, 4), 0x6fcf87, [tx, ty + 0.07, tz], [0, r(), 0], [1, 1, 0.5]));
    }
    return o;
  },
  // Xương rồng: chậu đất nung nhỏ, mặt sỏi, thân cột hai nhánh, một bông hồng trên ngọn.
  cactus: (r) => {
    const o: THREE.BufferGeometry[] = [];
    o.push(part(cyl(0.2, 0.15, 0.3), pick(r, TERRACOTTA), [0, 0.15, 0]));
    o.push(part(cyl(0.22, 0.22, 0.05), 0xa9502f, [0, 0.3, 0]));
    o.push(part(cyl(0.19, 0.19, 0.02), 0xe3c99a, [0, 0.33, 0]));
    const g = pick(r, [0x5a9e4b, 0x4f8f45, 0x6aa84f]);
    const h = between(r, 0.55, 0.75);
    o.push(part(cyl(0.1, 0.115, h, 7), g, [0, 0.33 + h / 2, 0]));
    o.push(part(new THREE.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), g, [0, 0.33 + h, 0], [0, 0, 0], [0.1, 0.07, 0.1]));
    for (const side of [-1, 1]) {
      const ay = 0.33 + h * between(r, 0.35, 0.55), ah = between(r, 0.18, 0.3);
      o.push(part(cyl(0.05, 0.05, 0.14, 6), g, [side * 0.15, ay, 0], [0, 0, Math.PI / 2]));
      o.push(part(cyl(0.055, 0.06, ah, 6), g, [side * 0.21, ay + ah / 2 - 0.02, 0]));
      o.push(part(new THREE.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), g, [side * 0.21, ay + ah - 0.02, 0], [0, 0, 0], [0.055, 0.04, 0.055]));
    }
    o.push(part(octa(), pick(r, [0xff7aa8, 0xf6c945, 0xe5484d]), [0, 0.33 + h + 0.07, 0], [0, r(), 0], [0.06, 0.04, 0.06]));
    return o;
  },
  // Hộp gỗ trồng tulip: 6 bông nhiều màu, thân và lá xanh.
  tulips: (r) => {
    const o: THREE.BufferGeometry[] = [];
    o.push(part(box(), 0x9c6b3e, [0, 0.14, 0], [0, 0, 0], [0.3, 0.28, 0.6]));
    o.push(part(box(), 0x7d5330, [0, 0.29, 0], [0, 0, 0], [0.34, 0.03, 0.64]));
    o.push(part(box(), SOIL, [0, 0.3, 0], [0, 0, 0], [0.26, 0.02, 0.56]));
    const colors = [pick(r, BLOOM), pick(r, BLOOM), pick(r, BLOOM)];
    for (let i = 0; i < 6; i++) {
      const z = -0.22 + i * 0.088 + between(r, -0.02, 0.02), x = (i % 2 ? 0.06 : -0.06) + between(r, -0.02, 0.02);
      const h = between(r, 0.28, 0.42);
      o.push(part(cyl(0.012, 0.014, h, 4), 0x4f9a4a, [x, 0.31 + h / 2, z]));
      o.push(part(cyl(0.065, 0.04, 0.11, 6), colors[i % 3], [x, 0.31 + h + 0.04, z]));
      o.push(part(box(), 0x5cae55, [x + 0.03, 0.38, z], [0, r() * 3, 0.35], [0.025, 0.16, 0.06]));
    }
    return o;
  },
  // Lưỡi hổ: chậu xi măng trụ thẳng, 7 lá dẹt nhọn đứng, viền vàng nhạt ở lá ngoài.
  snake: (r) => {
    const o: THREE.BufferGeometry[] = [];
    const y = roundPot(o, pick(r, [0x9aa0a6, 0x7c838a, 0xb8b2a6]), 0x6e747a, 0.22, 0.22, 0.38);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + r() * 0.5;
      const d = i === 0 ? 0 : between(r, 0.06, 0.12);
      const h = i === 0 ? 0.95 : between(r, 0.55, 0.85);
      const tilt = i === 0 ? 0 : between(r, 0.08, 0.2);
      o.push(part(cone(0.06, h, 4), i % 3 ? 0x2e6b3f : 0x5f8f3a, [Math.cos(a) * d, y + h / 2, Math.sin(a) * d],
        [Math.sin(a) * tilt, a, -Math.cos(a) * tilt], [1, 1, 0.3]));
    }
    return o;
  },
};

/** Geometry gộp của một chậu (đáy y = 0, tâm (0, 0)); `seed` đổi màu hoa / chậu / độ cao / góc lá. */
export function plantModel(kind: PlantKind, seed: number): THREE.BufferGeometry {
  const parts = BUILDERS[kind](rng(seed));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!g) throw new Error(`Không gộp được chậu ${kind}`);
  return g;
}

export interface PlantPlacement { slot: number; x: number; z: number; yaw: number; scale: number }

/** Mọi chậu của chợ trong một geometry (đã đặt vào chỗ). null nếu không có ô nào. */
export function plantsGeometry(list: readonly PlantPlacement[]): THREE.BufferGeometry | null {
  if (!list.length) return null;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const geos = list.map((p) => {
    const g = plantModel(plantKindFor(p.slot), p.slot * 7919 + 13);
    g.applyMatrix4(m.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale)));
    return g;
  });
  const all = mergeGeometries(geos);
  for (const g of geos) g.dispose();
  all?.computeBoundingSphere();
  return all;
}
