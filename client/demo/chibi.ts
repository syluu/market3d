import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CLOTH_COLORS, HAIR_COLORS, SHOE_COLORS, SKIN_COLORS } from "../../shared/config.ts";
import type { BodyPose } from "../src/emotePose.ts";

/**
 * Nhân vật "chibi bo tròn" dựng hoàn toàn bằng code (không GLB): đầu cầu to, mắt chấm, miệng cười,
 * tóc ghép khối tròn, tay chân con nhộng có khớp khuỷu / gối, giày bo góc, kính và túi đeo chéo tùy chọn.
 *
 * Giống avatars.ts của game: mỗi bộ phận là MỘT InstancedMesh dùng chung cho mọi người (màu theo instance),
 * nên số draw call cố định (~20) dù 10 hay 200 người. Tư thế nhận BodyPose của emotePose.ts (động tác của game).
 */

const CAP = 256;
const HIP = 0.58;
const LIE_CENTER = 0.85;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export interface ChibiLook { skin: number; shirt: number; pants: number; shoes: number; hair: number; hairStyle: 0 | 1; glasses: boolean; bag: boolean }

export function randomChibiLook(): ChibiLook {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
  return {
    skin: pick(SKIN_COLORS.slice(0, 4)), shirt: pick(CLOTH_COLORS), pants: pick([0x1f2a44, 0x2b2f36, 0x3b4f7a, 0x6b5a45, 0x24324f]),
    shoes: pick(SHOE_COLORS), hair: pick(HAIR_COLORS.slice(0, 5)), hairStyle: Math.random() < 0.5 ? 0 : 1,
    glasses: Math.random() < 0.3, bag: Math.random() < 0.4,
  };
}

type Slot = "skin" | "shirt" | "pants" | "shoes" | "hair" | "black" | "white" | "mouth" | "bag" | "strap";
type Joint = "body" | "neck" | "shoulderL" | "shoulderR" | "elbowL" | "elbowR" | "hipL" | "hipR" | "kneeL" | "kneeR";
interface PartDef { geo: THREE.BufferGeometry; slot: Slot; joints: Joint[]; show?: (l: ChibiLook) => boolean }

/** Độ chi tiết theo kích thước: khối nhỏ (mắt, lọn tóc) ít mặt hơn, đầu tròn mịn. */
const sphere = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const seg = r > 0.3 ? [20, 14] : r > 0.09 ? [9, 6] : [8, 5];
  return new THREE.SphereGeometry(r, seg[0], seg[1]).scale(sx, sy, sz).translate(x, y, z);
};
const capsule = (r: number, len: number, y: number) => new THREE.CapsuleGeometry(r, len, 3, 8).translate(0, y, 0);
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** Các bộ phận, toạ độ theo khớp (nhân vật nhìn +z). */
function partDefs(): PartDef[] {
  // Đầu (toạ độ theo khớp cổ, tâm đầu ở y = HY)
  const HY = 0.3;
  const hairCap = () => new THREE.SphereGeometry(0.385, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.45).translate(0, HY + 0.02, -0.015);
  const swoop = merge([
    hairCap(),
    sphere(0.16, 0.07, HY + 0.27, 0.17, 1.5, 0.75, 1),   // mái hất lên
    sphere(0.12, -0.2, HY + 0.2, 0.12, 1, 0.8, 1),
    sphere(0.13, 0.22, HY + 0.18, 0.1, 1, 0.8, 1),
    sphere(0.2, 0, HY + 0.05, -0.2, 1.5, 1.2, 0.8),       // sau gáy
  ]);
  const curls: THREE.BufferGeometry[] = [hairCap()];
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 * 2.618;
    const up = 0.25 + (0.75 * ((i * 7) % 15)) / 15;        // rải đều trên nửa trên của đầu
    const r = 0.37, y = r * up, rr = Math.sqrt(r * r - y * y);
    const z = Math.cos(a) * rr;
    if (z > 0.22 && y < 0.25) continue;                     // chừa mặt
    curls.push(sphere(0.12, Math.sin(a) * rr, HY + y + 0.02, z));
  }
  const curly = merge(curls);
  const eye = (x: number) => sphere(0.052, x, HY, 0.33, 1, 1.2, 0.5);
  const lens = (x: number) => new THREE.TorusGeometry(0.085, 0.014, 5, 16).translate(x, HY, 0.37);
  const bridge = new THREE.CylinderGeometry(0.01, 0.01, 0.07, 6).rotateZ(Math.PI / 2).translate(0, HY + 0.01, 0.38);
  const mouth = new THREE.TorusGeometry(0.05, 0.013, 6, 16, Math.PI).rotateZ(Math.PI).translate(0, HY - 0.12, 0.335);

  return [
    // Thân (theo khớp hông "body")
    { geo: new RoundedBoxGeometry(0.46, 0.46, 0.28, 3, 0.1).translate(0, 0.24, 0), slot: "shirt", joints: ["body"] },
    { geo: new RoundedBoxGeometry(0.4, 0.17, 0.26, 2, 0.07), slot: "pants", joints: ["body"] },
    { geo: new THREE.CylinderGeometry(0.07, 0.08, 0.1, 12).translate(0, 0.5, 0), slot: "skin", joints: ["body"] },
    { geo: new THREE.BoxGeometry(0.035, 0.66, 0.02).rotateZ(0.78).translate(0, 0.22, 0.15), slot: "strap", joints: ["body"], show: (l) => l.bag },
    { geo: new RoundedBoxGeometry(0.17, 0.15, 0.08, 2, 0.03).translate(0.21, 0, 0.17), slot: "bag", joints: ["body"], show: (l) => l.bag },
    // Đầu
    { geo: sphere(0.36, 0, HY, 0, 1, 0.95, 0.95), slot: "skin", joints: ["neck"] },
    { geo: merge([sphere(0.075, -0.35, HY - 0.02, 0), sphere(0.075, 0.35, HY - 0.02, 0)]), slot: "skin", joints: ["neck"] },
    { geo: merge([eye(-0.12), eye(0.12)]), slot: "black", joints: ["neck"] },
    { geo: merge([sphere(0.016, -0.105, HY + 0.03, 0.355), sphere(0.016, 0.135, HY + 0.03, 0.355)]), slot: "white", joints: ["neck"] },
    { geo: mouth, slot: "mouth", joints: ["neck"] },
    { geo: swoop, slot: "hair", joints: ["neck"], show: (l) => l.hairStyle === 0 },
    { geo: curly, slot: "hair", joints: ["neck"], show: (l) => l.hairStyle === 1 },
    { geo: merge([lens(-0.12), lens(0.12), bridge]), slot: "black", joints: ["neck"], show: (l) => l.glasses },
    // Tay: tay áo + bắp tay theo vai, cẳng tay + bàn tay theo khuỷu
    { geo: capsule(0.095, 0.05, -0.06), slot: "shirt", joints: ["shoulderL", "shoulderR"] },
    { geo: capsule(0.055, 0.1, -0.13), slot: "skin", joints: ["shoulderL", "shoulderR"] },
    { geo: capsule(0.05, 0.1, -0.08), slot: "skin", joints: ["elbowL", "elbowR"] },
    { geo: sphere(0.066, 0, -0.19, 0.01), slot: "skin", joints: ["elbowL", "elbowR"] },
    // Chân: đùi theo hông, ống chân + giày theo gối
    { geo: capsule(0.095, 0.1, -0.11), slot: "pants", joints: ["hipL", "hipR"] },
    { geo: capsule(0.088, 0.08, -0.08), slot: "pants", joints: ["kneeL", "kneeR"] },
    { geo: new RoundedBoxGeometry(0.17, 0.11, 0.27, 2, 0.05).translate(0, -0.27, 0.035), slot: "shoes", joints: ["kneeL", "kneeR"] },
  ];
}

const FIXED: Partial<Record<Slot, number>> = { black: 0x1c1a1a, white: 0xffffff, mouth: 0x8a2b2b, bag: 0x9c7a55, strap: 0x5a3f2a };

/**
 * Mỗi bộ phận tự cấp chỗ (instance) cho từng người: bộ phận tùy chọn (kiểu tóc, kính, túi) chỉ cấp cho người
 * dùng nó, nên người không đeo kính không tốn tam giác kính.
 */
interface Part extends PartDef { mesh: THREE.InstancedMesh; at: Map<number, number>; free: number[]; used: number }
export interface Chibi { slot: number; look: ChibiLook }

export class ChibiSystem {
  private parts: Part[] = [];
  private free: number[] = [];
  private used = 0;
  // Một bộ khung (rig) dùng chung: đặt tư thế cho từng người rồi đọc ma trận các khớp.
  private root = new THREE.Object3D();
  private tilt = new THREE.Object3D();
  private content = new THREE.Object3D();
  private j: Record<Joint, THREE.Object3D>;
  private c = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
    for (const d of partDefs()) {
      const mesh = new THREE.InstancedMesh(d.geo, mat, CAP * d.joints.length);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < CAP * d.joints.length; i++) mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(0, this.c.set(0xffffff));
      scene.add(mesh);
      this.parts.push({ ...d, mesh, at: new Map(), free: [], used: 0 });
    }
    const o = () => new THREE.Object3D();
    const j = (this.j = {
      body: o(), neck: o(), shoulderL: o(), shoulderR: o(), elbowL: o(), elbowR: o(), hipL: o(), hipR: o(), kneeL: o(), kneeR: o(),
    });
    this.root.add(this.tilt);
    this.tilt.add(this.content);
    this.content.add(j.body, j.hipL, j.hipR);
    j.body.position.y = HIP;
    j.neck.position.y = 0.52;
    j.body.add(j.neck, j.shoulderL, j.shoulderR);
    j.shoulderL.position.set(0.28, 0.42, 0);
    j.shoulderR.position.set(-0.28, 0.42, 0);
    j.shoulderL.add(j.elbowL);
    j.shoulderR.add(j.elbowR);
    j.elbowL.position.y = j.elbowR.position.y = -0.22;
    j.hipL.position.set(0.11, HIP - 0.02, 0);
    j.hipR.position.set(-0.11, HIP - 0.02, 0);
    j.hipL.add(j.kneeL);
    j.hipR.add(j.kneeR);
    j.kneeL.position.y = j.kneeR.position.y = -0.24;
  }

  get drawCalls() { return this.parts.length; }
  /** Số tam giác của một người đầy đủ (một kiểu tóc, có kính và túi). */
  get trianglesPerChibi() {
    const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
    const full: ChibiLook = { ...randomChibiLook(), hairStyle: 1, glasses: true, bag: true };
    return this.parts.reduce((n, p) => n + (!p.show || p.show(full) ? tris(p.geo) * p.joints.length : 0), 0);
  }

  add(look: ChibiLook): Chibi {
    const slot = this.free.length ? this.free.pop()! : this.used++;
    for (const p of this.parts) {
      if (p.show && !p.show(look)) continue;
      const base = p.free.length ? p.free.pop()! : p.used++;
      p.at.set(slot, base);
      p.mesh.count = p.used * p.joints.length;
      const hex = FIXED[p.slot] ?? (look[p.slot as keyof ChibiLook] as number);
      for (let k = 0; k < p.joints.length; k++) p.mesh.setColorAt(base * p.joints.length + k, this.c.set(hex));
      p.mesh.instanceColor!.needsUpdate = true;
    }
    return { slot, look };
  }

  remove(ch: Chibi) {
    for (const p of this.parts) {
      const base = p.at.get(ch.slot);
      if (base === undefined) continue;
      for (let k = 0; k < p.joints.length; k++) p.mesh.setMatrixAt(base * p.joints.length + k, ZERO);
      p.at.delete(ch.slot);
      p.free.push(base);
    }
    this.free.push(ch.slot);
  }

  /** Đặt tư thế cho một người (BodyPose của game) rồi ghi ma trận mọi bộ phận. */
  write(ch: Chibi, x: number, z: number, yaw: number, o: BodyPose) {
    const j = this.j;
    this.root.position.set(x, o.y, z);
    this.root.rotation.set(0, yaw + o.spin, 0);
    // Nằm: xoay ngửa quanh giữa người.
    this.tilt.position.y = o.lie ? LIE_CENTER * 0.2 : 0;
    this.tilt.rotation.x = o.lie ? -Math.PI / 2 : 0;
    this.content.position.y = o.lie ? -LIE_CENTER : 0;
    j.body.rotation.set(o.pitch, 0, o.roll, "XYZ");
    j.neck.rotation.set(o.head, o.headYaw, 0, "YXZ");
    const arms = [j.shoulderL, j.shoulderR], elbows = [j.elbowL, j.elbowR];
    const hips = [j.hipL, j.hipR], knees = [j.kneeL, j.kneeR];
    for (let k = 0; k < 2; k++) {
      const a = o.arm[k];
      arms[k].rotation.set(a.x, a.y, a.z, "YZX");
      // Khuỷu: hơi cong tự nhiên, cong thêm khi giơ tay lên.
      elbows[k].rotation.x = -0.18 - 0.45 * Math.min(1, Math.max(0, -a.x / 2.6));
      hips[k].rotation.x = o.leg[k].x;
      knees[k].rotation.x = o.leg[k].knee;
    }
    this.root.updateMatrixWorld(true);
    for (const p of this.parts) {
      const base = p.at.get(ch.slot);
      if (base === undefined) continue;
      for (let k = 0; k < p.joints.length; k++) p.mesh.setMatrixAt(base * p.joints.length + k, j[p.joints[k]].matrixWorld);
    }
  }

  /** Gọi một lần mỗi khung hình sau khi write() xong cho mọi người. */
  flush() { for (const p of this.parts) p.mesh.instanceMatrix.needsUpdate = true; }
}
