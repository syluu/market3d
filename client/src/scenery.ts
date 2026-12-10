import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GATE_Z, LAWN_INNER_X, STALL_SPACING, marketEndZ, stageZone, streetLength } from "../../shared/config.ts";
import { Parts, unit } from "./meshParts.ts";

/**
 * Cảnh nền quanh chợ (ngoài vùng đi được, chỉ để nhìn): thảm cỏ, hàng rào cây sau sạp, rừng cây nhiều lớp,
 * khu lều ăn uống hai bên sân khấu, dãy nhà phố mờ trong sương ở xa.
 *
 * Chi phí cố định, không tăng theo số người:
 *  1. thảm cỏ: một mesh, một texture canvas nhỏ lặp lại (luôn hiện, kể cả chất lượng Thấp);
 *  2. mọi khối có màu (cây, lều, bàn ghế, nhà…) gộp thành MỘT geometry màu đỉnh, Lambert;
 *  3. bóng đèn dây ở khu lều: một geometry MeshBasic.
 * Mục 2–3 là "decor" (ẩn ở chất lượng Thấp). Không bóng đổ, không cập nhật mỗi khung hình.
 */

/** Mép trong thảm cỏ dọc dãy sạp (lưng sạp ở |x| ≈ 10.2). */
const LAWN_X0 = LAWN_INNER_X;
/** Mép trong thảm cỏ hai bên sân khấu (cột cờ sân trước ở |x| ≈ 16.3). */
const LAWN_STAGE_X0 = 17.8;
const LAWN_X1 = 90;

function rng(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function grassTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#86c06a";
  g.fillRect(0, 0, 128, 128);
  const r = rng(5);
  for (let i = 0; i < 420; i++) {
    const x = r() * 128, y = r() * 128;
    g.fillStyle = r() < 0.5 ? "rgba(70,140,70,0.35)" : "rgba(170,215,120,0.35)";
    g.fillRect(x, y, 1 + r() * 2, 3 + r() * 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Hình chữ nhật nằm trên mặt đất, uv theo mét (lặp texture mỗi 4 m). */
function groundRect(x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
  return g;
}

const LEAF = [0x58b56d, 0x4fa863, 0x63c07a, 0x479c5b];
const PINE = [0x2f7d4a, 0x35885a, 0x2a6f45];
const TRUNK = 0x7a5236;

type Tree = "round" | "pine" | "slim";

function tree(P: Parts, kind: Tree, x: number, z: number, k: number, r: () => number) {
  if (kind === "pine") {
    P.add(unit.cyl(6), TRUNK, [x, 0.6 * k, z], [0, 0, 0], [0.4 * k, 1.2 * k, 0.4 * k]);
    const c = PINE[Math.floor(r() * PINE.length)];
    for (let i = 0; i < 3; i++) {
      const w = (3.2 - i * 0.8) * k;
      P.add(unit.cone(7), c, [x, (1.6 + i * 1.25) * k, z], [0, r() * 6, 0], [w, 2.0 * k, w]);
    }
  } else if (kind === "slim") {
    P.add(unit.cyl(6), TRUNK, [x, 0.5 * k, z], [0, 0, 0], [0.3 * k, 1 * k, 0.3 * k]);
    P.add(unit.ico(0), PINE[Math.floor(r() * PINE.length)], [x, 2.9 * k, z], [r(), r(), r()], [1.6 * k, 4.4 * k, 1.6 * k]);
  } else {
    const h = (3 + r() * 2) * k;
    P.add(unit.cyl(6), TRUNK, [x, h / 2, z], [0, 0, 0], [0.5 * k, h, 0.5 * k]);
    for (let i = 0; i < 3; i++) {
      const s = (3.2 + r() * 1.4) * k;
      P.add(unit.ico(0), LEAF[Math.floor(r() * LEAF.length)],
        [x + (r() - 0.5) * 1.6 * k, h + 0.6 * k + i * 0.7 * k, z + (r() - 0.5) * 1.6 * k], [r(), r(), r()], [s, s * 0.85, s]);
    }
  }
}

/** Lều bạt mái chóp (khu ăn uống), tâm (x, z), cạnh `w`, quầy quay về phía sân khấu (hướng −x·side). */
function tent(P: Parts, x: number, z: number, w: number, roof: number, side: number) {
  const h = 2.6;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0xf2f2f2, [x + dx * (w / 2 - 0.1), h / 2, z + dz * (w / 2 - 0.1)], [0.12, h, 0.12]);
  // Mái chóp 4 cạnh + diềm bạt.
  P.add(new THREE.ConeGeometry(w * 0.75, 1.5, 4, 1), roof, [x, h + 0.75, z], [0, Math.PI / 4, 0]);
  P.box(roof, [x, h - 0.15, z - w / 2], [w, 0.3, 0.05]);
  P.box(roof, [x, h - 0.15, z + w / 2], [w, 0.3, 0.05]);
  P.box(roof, [x - w / 2, h - 0.15, z], [0.05, 0.3, w]);
  P.box(roof, [x + w / 2, h - 0.15, z], [0.05, 0.3, w]);
  // Quầy bán dưới lều, mặt trước có dải màu như mái.
  P.box(0xf7f5f0, [x, 0.5, z], [0.8, 1.0, w * 0.75]);
  P.box(roof, [x - side * 0.41, 0.35, z], [0.02, 0.25, w * 0.75]);
}

/** Bàn picnic + hai ghế băng, có dù che. */
function picnic(P: Parts, x: number, z: number, umbrella: number, rot: number) {
  const wood = 0xb98a5a, dark = 0x8a5a2b;
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (dx: number, dz: number): [number, number] => [x + dx * c + dz * s, z - dx * s + dz * c];
  P.box(wood, [x, 0.75, z], [1.8, 0.08, 0.9], [0, rot, 0]);
  for (const dx of [-0.7, 0.7]) { const [lx, lz] = at(dx, 0); P.box(dark, [lx, 0.37, lz], [0.08, 0.74, 0.8], [0, rot, 0]); }
  for (const dz of [-0.85, 0.85]) {
    const [bx, bz] = at(0, dz);
    P.box(wood, [bx, 0.45, bz], [1.8, 0.06, 0.32], [0, rot, 0]);
    for (const dx of [-0.7, 0.7]) { const [lx, lz] = at(dx, dz); P.box(dark, [lx, 0.22, lz], [0.06, 0.44, 0.28], [0, rot, 0]); }
  }
  P.add(unit.cyl(6), 0xdddddd, [x, 1.3, z], [0, 0, 0], [0.06, 2.6, 0.06]);
  P.add(new THREE.ConeGeometry(1.5, 0.6, 8, 1), umbrella, [x, 2.6, z], [0, rot, 0]);
}

const BUILDING = [0xc9d3dc, 0xb7c4d1, 0xd8d2c6, 0xa9b8c8, 0xcfc6d8, 0xbfcfc4];
const WINDOW = 0x6f88a3;

/** Toà nhà khối hộp, các dải cửa sổ trên mặt quay về phía chợ (`face`: +1 → mặt −x, −1 → mặt +x, 0 → mặt −z). */
function building(P: Parts, x: number, z: number, w: number, d: number, h: number, color: number, face: -1 | 0 | 1) {
  P.box(color, [x, h / 2, z], [w, h, d]);
  P.box(0x8e9aa6, [x, h + 0.25, z], [w * 0.4, 0.5, d * 0.4]); // tum / máy lạnh trên mái
  const floors = Math.floor((h - 2) / 3.2);
  for (let f = 0; f < floors; f++) {
    const y = 2.4 + f * 3.2;
    if (face === 0) P.box(WINDOW, [x, y, z - d / 2 - 0.02], [w * 0.82, 1.3, 0.05]);
    else P.box(WINDOW, [x - face * (w / 2 + 0.02), y, z], [0.05, 1.3, d * 0.82]);
  }
}

export interface Scenery {
  lawn: THREE.Mesh;
  /** Ẩn ở chất lượng Thấp. */
  decor: THREE.Mesh[];
}

export function buildScenery(rows: number): Scenery {
  const endZ = marketEndZ(rows);
  const zone = stageZone(rows);
  const gz0 = GATE_Z - 30, gz1 = zone.maxZ + 20;

  // ---- Thảm cỏ (cao hơn nền gạch 4 mm, thấp hơn vạch lối đi) ----
  const rects: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const span = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    rects.push(groundRect(...span(LAWN_X0, LAWN_X1), gz0, endZ, 0.004));
    rects.push(groundRect(...span(LAWN_STAGE_X0, LAWN_X1), endZ, zone.maxZ, 0.004));
  }
  rects.push(groundRect(-LAWN_X1, LAWN_X1, zone.maxZ, gz1, 0.004));
  const lawnGeo = mergeGeometries(rects)!;
  rects.forEach((g) => g.dispose());
  const lawn = new THREE.Mesh(lawnGeo, new THREE.MeshLambertMaterial({ map: grassTexture() }));

  const P = new Parts();
  const bulbs = new Parts();
  const r = rng(2024);

  // ---- Viền đá quanh thảm cỏ + hàng rào cây thấp sau lưng sạp ----
  for (const s of [-1, 1]) {
    P.box(0xd5d9de, [s * LAWN_X0, 0.06, (gz0 + endZ) / 2], [0.3, 0.12, endZ - gz0]);
    P.box(0xd5d9de, [s * LAWN_STAGE_X0, 0.06, (endZ + zone.maxZ) / 2], [0.3, 0.12, zone.maxZ - endZ]);
    P.box(0xd5d9de, [s * (LAWN_X0 + LAWN_STAGE_X0) / 2, 0.06, endZ], [LAWN_STAGE_X0 - LAWN_X0, 0.12, 0.3]);
    for (let z = 0; z <= streetLength(rows) + 0.1; z += STALL_SPACING) {
      P.box(0x3f8f52, [s * (LAWN_X0 + 0.7), 0.45, z], [0.9, 0.9, STALL_SPACING - 0.9]);
      P.add(unit.ico(0), 0x4a9e5e, [s * (LAWN_X0 + 0.7), 0.95, z + (r() - 0.5) * 2], [r(), r(), r()], [1.1, 0.6, 1.4]);
    }
  }

  // ---- Rừng cây nhiều lớp: gần là cây tròn, xa xen thông / cây cao ----
  // Chừa khoảng trống cho khu lều ăn uống hai bên sân khấu.
  const courtZ0 = endZ + 1, courtZ1 = endZ + 20, courtX1 = 33;
  const kinds: Tree[] = ["round", "round", "pine", "slim"];
  for (const s of [-1, 1]) {
    for (let z = gz0 + 6; z < gz1 - 4; z += 5 + r() * 3) {
      for (let x = 21 + r() * 3; x < 47; x += 6 + r() * 4) {
        const zz = z + (r() - 0.5) * 3;
        if (zz > courtZ0 - 2 && zz < courtZ1 + 2 && x < courtX1 + 2) continue;
        tree(P, kinds[Math.floor(r() * kinds.length)], s * x, zz, 0.9 + r() * 0.5, r);
      }
    }
  }
  // Sau sân khấu: dải cây ngang.
  for (let z = zone.maxZ + 3; z < zone.maxZ + 22; z += 6 + r() * 3) {
    for (let x = -46 + r() * 4; x < 46; x += 6 + r() * 4) tree(P, kinds[Math.floor(r() * kinds.length)], x, z + (r() - 0.5) * 3, 0.9 + r() * 0.5, r);
  }

  // ---- Khu lều ăn uống hai bên sân khấu ----
  const roofs = [0xe5484d, 0xf2b33d, 0x3f8cff, 0x2a9d8f];
  for (const s of [-1, 1]) {
    [courtZ0 + 3.5, courtZ0 + 9.5, courtZ0 + 15.5].forEach((z, i) => tent(P, s * 28, z, 4.2, roofs[(i + (s > 0 ? 2 : 0)) % roofs.length], s));
    // Bàn picnic giữa lều và sân khấu.
    [courtZ0 + 3, courtZ0 + 9, courtZ0 + 15].forEach((z, i) => picnic(P, s * 21.6, z, roofs[(i + 1) % roofs.length], (i % 2) * 0.3));
    // Dây đèn: ba cột, bóng đèn võng xuống giữa hai cột.
    const poleX = s * 24.8;
    const zs = [courtZ0, (courtZ0 + courtZ1) / 2, courtZ1];
    for (const z of zs) P.add(unit.cyl(6), 0x5a5f66, [poleX, 2.2, z], [0, 0, 0], [0.1, 4.4, 0.1]);
    for (let j = 0; j < 2; j++) {
      const a = zs[j], b = zs[j + 1], n = 9;
      for (let i = 1; i < n; i++) {
        const t = i / n;
        bulbs.add(unit.ico(0), 0xffe7a8, [poleX, 4.3 - Math.sin(t * Math.PI) * 0.9, a + (b - a) * t], [0, 0, 0], [0.2, 0.2, 0.2]);
      }
    }
  }

  // ---- Dãy nhà phố ở xa (mờ trong sương) ----
  for (const s of [-1, 1] as const) {
    for (let z = gz0; z < gz1;) {
      const d = 7 + r() * 6, w = 8 + r() * 6, h = 7 + r() * 16;
      building(P, s * (66 + w / 2 + r() * 4), z + d / 2, w, d, h, BUILDING[Math.floor(r() * BUILDING.length)], s);
      z += d + 1 + r() * 3;
    }
  }
  for (let x = -54; x < 54;) {
    const w = 8 + r() * 6, d = 8 + r() * 4, h = 8 + r() * 18;
    building(P, x + w / 2, gz1 + 8 + r() * 4 + d / 2, w, d, h, BUILDING[Math.floor(r() * BUILDING.length)], 0);
    x += w + 1 + r() * 3;
  }

  const decor: THREE.Mesh[] = [];
  const geo = P.build();
  if (geo) decor.push(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  const bulbGeo = bulbs.build();
  if (bulbGeo) decor.push(new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ vertexColors: true })));
  return { lawn, decor };
}
