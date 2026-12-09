import * as THREE from "three";
import { STAGE_DECK_HALF_W, STAGE_PLAZA_HALF_W, STAGE_STEPS_DEPTH, STAGE_STEPS_HALF_W, stageLayout, type StageLayout } from "../../shared/stage.ts";
import { Parts, unit, type V3 } from "./meshParts.ts";
import type { BeatState } from "./stageSync.ts";
import { glowBlend } from "./glowBlend.ts";

/**
 * Sân khấu lớn ở cuối chợ (bố cục: shared/stage.ts). Quay mặt về phía cổng (z âm).
 *
 * Draw call (mỗi mục một, không tăng theo số người):
 *  1. khối tĩnh màu đỉnh gộp một geometry: sàn, bậc, lan can, khung giàn (truss), mái, vách sau, loa, đèn, viền màn hình;
 *  2. màn hình LED (texture canvas do stageScreen.ts vẽ);
 *  3. màng loa: InstancedMesh, phồng lên theo nhịp;
 *  4. thân đèn moving head: InstancedMesh, xoay theo hướng chùm sáng;
 *  5. dải LED / đèn chân sàn / cột LED / viền mái: InstancedMesh, đổi màu instance;
 *  6. chùm sáng đèn (nón cộng màu, không ghi depth): InstancedMesh + shader;
 *  7. vệt sáng trên sàn chỗ chùm đèn chiếu xuống;
 *  8. tia laze (dải mảnh cộng màu, quạt / quét).
 * Ở xa (> EFFECT_FAR m) ẩn 6–8 và không cập nhật gì; xa hơn GROUP_FAR thì ẩn cả sân khấu (đã chìm trong sương mù).
 * Chất lượng Thấp: không laze, không vệt sáng, chỉ 6 chùm đèn đứng yên.
 */

export const TRUSS_Y = 12.4;
const TOWER_X = 12.4;
const TRUSS = 0.4;
/**
 * Màn hình LED 16:9 (nội dung vẽ 1024 × 576, stageScreen.ts). To hết cỡ giữa hai cột LED sát giàn và dưới dàn laser
 * (đỉnh màn hình ≈ 11.5 m < laser ở TRUSS_Y − 0.5).
 */
const SCREEN_W = 17, SCREEN_H = SCREEN_W * 9 / 16;
/** Mép dưới màn hình cao hơn sàn sân khấu chừng này (m). */
const SCREEN_LIFT = 0.6;
/** Cột LED (VU) hai bên: sát cột giàn chính, chừa chỗ cho màn hình lớn. */
const LED_COL_X = TOWER_X - 0.9;
const EFFECT_FAR = 85;
/**
 * Màu màng loa (tự phát sáng): sub cam đỏ, mid / line array xanh ngọc. Độ sáng CỐ ĐỊNH — chỉ rung (phồng ra) theo nhịp:
 * cho bừng sáng theo kick thì cả mảng loa lớn chớp sáng liên tục, gây khó chịu.
 */
const CONE_SUB = 0xff5a1f, CONE_MID = 0x22d3ee, CONE_GLOW = 0.85;
const GROUP_FAR = 125;

const C = {
  truss: 0x9aa3ad, deck: 0x2b2e35, deckTop: 0x383c45, plank: 0x30333b, skirt: 0x111216, step: 0x3b3f48, stepTop: 0x474c56,
  rail: 0xc9d0d8, black: 0x141519, pleat: 0x1b1c21, roof: 0x1a1b20, cab: 0x1c1d22, grille: 0x2a2c32, bezel: 0x0b0b0d,
  plaza: 0xd3d8df, plazaLine: 0xb8bfc8, metal: 0x5b6169,
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const DOWN = new THREE.Vector3(0, -1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

const UP = new THREE.Vector3(0, 1, 0);
/** Thanh nối hai điểm (gộp vào Parts): lăng trụ tam giác hở hai đầu (6 tam giác) — đủ cho ống truss nhìn từ xa. */
function rod(P: Parts, a: V3, b: V3, t: number, color: number) {
  _p.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _p.length();
  if (len < 1e-4) return;
  _q.setFromUnitVectors(UP, _p.normalize());
  _e.setFromQuaternion(_q);
  P.add(new THREE.CylinderGeometry(t * 0.6, t * 0.6, 1, 3, 1, true), color,
    [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [_e.x, _e.y, _e.z], [1, len, 1]);
}

/** Giàn truss hộp vuông theo một trục (x | y | z) từ a tới b: 4 thanh chính + thanh chéo zigzag trên các mặt. */
function truss(P: Parts, a: V3, b: V3, faces = 4) {
  const axis = a[0] !== b[0] ? 0 : a[1] !== b[1] ? 1 : 2;
  const [u, v] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
  const h = TRUSS / 2;
  const corners: [number, number][] = [[-h, -h], [h, -h], [h, h], [-h, h]];
  const at = (t: number, cu: number, cv: number): V3 => {
    const p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    p[u] += cu; p[v] += cv;
    return p;
  };
  for (const [cu, cv] of corners) rod(P, at(0, cu, cv), at(1, cu, cv), 0.06, C.truss);
  const len = Math.abs(b[axis] - a[axis]);
  const n = Math.max(1, Math.round(len / (TRUSS * 1.6)));
  for (let f = 0; f < faces; f++) {
    const [c0, c1] = [corners[f], corners[(f + 1) % 4]];
    for (let i = 0; i < n; i++) {
      const [p0, p1] = i % 2 ? [c0, c1] : [c1, c0];
      rod(P, at(i / n, p0[0], p0[1]), at((i + 1) / n, p1[0], p1[1]), 0.035, C.truss);
    }
  }
}

/** Nón mở (đỉnh ở gốc, mở dọc trục −y tới y = −1, bán kính đáy 1): chùm sáng. */
function beamGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.07, 1, 1, 14, 1, true);
  g.translate(0, -0.5, 0);
  return g;
}

/** Hai dải mảnh bắt chéo dọc trục +z (dài 1): tia laze. uv.x ngang, uv.y dọc. */
function laserGeometry(): THREE.BufferGeometry {
  const w0 = 0.02, w1 = 0.06;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const [ax, ay] of [[1, 0], [0, 1]]) {
    const b = pos.length / 3;
    pos.push(-w0 * ax, -w0 * ay, 0, w0 * ax, w0 * ay, 0, -w1 * ax, -w1 * ay, 1, w1 * ax, w1 * ay, 1);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const additive = (vertexShader: string, fragmentShader: string) => glowBlend(new THREE.ShaderMaterial({
  uniforms: { uFade: { value: 1 } },
  vertexShader, fragmentShader,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
}));

const BEAM_VS = /* glsl */`
varying float vLen; varying vec3 vN; varying vec3 vV; varying vec3 vCol;
void main() {
  vLen = -position.y;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = -mv.xyz;
  vCol = instanceColor;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FS = /* glsl */`
uniform float uFade; varying float vLen; varying vec3 vN; varying vec3 vV; varying vec3 vCol;
void main() {
  float f = abs(dot(normalize(vN), normalize(vV)));
  float a = f * f * pow(1.0 - clamp(vLen, 0.0, 1.0), 1.3) * uFade;
  // Mờ dần phần chùm sát mắt: khi chùm quét qua người xem, thành nón ở gần phủ kín màn hình và cộng sáng (+ bloom)
  // làm cả màn hình chớp trắng. Cách < 2 m thì tắt hẳn, từ 9 m trở ra sáng đủ.
  a *= smoothstep(2.0, 9.0, length(vV));
  gl_FragColor = vec4(vCol * a, 1.0);
}`;
const POOL_VS = /* glsl */`
varying vec2 vUv; varying vec3 vCol; varying float vDist;
void main() {
  vUv = uv; vCol = instanceColor;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const POOL_FS = /* glsl */`
uniform float uFade; varying vec2 vUv; varying vec3 vCol;
void main() { float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.6) * uFade; gl_FragColor = vec4(vCol * a, 1.0); }`;
const LASER_FS = /* glsl */`
uniform float uFade; varying vec2 vUv; varying vec3 vCol; varying float vDist;
void main() {
  // pow() với cơ số âm cho NaN trên nhiều card (NVIDIA / AMD). vUv nội suy ở mép / đầu tia (MSAA lấy mẫu ngoài tam giác,
  // sai số làm tròn) có thể lệch khỏi [0, 1] một chút → kẹp cơ số ≥ 0. Một điểm NaN qua glow (bloom) bị làm mờ lan ra
  // cả màn hình → cả màn hình chớp đen / trắng lúc có lúc không.
  float x = max(0.0, 1.0 - abs(vUv.x * 2.0 - 1.0));
  float a = (pow(x, 6.0) * 1.6 + pow(x, 2.0) * 0.35) * pow(max(0.0, 1.0 - vUv.y), 0.6) * uFade;
  a *= smoothstep(1.0, 5.0, vDist); // tia laze lướt sát mắt cũng không loá cả màn hình
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

/** Bảng màu theo đoạn nhạc (BeatState.palette): 3 màu đèn, màu laze. */
const PALETTES: { beams: number[]; laser: number[] }[] = [
  { beams: [0xff3fd2, 0x3fe9ff, 0xffffff], laser: [0x30ff70, 0x30ff70] },
  { beams: [0xff3030, 0xffb03a, 0xfff2d0], laser: [0xff2a40, 0xffd040] },
  { beams: [0x3a5bff, 0xa04bff, 0x45e6ff], laser: [0x40d0ff, 0x7a4bff] },
  { beams: [0x3dff7a, 0xc6ff3a, 0x40ffe0], laser: [0x30ff70, 0x40ffe0] },
  { beams: [0xff7a1f, 0xff4fa3, 0x9b4bff], laser: [0xff3fd2, 0x30ff70] },
  { beams: [0xffffff, 0x3f7bff, 0xff3f5a], laser: [0x40a0ff, 0xff2a40] },
];
const WARM = 0xffd29a;

interface Head { p: THREE.Vector3; /** 0 = giàn trước, 1 = giàn giữa, 2 = đèn sàn chiếu lên trời */ row: 0 | 1 | 2; i: number; side: number }
interface LedSeg { kind: "edge" | "nose" | "foot" | "col" | "fascia"; t: number; k: number }

export interface StageStats { meshes: number; triangles: number; beams: number; lasers: number }

export interface Stage {
  readonly group: THREE.Group;
  readonly layout: StageLayout;
  readonly rows: number;
  /** Vật liệu mặt màn hình: stageScreen.ts gắn texture (null = màn hình tối). */
  setScreenTexture(tex: THREE.Texture | null): void;
  /** Khoét màn hình (trong suốt) để thấy lớp phủ HTML phía sau canvas (video YouTube / GIF). */
  setScreenHole(on: boolean): void;
  /** 4 góc mặt màn hình trong thế giới: trên trái, trên phải, dưới phải, dưới trái (nhìn từ khán giả). */
  readonly screenCorners: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /**
   * Mỗi khung hình: `camPos` để quyết định ẩn/hiện hiệu ứng theo khoảng cách; `beat` = null khi tắt nhạc (đèn đứng yên,
   * ánh sáng ấm, tắt laze); `t` = giây (đồng hồ máy) cho chuyển động nhẹ khi không có nhạc.
   */
  update(t: number, camPos: THREE.Vector3, beat: BeatState | null): void;
  setQuality(q: "high" | "low"): void;
  /** Bật / tắt đèn sân khấu (chùm đèn, vệt sáng trên sàn, laze). */
  setLights(on: boolean): void;
  /** Hiện / ẩn cờ phướn hai bên sân trước (x > 0 / x < 0): ẩn khi treo băng rôn bên đó. */
  setPlazaFlags(posX: boolean, negX: boolean): void;
  readonly stats: StageStats;
  dispose(): void;
}

export function buildStage(rows: number, quality: "high" | "low"): Stage {
  const L = stageLayout(rows);
  const F = L.frontZ, B = L.backZ, DY = L.deckY, SZ = L.screenZ;
  const group = new THREE.Group();
  group.name = "stage";
  const P = new Parts();

  // ---- Sân trước cho khán giả: nền lát sẫm hơn, viền sáng ----
  const plazaZ0 = L.z0 + 0.6, plazaZ1 = L.stepsZ - 0.2;
  P.box(C.plaza, [0, 0.006, (plazaZ0 + plazaZ1) / 2], [2 * STAGE_PLAZA_HALF_W - 1, 0.012, plazaZ1 - plazaZ0]);
  for (const s of [-1, 1]) P.box(C.plazaLine, [s * (STAGE_PLAZA_HALF_W - 0.5), 0.01, (plazaZ0 + plazaZ1) / 2], [0.25, 0.02, plazaZ1 - plazaZ0]);
  P.box(C.plazaLine, [0, 0.01, plazaZ0], [2 * STAGE_PLAZA_HALF_W - 1, 0.02, 0.25]);
  // Hai bên sân trước (ngoài vùng đi): cột cờ phướn có loa nhỏ trên đỉnh, bồn cây xen giữa.
  // Cờ (tay đòn + lá cờ) mỗi bên là một mesh riêng: bật băng rôn sân trước bên đó thì ẩn cờ (setPlazaFlags).
  const flagColors = [0xff4fa3, 0x3f8cff, 0xffb21f];
  const flagParts = new Map<number, Parts>([[-1, new Parts()], [1, new Parts()]]);
  for (const s of [-1, 1]) {
    const x = s * (STAGE_PLAZA_HALF_W + 1.3);
    const FP = flagParts.get(s)!;
    [2.5, 7.5, 12.5].forEach((dz, i) => {
      const z = L.z0 + dz;
      P.box(C.metal, [x, 0.1, z], [0.6, 0.2, 0.6]);
      rod(P, [x, 0, z], [x, 7.2, z], 0.12, 0xd8dde3);
      rod(FP, [x, 6.4, z], [x - s * 1.1, 6.4, z], 0.06, 0xd8dde3);
      FP.box(flagColors[(i + (s > 0 ? 1 : 0)) % 3], [x - s * 0.6, 5.0, z], [0.03, 2.8, 1.0], [0, 0, 0]);
      FP.box(0xffffff, [x - s * 0.61, 5.6, z], [0.035, 0.18, 1.0]);
      P.box(C.cab, [x, 7.45, z], [0.5, 0.5, 0.5], [0, s * 0.6, 0]);
      if (i < 2) {
        const zp = z + 2.5;
        P.box(0x8a8f96, [x, 0.3, zp], [1.0, 0.6, 2.2]);
        P.add(unit.ico(1), 0x4caf6a, [x, 0.95, zp - 0.5], [0.3, s, 0], [0.9, 0.8, 0.9]);
        P.add(unit.ico(1), 0x3f9d5c, [x, 0.9, zp + 0.5], [0.2, 0, 0.4], [0.8, 0.75, 0.8]);
      }
    });
  }

  // ---- Sàn sân khấu ----
  const DW = STAGE_DECK_HALF_W * 2;
  P.box(C.deck, [0, DY / 2, (F + B) / 2], [DW, DY, B - F]);
  P.box(C.deckTop, [0, DY + 0.01, (F + B) / 2], [DW - 0.1, 0.02, B - F - 0.1]);
  for (let z = F + 1.2; z < B - 0.5; z += 1.2) P.box(C.plank, [0, DY + 0.023, z], [DW - 0.2, 0.006, 0.05]);
  P.box(C.skirt, [0, DY / 2 - 0.03, F - 0.03], [DW, DY - 0.1, 0.05]);
  // Bậc lên (5 bậc) + mũi bậc sáng (dải LED, xem bên dưới).
  const stepD = STAGE_STEPS_DEPTH / 5;
  for (let i = 0; i < 5; i++) {
    const h = (DY * (i + 1)) / 5, z0 = L.stepsZ + i * stepD;
    P.box(C.step, [0, h / 2, (z0 + F) / 2], [STAGE_STEPS_HALF_W * 2, h, F - z0]);
    P.box(C.stepTop, [0, h + 0.006, z0 + stepD / 2], [STAGE_STEPS_HALF_W * 2 - 0.04, 0.012, stepD - 0.02]);
  }
  // Lan can hai bên bậc (khe không đi được giữa bậc và mặt đất).
  for (const s of [-1, 1]) {
    const x = s * (STAGE_STEPS_HALF_W + 0.2);
    P.box(C.metal, [x, DY / 2, L.stepsZ + STAGE_STEPS_DEPTH / 2], [0.12, DY, STAGE_STEPS_DEPTH]);
    for (const [z, y] of [[L.stepsZ + 0.1, 0], [L.stepsZ + STAGE_STEPS_DEPTH / 2, DY / 2], [F - 0.05, DY]] as const) {
      rod(P, [x, y, z], [x, y + 1.0, z], 0.06, C.rail);
    }
    rod(P, [x, 1.0, L.stepsZ + 0.1], [x, DY + 1.0, F - 0.05], 0.07, C.rail);
  }
  // Đèn chân sàn ở dải 0.4 m trước sân khấu (không đi được): thân đen, mặt đèn sáng (LED).
  const footX: number[] = [];
  for (let x = STAGE_STEPS_HALF_W + 1.1; x < STAGE_DECK_HALF_W - 0.4; x += 1.45) footX.push(x, -x);
  for (const x of footX) P.box(C.cab, [x, 0.13, F - 0.2], [0.5, 0.26, 0.3], [-0.5, 0, 0]);

  // ---- Giàn: 4 cột, khung trên, giàn treo đèn phía trước và giữa ----
  const zf = F + 0.6, zb = B - 0.3, zm = F + 5.2;
  for (const x of [-TOWER_X, TOWER_X]) for (const z of [zf, zb]) {
    truss(P, [x, 0, z], [x, TRUSS_Y, z]);
    P.box(C.metal, [x, 0.06, z], [0.9, 0.12, 0.9]);
  }
  truss(P, [-TOWER_X, TRUSS_Y, zf], [TOWER_X, TRUSS_Y, zf], 3);
  truss(P, [-TOWER_X, TRUSS_Y, zb], [TOWER_X, TRUSS_Y, zb], 3);
  for (const x of [-TOWER_X, TOWER_X]) truss(P, [x, TRUSS_Y, zf], [x, TRUSS_Y, zb], 3);
  truss(P, [-TOWER_X, TRUSS_Y - 0.6, zm], [TOWER_X, TRUSS_Y - 0.6, zm], 3);
  for (const x of [-TOWER_X, TOWER_X]) rod(P, [x, TRUSS_Y - 0.4, zm], [x, TRUSS_Y, zm], 0.08, C.truss);
  // Mái, vách sau (rèm đen có nếp), hai cánh gà.
  P.box(C.roof, [0, TRUSS_Y + 0.5, (F + B) / 2], [2 * TOWER_X + 1.2, 0.16, B - F + 1.0]);
  P.box(C.black, [0, (TRUSS_Y + 0.5) / 2, B + 0.25], [2 * TOWER_X + 0.6, TRUSS_Y + 0.5, 0.1]);
  for (let x = -TOWER_X + 0.4; x < TOWER_X; x += 0.8) P.box(C.pleat, [x, (TRUSS_Y + 0.5) / 2, B + 0.18], [0.3, TRUSS_Y + 0.45, 0.05]);
  for (const s of [-1, 1]) P.box(C.black, [s * (TOWER_X + 0.05), (DY + TRUSS_Y) / 2 + 0.2, (zf + 1.4 + zb) / 2], [0.06, TRUSS_Y - DY, zb - zf - 1.6]);

  // ---- Màn hình LED: viền đen, hai cột truss đỡ ----
  const scrY = DY + SCREEN_LIFT + SCREEN_H / 2;
  P.box(C.bezel, [0, scrY, SZ + 0.12], [SCREEN_W + 0.5, SCREEN_H + 0.5, 0.25]);
  for (const s of [-1, 1]) truss(P, [s * (SCREEN_W / 2 + 0.6), DY, SZ + 0.45], [s * (SCREEN_W / 2 + 0.6), TRUSS_Y, SZ + 0.45], 2);

  // ---- Loa đài: chồng loa hai bên sân khấu + dàn line array treo ----
  const cones: { p: V3; r: number; sub: boolean }[] = [];
  for (const s of [-1, 1]) {
    // Chồng loa to hai bên (mép trong 12.7 m: không chạm cột giàn 12.4 ± 0.2; nằm sau mép trước sàn, ngoài lối đi).
    const x = s * 13.6, zFace = F + 0.2;
    // 3 loa sub (mỗi thùng 1 màng lớn), 3 thùng loa mid/high (2 màng + họng còi).
    for (let i = 0; i < 3; i++) {
      const y = 0.58 + i * 1.17;
      P.box(C.cab, [x, y, zFace + 0.7], [1.8, 1.15, 1.4]);
      P.box(C.grille, [x, y, zFace - 0.01], [1.68, 1.03, 0.02]);
      cones.push({ p: [x, y, zFace - 0.03], r: 0.48, sub: true });
    }
    for (let i = 0; i < 3; i++) {
      const y = 4.05 + i * 0.97;
      P.box(C.cab, [x, y, zFace + 0.6], [1.6, 0.95, 1.2], [i === 2 ? 0.08 : 0, 0, 0]);
      P.box(C.grille, [x, y, zFace - 0.01], [1.48, 0.83, 0.02], [i === 2 ? 0.08 : 0, 0, 0]);
      cones.push({ p: [x - 0.38, y - 0.04, zFace - 0.03], r: 0.24, sub: false }, { p: [x + 0.38, y - 0.04, zFace - 0.03], r: 0.24, sub: false });
      P.box(0x0d0d10, [x, y + 0.3, zFace - 0.03], [0.46, 0.14, 0.04]);
    }
    // Line array treo dưới thanh chìa ra từ đỉnh cột trước, cong chữ J.
    rod(P, [s * TOWER_X, TRUSS_Y - 0.2, zf], [x, TRUSS_Y - 0.2, zf], 0.12, C.truss);
    let y = TRUSS_Y - 0.95, tilt = 0.02;
    for (let i = 0; i < 6; i++) {
      P.box(C.cab, [x, y, zf], [1.6, 0.55, 0.9], [tilt, 0, 0]);
      cones.push({ p: [x - 0.38, y, zf - 0.46 - Math.sin(tilt) * 0.25], r: 0.2, sub: false }, { p: [x + 0.38, y, zf - 0.46 - Math.sin(tilt) * 0.25], r: 0.2, sub: false });
      y -= 0.57; tilt += 0.05 + i * 0.025;
    }
    rod(P, [x, TRUSS_Y - 0.2, zf], [x, TRUSS_Y - 0.65, zf], 0.05, C.metal);
  }

  // ---- Đèn: vị trí thân đèn moving head (giàn trước, giàn giữa) và đèn sàn chiếu trời ----
  const heads: Head[] = [];
  [-10, -6, -2, 2, 6, 10].forEach((x, i) => heads.push({ p: new THREE.Vector3(x, TRUSS_Y - 0.45, zf), row: 0, i, side: Math.sign(x) }));
  [-9, -5.4, -1.8, 1.8, 5.4, 9].forEach((x, i) => heads.push({ p: new THREE.Vector3(x, TRUSS_Y - 1.05, zm), row: 1, i, side: Math.sign(x) }));
  [[-10.2, F + 0.7], [10.2, F + 0.7], [-9.6, B - 1.6], [9.6, B - 1.6]].forEach(([x, z], i) =>
    heads.push({ p: new THREE.Vector3(x, DY + 0.35, z), row: 2, i, side: Math.sign(x) }));
  for (const h of heads) {
    if (h.row < 2) P.box(C.metal, [h.p.x, h.p.y + 0.3, h.p.z], [0.5, 0.12, 0.3]); // kẹp treo
    else P.box(C.cab, [h.p.x, DY + 0.08, h.p.z], [0.55, 0.16, 0.55]);
  }
  // Máy laze treo dưới giàn sau, trên màn hình.
  const laserSrc = [-5.5, 0, 5.5].map((x) => new THREE.Vector3(x, TRUSS_Y - 0.5, zb - 0.35));
  for (const p of laserSrc) P.box(C.cab, [p.x, p.y + 0.12, p.z + 0.1], [0.45, 0.3, 0.5]);

  const solidGeo = P.build()!;
  const solid = new THREE.Mesh(solidGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  group.add(solid);
  const flags = new Map<number, THREE.Mesh>();
  for (const [s, FP] of flagParts) {
    const m = new THREE.Mesh(FP.build()!, solid.material);
    group.add(m);
    flags.set(s, m);
  }

  // ---- Màn hình ----
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x06080c, toneMapped: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), screenMat);
  screen.position.set(0, scrY, SZ - 0.02);
  screen.rotation.y = Math.PI;
  group.add(screen);
  /**
   * "Lỗ" trên màn hình cho lớp phủ HTML (stageOverlay.ts: video YouTube, ảnh GIF đặt SAU canvas): ghi màu trong suốt
   * (alpha 0, NoBlending) nhưng vẫn ghi độ sâu → nhìn xuyên canvas thấy lớp phủ, còn người / giàn đèn đứng trước màn hình
   * vẫn vẽ đè lên như thật.
   */
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending, toneMapped: false, fog: false });
  // Góc màn hình (toạ độ thế giới) nhìn từ khán giả: màn hình quay về −z nên bên trái người xem là +x.
  const halfW = SCREEN_W / 2, halfH = SCREEN_H / 2, sz = SZ - 0.02;
  const corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(halfW, scrY + halfH, sz), new THREE.Vector3(-halfW, scrY + halfH, sz),
    new THREE.Vector3(-halfW, scrY - halfH, sz), new THREE.Vector3(halfW, scrY - halfH, sz),
  ];

  // ---- Màng loa ----
  const coneGeo = unit.cyl(14).rotateX(Math.PI / 2);
  coneGeo.scale(2, 2, 0.08);
  const dome = new THREE.ConeGeometry(0.75, 0.5, 12).rotateX(Math.PI / 2).translate(0, 0, -0.2);
  // Màng loa tự phát sáng (không phụ thuộc đèn): sub cam đỏ, mid / line array xanh ngọc, sáng đều; mũ chụp giữa tối hơn.
  const coneParts = new Parts().add(coneGeo, 0xffffff).add(dome, 0x5a5a5a).build()!;
  const coneMesh = new THREE.InstancedMesh(coneParts, new THREE.MeshBasicMaterial({ vertexColors: true }), cones.length);
  const coneBase = cones.map((c) => new THREE.Matrix4().compose(_p.set(...c.p), _q.identity(), _s.set(c.r, c.r, c.r)));
  coneBase.forEach((m, i) => coneMesh.setMatrixAt(i, m));
  cones.forEach((c, i) => coneMesh.setColorAt(i, _c.setHex(c.sub ? CONE_SUB : CONE_MID).multiplyScalar(CONE_GLOW)));
  coneMesh.computeBoundingSphere();
  group.add(coneMesh);

  // ---- Thân đèn moving head ----
  const can = new Parts()
    .add(new THREE.CylinderGeometry(0.2, 0.25, 0.55, 10), 0x22242a, [0, -0.2, 0])
    .add(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 10), 0xd8dde3, [0, -0.47, 0])
    .box(0x2c2f35, [0, 0.12, 0], [0.42, 0.14, 0.24])
    .build()!;
  const headMesh = new THREE.InstancedMesh(can, new THREE.MeshLambertMaterial({ vertexColors: true }), heads.length);
  group.add(headMesh);

  // ---- Dải LED (mép sàn, mũi bậc, đèn chân sàn, cột LED cạnh màn hình, viền mái) ----
  const leds: LedSeg[] = [];
  const ledXf: { p: V3; s: V3; r?: V3 }[] = [];
  const nEdge = 44;
  for (let i = 0; i < nEdge; i++) {
    const x = -STAGE_DECK_HALF_W + (i + 0.5) * (DW / nEdge);
    if (Math.abs(x) < STAGE_STEPS_HALF_W) continue; // chỗ bậc
    leds.push({ kind: "edge", t: (x + STAGE_DECK_HALF_W) / DW, k: i });
    ledXf.push({ p: [x, DY - 0.07, F - 0.07], s: [DW / nEdge - 0.06, 0.07, 0.04] });
  }
  for (let i = 0; i < 5; i++) {
    leds.push({ kind: "nose", t: i / 4, k: i });
    ledXf.push({ p: [0, (DY * (i + 1)) / 5 - 0.03, L.stepsZ + i * stepD - 0.012], s: [STAGE_STEPS_HALF_W * 2 - 0.1, 0.035, 0.03] });
  }
  footX.forEach((x, i) => {
    leds.push({ kind: "foot", t: (x + STAGE_DECK_HALF_W) / DW, k: i });
    ledXf.push({ p: [x, 0.2, F - 0.355], s: [0.36, 0.14, 0.02], r: [-0.5, 0, 0] });
  });
  const nCol = 16;
  for (const s of [-1, 1]) for (let i = 0; i < nCol; i++) {
    leds.push({ kind: "col", t: i / (nCol - 1), k: s });
    ledXf.push({ p: [s * LED_COL_X, DY + 0.5 + i * 0.62, SZ - 0.05], s: [0.9, 0.5, 0.08] });
  }
  const nFascia = 52;
  for (let i = 0; i < nFascia; i++) {
    const x = -TOWER_X - 0.6 + (i + 0.5) * ((2 * TOWER_X + 1.2) / nFascia);
    leds.push({ kind: "fascia", t: i / (nFascia - 1), k: i });
    ledXf.push({ p: [x, TRUSS_Y + 0.5, F - 0.02 - 0.5 + 0.0], s: [(2 * TOWER_X + 1.2) / nFascia - 0.05, 0.12, 0.04] });
  }
  const ledMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), leds.length);
  ledXf.forEach((x, i) => {
    _e.set(...(x.r ?? [0, 0, 0]));
    ledMesh.setMatrixAt(i, _m.compose(_p.set(...x.p), _q.setFromEuler(_e), _s.set(...x.s)));
    ledMesh.setColorAt(i, _c.setHex(WARM));
  });
  ledMesh.computeBoundingSphere();
  group.add(ledMesh);

  // ---- Chùm sáng, vệt sáng, laze ----
  const beamMat = additive(BEAM_VS, BEAM_FS);
  const beams = new THREE.InstancedMesh(beamGeometry(), beamMat, heads.length);
  const poolMat = additive(POOL_VS, POOL_FS);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, heads.length);
  const LASER_FANS = 3, LASER_N = 10;
  const laserMat = additive(POOL_VS, LASER_FS);
  const lasers = new THREE.InstancedMesh(laserGeometry(), laserMat, LASER_FANS * LASER_N);
  const center = new THREE.Vector3(0, 6, (L.z0 + B) / 2);
  for (const m of [beams, pools, lasers]) {
    for (let i = 0; i < m.count; i++) { m.setMatrixAt(i, _m.identity()); m.setColorAt(i, _c.setRGB(0, 0, 0)); }
    m.boundingSphere = new THREE.Sphere(center.clone(), 48); // instance di chuyển: hình cầu cố định đủ lớn
    m.renderOrder = 5;
    group.add(m);
  }

  // ---- Cập nhật ----
  let q = quality;
  let frame = 0;
  const dir = new THREE.Vector3();
  const tilts = new Float32Array(heads.length), pans = new Float32Array(heads.length);

  /** Hướng chùm đèn: nghiêng `tilt` khỏi phương thẳng đứng về phía khán giả (−z), xoay `pan` quanh trục đứng. */
  const aim = (out: THREE.Vector3, tilt: number, pan: number, up: boolean) => {
    const st = Math.sin(tilt);
    out.set(st * Math.sin(pan), up ? Math.cos(tilt) : -Math.cos(tilt), -st * Math.cos(pan));
    return out.normalize();
  };

  const placeHead = (i: number, d: THREE.Vector3, color: THREE.Color, inten: number, spread: number) => {
    const h = heads[i];
    _q.setFromUnitVectors(DOWN, d);
    headMesh.setMatrixAt(i, _m.compose(h.p, _q, _s.set(1, 1, 1)));
    // Độ dài chùm: tới mặt đất / sàn (đèn treo) hoặc 30 m lên trời (đèn sàn).
    let len = 30;
    let hitY = 0;
    let ground = 0; // độ dài tới đúng mặt đất / sàn (vũng sáng chỉ vẽ khi chùm chạm tới đó)
    if (d.y < -0.05) {
      len = (h.p.y - 0) / -d.y;
      const hx = h.p.x + d.x * len, hz = h.p.z + d.z * len;
      if (Math.abs(hx) < STAGE_DECK_HALF_W && hz > F && hz < B) { hitY = DY; len = (h.p.y - DY) / -d.y; }
      ground = len;
      len = Math.min(len, 34);
      // Như laze: chùm hướng ra khán giả chỉ tới mép đầu sân trước và hai mép sân, không vươn vào dãy sạp.
      if (d.z < -1e-3) len = Math.min(len, (h.p.z - plazaZ0) / -d.z);
      if (Math.abs(d.x) > 1e-3) len = Math.min(len, Math.max(0.5, (STAGE_PLAZA_HALF_W - 0.5 - Math.sign(d.x) * h.p.x) / Math.abs(d.x)));
    }
    const r = len * spread;
    const lens = 0.47;
    _p.copy(h.p).addScaledVector(d, lens);
    beams.setMatrixAt(i, _m.compose(_p, _q, _s.set(r, len, r)));
    beams.setColorAt(i, _c.copy(color).multiplyScalar(inten));
    if (d.y < -0.05 && len >= ground - 1e-3 && len < 34) {
      _p.copy(h.p).addScaledVector(d, len + lens);
      _p.y = hitY + 0.03;
      const pr = r * 2.3;
      pools.setMatrixAt(i, _m.compose(_p, _q.identity(), _s.set(pr, 1, pr / Math.max(0.35, -d.y))));
      pools.setColorAt(i, _c.multiplyScalar(0.8));
    } else {
      pools.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
  };

  const updateLights = (t: number, b: BeatState | null) => {
    const pal = b ? PALETTES[b.palette] : null;
    for (let i = 0; i < heads.length; i++) {
      const h = heads[i];
      let tilt: number, pan: number, inten: number, spread: number;
      if (!b) {
        // Tắt nhạc: ánh sáng ấm đứng yên chiếu xuống sàn / hàng đầu khán giả; đèn sàn tắt.
        if (h.row === 2) { beams.setColorAt(i, _c.setRGB(0, 0, 0)); pools.setMatrixAt(i, _m.makeScale(0, 0, 0)); headMesh.setMatrixAt(i, _m.compose(h.p, _q.setFromUnitVectors(DOWN, aim(dir, 0.05, 0, true)), _s.set(1, 1, 1))); continue; }
        tilt = h.row === 0 ? 0.42 : 0.12;
        pan = -h.side * 0.12 + Math.sin(t * 0.25 + i) * 0.02;
        inten = h.row === 0 ? 0.32 : 0.26;
        spread = 0.16;
        _c2.setHex(WARM);
        placeHead(i, aim(dir, tilt, pan, false), _c2, inten, spread);
        continue;
      }
      const s = b.t, k = b.kick, e = b.energy;
      const col = pal!.beams[(i + (b.beat >> 2)) % 3];
      _c2.setHex(col);
      spread = 0.075 + 0.03 * (1 - e);
      if (h.row === 2) {
        // Đèn sàn: chùm thẳng lên trời, lắc theo nhịp.
        tilt = 0.25 + 0.2 * Math.sin(s * 0.9 + h.i * 1.7);
        pan = Math.PI + h.side * (0.6 + 0.35 * Math.sin(s * 0.6 + h.i));
        inten = (0.6 + 0.2 * k) * e; // sáng đều, nhịp chỉ làm sáng nhẹ (không chớp)
        placeHead(i, aim(dir, tilt, pan, true), _c2, inten, 0.045);
        continue;
      }
      const ph = h.i * 0.55 + h.row * 1.3;
      switch (b.pattern) {
        case 0: // quét ngang đồng loạt
          tilt = 0.55 + 0.18 * Math.sin(s * 1.1 + h.row);
          pan = 0.75 * Math.sin(s * 0.8 + ph * 0.3);
          break;
        case 1: // quạt xòe theo nhịp
          tilt = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(s * Math.PI * 2 * (124 / 60 / 4)));
          pan = (h.i - 2.5) * 0.28 * (1 + 0.6 * Math.sin(s * 1.6));
          break;
        case 2: // bắt chéo chẵn/lẻ
          tilt = 0.6 + 0.15 * Math.sin(s * 2 + ph);
          pan = (h.i % 2 ? 1 : -1) * (0.3 + 0.45 * Math.sin(s * 1.4));
          break;
        default: // vẽ vòng tròn lệch pha
          tilt = 0.45 + 0.22 * Math.sin(s * 1.8 + ph);
          pan = 0.6 * Math.cos(s * 1.8 + ph);
      }
      // Giàn giữa chiếu ngược vào sàn / màn hình (khán giả thấy chùm sáng trên nền tối), giàn trước quét ra khán giả.
      if (h.row === 1) { tilt *= 0.6; pan += Math.PI; }
      tilts[i] = tilt; pans[i] = pan;
      // Không chớp (strobe) — chớp sáng gây khó chịu: sáng đều, nhịp trống chỉ làm sáng thêm nhẹ.
      inten = (0.7 + 0.15 * k) * (0.85 + 0.15 * e);
      placeHead(i, aim(dir, tilt, pan, false), _c2, inten, spread);
    }
    headMesh.instanceMatrix.needsUpdate = true;
    beams.instanceMatrix.needsUpdate = true;
    beams.instanceColor!.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    pools.instanceColor!.needsUpdate = true;
  };

  const updateLasers = (b: BeatState | null) => {
    if (!b || q === "low") { lasers.visible = false; return; }
    lasers.visible = true;
    const pal = PALETTES[b.palette];
    const s = b.t;
    for (let f = 0; f < LASER_FANS; f++) {
      const src = laserSrc[f];
      const col = pal.laser[f % 2];
      const spread = 0.5 + 0.45 * Math.sin(s * 0.7 + f * 2.1);
      const yaw0 = Math.PI + (f - 1) * 0.25 * Math.sin(s * 0.5);
      for (let k = 0; k < LASER_N; k++) {
        const i = f * LASER_N + k;
        const u = k / (LASER_N - 1) - 0.5;
        let pitch: number;
        switch (b.pattern) {
          case 0: pitch = -0.2 - 0.12 * Math.sin(s * 1.3 + f); break; // tấm quạt quét lên xuống
          case 1: pitch = -0.22 + 0.1 * Math.sin(s * 3 + k * 0.6); break; // sóng
          case 2: pitch = -0.12 - 0.22 * (0.5 + 0.5 * Math.sin(s * 2.2 + (k % 2) * Math.PI)); break; // hai lớp xen kẽ
          default: pitch = -0.25 + 0.15 * Math.cos(s * 1.6 + u * 3); // nón xoay
        }
        const yaw = yaw0 + u * spread * 1.6;
        // Tia trên mặt đất dừng ở mặt đất. Tia luôn sáng (không tắt/bật theo nhịp → không chớp).
        _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
        // Tia chỉ chiếu trong sân khấu + sân trước: dừng ở mặt đất, ở mép đầu sân trước (hết dãy sạp) và ở hai mép sân.
        // Tia dài vươn vào chợ quét ngang tầm nhìn người đang đi trong dãy sạp, trông như chớp sáng.
        const toGround = (src.y - 0.3) / Math.max(0.02, -_d.y);
        const toPlazaStart = (src.z - plazaZ0) / Math.max(1e-3, -_d.z);
        const toSide = (STAGE_PLAZA_HALF_W - 0.5 - Math.abs(src.x)) / Math.max(1e-3, Math.abs(_d.x));
        const len = Math.max(0.5, Math.min(toGround, toPlazaStart, toSide));
        _q.setFromUnitVectors(FWD, _d);
        lasers.setMatrixAt(i, _m.compose(src, _q, _s.set(1, 1, len)));
        lasers.setColorAt(i, _c.setHex(col).multiplyScalar(0.8 + 0.1 * b.kick));
      }
    }
    lasers.instanceMatrix.needsUpdate = true;
    lasers.instanceColor!.needsUpdate = true;
  };

  const updateLeds = (t: number, b: BeatState | null) => {
    const pal = b ? PALETTES[b.palette] : null;
    for (let i = 0; i < leds.length; i++) {
      const l = leds[i];
      if (!b) {
        // Tắt nhạc: ánh sáng ấm tĩnh, cột LED xanh nhạt "thở" chậm.
        const v = l.kind === "col" ? 0.18 + 0.08 * Math.sin(t * 0.8 + l.t * 3) : l.kind === "fascia" ? 0.5 : 0.6;
        ledMesh.setColorAt(i, l.kind === "col" ? _c.setRGB(0.35 * v, 0.6 * v, v * 1.6) : _c.setHex(WARM).multiplyScalar(v));
        continue;
      }
      const s = b.t, k = b.kick;
      switch (l.kind) {
        case "edge": case "fascia": {
          const dirn = l.kind === "edge" ? 1 : -1;
          const w = 0.5 + 0.5 * Math.sin((l.t * 9 - s * 3.2 * dirn) * Math.PI);
          _c.setHex(pal!.beams[(l.k >> 2) % 3]).multiplyScalar(0.3 + 0.6 * w * (0.85 + 0.15 * k));
          break;
        }
        case "nose": _c.setHex(pal!.beams[2]).multiplyScalar(0.6 + 0.25 * k); break;
        case "foot": _c.setHex(pal!.beams[l.k % 2]).multiplyScalar(0.55 + 0.25 * (l.k % 2 === b.beat % 2 ? k : b.hat * 0.6)); break;
        case "col": {
          // Cột VU: số ô sáng theo kick, đỉnh đỏ.
          const level = 0.15 + 0.85 * k * b.energy;
          const lit = l.t <= level;
          _c.setHSL(0.33 - 0.33 * l.t, 1, lit ? 0.5 : 0.04);
          break;
        }
      }
      ledMesh.setColorAt(i, _c);
    }
    ledMesh.instanceColor!.needsUpdate = true;
  };

  const updateCones = (b: BeatState | null) => {
    for (let i = 0; i < cones.length; i++) {
      const pump = b ? (cones[i].sub ? b.kick * Math.max(0.6, b.energy) : (b.kick * 0.5 + b.hat * 0.5) * 0.8) : 0;
      _m.copy(coneBase[i]);
      // Rung rõ: màng phồng ra phía trước và nở nhẹ theo nhịp.
      if (pump > 0.001) _m.multiply(_m2.makeScale(1 + 0.12 * pump, 1 + 0.12 * pump, 1 + 4.5 * pump));
      coneMesh.setMatrixAt(i, _m);
    }
    coneMesh.instanceMatrix.needsUpdate = true;
  };
  const _m2 = new THREE.Matrix4();

  let wasMusic: boolean | null = null;
  let effectsOn = true;
  /** Admin bật / tắt đèn sân khấu (cài đặt stageLights): tắt thì ẩn chùm đèn, vệt sáng trên sàn và laze (LED, màn hình vẫn chạy). */
  let lightsOn = true;
  const setQuality = (next: "high" | "low") => {
    q = next;
    beams.count = q === "high" ? heads.length : 6;
    pools.visible = q === "high" && effectsOn;
  };
  setQuality(quality);
  updateLights(0, null);
  updateLeds(0, null);
  updateCones(null);
  updateLasers(null);

  let triangles = 0;
  for (const o of group.children) {
    const g = (o as THREE.Mesh).geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    triangles += n * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1);
  }
  const stats: StageStats = { meshes: group.children.length, triangles: Math.round(triangles), beams: heads.length, lasers: LASER_FANS * LASER_N };

  return {
    group, layout: L, rows, stats,
    setScreenTexture(tex) {
      screenMat.map = tex;
      screenMat.color.setHex(tex ? 0xffffff : 0x06080c);
      screenMat.needsUpdate = true;
    },
    setScreenHole(on) { screen.material = on ? holeMat : screenMat; },
    screenCorners: corners,
    update(t, camPos, beat) {
      const d = camPos.distanceTo(center);
      group.visible = d < GROUP_FAR;
      const near = d < EFFECT_FAR;
      const show = near && lightsOn;
      if (show !== effectsOn) {
        effectsOn = show;
        beams.visible = show;
        pools.visible = show && q === "high";
        if (!show) lasers.visible = false;
      }
      if (!group.visible || !near) return;
      const fade = Math.min(1, (EFFECT_FAR - d) / 20);
      beamMat.uniforms.uFade.value = fade;
      poolMat.uniforms.uFade.value = fade;
      laserMat.uniforms.uFade.value = fade;
      frame++;
      const music = beat !== null;
      // Không nhạc: đèn gần như đứng yên → cập nhật 4 lần/giây là đủ. Chất lượng Thấp: đèn không quét, LED chậm hơn.
      const idleTick = !music && wasMusic === false && frame % 15 !== 0;
      if (music !== wasMusic || !idleTick) {
        if (lightsOn) {
          if (q === "high" || !music || frame % 6 === 0) updateLights(t, q === "high" ? beat : null);
          updateLasers(beat);
        }
        if (q === "high" || frame % 3 === 0) updateLeds(t, beat);
        if (music || wasMusic) updateCones(beat);
      }
      wasMusic = music;
      if (screenMat.map) {
        // Màn hình hơi "đập" theo nhịp khi có nhạc.
        const v = beat ? 0.95 + 0.05 * beat.kick : 1;
        screenMat.color.setScalar(v);
      }
    },
    setQuality,
    setLights(on) { lightsOn = on; },
    setPlazaFlags(posX, negX) { flags.get(1)!.visible = posX; flags.get(-1)!.visible = negX; },
    dispose() {
      screen.material = screenMat;
      holeMat.dispose();
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) mat.dispose(); // texture màn hình do stageScreen.ts quản lý
      });
    },
  };
}
