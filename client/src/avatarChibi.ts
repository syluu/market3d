import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  BAG_BACKPACK, BAG_CHEST, BAG_CROSS, BAG_SUITCASE, CLOTH_COLORS, HAIR_BALD, HAIR_COLORS, POSE_GROUND, POSE_SIT, SHOE_COLORS, SKIN_COLORS, TOP_DRESS, TOP_ROBE, TOP_SET, TOP_SUIT, type Look,
} from "../../shared/config.ts";
import type { BodyPose } from "./emotePose.ts";
import type { Avatar } from "./avatars.ts";
import { disposeMeshes, growScale, type AvatarRenderer } from "./avatarRenderer.ts";
import { setPattern, withPattern, withPatternAttrs } from "./avatarPattern.ts";

/**
 * Nhân vật "chibi bo tròn" dựng hoàn toàn bằng code (không file model): đầu cầu to, mắt chấm, miệng cười,
 * tóc ghép khối tròn, tay chân con nhộng có khớp khuỷu / gối, giày bo góc, túi (đeo chéo / đeo ngực / ba lô / vali kéo).
 * Mỗi bộ phận là MỘT InstancedMesh dùng chung (~27 draw call cố định); tư thế nhận BodyPose của emotePose.ts.
 * Một bộ khung (rig) Object3D dùng chung: đặt tư thế cho từng người rồi đọc ma trận các khớp.
 * Bộ phận tùy chọn (kiểu tóc, váy, áo tu, cổ vest + cà vạt, túi) chỉ cấp instance cho người dùng nó → người khác không tốn tam giác.
 */

/** Hông chibi (thấp hơn hình hộp 0.7). */
const HIP = 0.58;
/** Ngồi ghế / ngồi bệt: emotePose tính theo hông 0.7 → nâng thêm để đùi chạm ghế / đất. */
const SEAT_LIFT = 0.7 - HIP;
/** Nằm: xoay quanh giữa người; nâng thêm chút vì đầu to. */
const LIE_CENTER = 0.85;
const LIE_EXTRA = 0.05;
const HY = 0.3; // tâm đầu so với khớp cổ
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

type Slot =
  | "skin" | "top" | "bottom" | "seat" | "thigh" | "shin" | "shoes" | "hair" | "black" | "white" | "mouth" | "bag" | "strap"
  | "forearm" | "upperArm" | "shirt" | "tie" | "pouch" | "pack" | "case" | "dark";
/** "ground": đứng trên mặt đất cạnh người, chỉ xoay theo hướng nhìn (vali kéo không ngồi / nằm / xoay theo người). */
type Joint = "ground" | "hips" | "body" | "neck" | "shoulderL" | "shoulderR" | "elbowL" | "elbowR" | "hipL" | "hipR" | "kneeL" | "kneeR";
interface PartDef {
  geo: THREE.BufferGeometry; slot: Slot; joints: Joint[];
  /** Bộ phận tùy chọn: chỉ người có look thỏa điều kiện mới có instance. */
  show?: (l: Look) => boolean;
  pattern?: boolean; smooth?: boolean; caster?: boolean;
  /** Phần quần: chỉ có hoa văn khi mặc bộ đồ (TOP_SET). */
  pants?: boolean;
}

/** Tam giác / đa giác phẳng hướng ra trước (+z) ở độ sâu z, từ các điểm (x, y). */
const flatShape = (pts: [number, number][], z: number) =>
  new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 0, z);

const sphere = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const seg = r > 0.3 ? [20, 14] : r > 0.09 ? [9, 6] : [8, 5];
  return new THREE.SphereGeometry(r, seg[0], seg[1]).scale(sx, sy, sz).translate(x, y, z);
};
const capsule = (r: number, len: number, y: number) => new THREE.CapsuleGeometry(r, len, 3, 8).translate(0, y, 0);
/** Gộp nhiều khối thành một geometry (chỉ giữ position/normal/uv cho đồng nhất). */
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!["position", "normal", "uv"].includes(k)) n.deleteAttribute(k);
  return n;
}))!;

function hairGeometries(): THREE.BufferGeometry[] {
  const cap = (theta = 0.45) => new THREE.SphereGeometry(0.385, 18, 8, 0, Math.PI * 2, 0, Math.PI * theta).translate(0, HY + 0.02, -0.015);
  const swoop = merge([
    cap(),
    sphere(0.16, 0.07, HY + 0.27, 0.17, 1.5, 0.75, 1),
    sphere(0.12, -0.2, HY + 0.2, 0.12, 1, 0.8, 1),
    sphere(0.13, 0.22, HY + 0.18, 0.1, 1, 0.8, 1),
    sphere(0.2, 0, HY + 0.05, -0.2, 1.5, 1.2, 0.8),
  ]);
  const long = merge([
    cap(),
    sphere(0.2, 0, HY - 0.12, -0.2, 1.75, 2.1, 0.75),
    sphere(0.12, -0.31, HY - 0.1, -0.02, 0.6, 1.7, 0.8),
    sphere(0.12, 0.31, HY - 0.1, -0.02, 0.6, 1.7, 0.8),
  ]);
  const bun = merge([cap(), sphere(0.16, 0, HY + 0.37, -0.12)]);
  const curls: THREE.BufferGeometry[] = [cap()];
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 * 2.618;
    const up = 0.25 + (0.75 * ((i * 7) % 15)) / 15; // rải đều trên nửa trên của đầu
    const r = 0.37, y = r * up, rr = Math.sqrt(r * r - y * y);
    const z = Math.cos(a) * rr;
    if (z > 0.22 && y < 0.25) continue; // chừa mặt
    curls.push(sphere(0.12, Math.sin(a) * rr, HY + y + 0.02, z));
  }
  const curly = merge(curls);
  const buzz = cap(0.4).scale(0.96, 0.96, 0.96);
  const list = [swoop, long, bun, curly, buzz];
  // Đầu trọc (HAIR_BALD, kiểu cuối) không có mesh tóc.
  if (list.length !== HAIR_BALD) throw new Error("Số kiểu tóc chibi không khớp HAIR_STYLES");
  return list;
}

function partDefs(): PartDef[] {
  const eye = (x: number) => sphere(0.052, x, HY, 0.33, 1, 1.2, 0.5);
  const mouth = new THREE.TorusGeometry(0.05, 0.013, 6, 16, Math.PI).rotateZ(Math.PI).translate(0, HY - 0.12, 0.335);
  const dress = (l: Look) => l.topType === TOP_DRESS;
  const robe = (l: Look) => l.topType === TOP_ROBE;
  const suit = (l: Look) => l.topType === TOP_SUIT;
  const bag = (b: number) => (l: Look) => l.bag === b;
  return [
    // Thân (theo khớp "body": cúi / nghiêng quanh hông)
    { geo: new RoundedBoxGeometry(0.46, 0.46, 0.28, 3, 0.1).translate(0, 0.24, 0), slot: "top", joints: ["body"], pattern: true },
    // Vest: cổ sơ mi trắng hình chữ V + cà vạt trên ngực áo khoác.
    { geo: flatShape([[-0.085, 0.41], [0.085, 0.41], [0, 0.17]], 0.142), slot: "shirt", joints: ["body"], show: suit, caster: false },
    {
      geo: flatShape([[0, 0.4], [0.026, 0.37], [0.032, 0.22], [0, 0.18], [-0.032, 0.22], [-0.026, 0.37]], 0.145),
      slot: "tie", joints: ["body"], show: suit, caster: false,
    },
    { geo: new THREE.CylinderGeometry(0.07, 0.08, 0.1, 12).translate(0, 0.5, 0), slot: "skin", joints: ["body"] },
    // Túi đeo chéo: dây từ vai phải chéo xuống hông trái, túi ở hông trái.
    { geo: new THREE.BoxGeometry(0.035, 0.66, 0.02).rotateZ(0.78).translate(0, 0.22, 0.15), slot: "strap", joints: ["body"], show: bag(BAG_CROSS) },
    { geo: new RoundedBoxGeometry(0.17, 0.15, 0.08, 2, 0.03).translate(0.21, 0, 0.17), slot: "bag", joints: ["body"], show: bag(BAG_CROSS) },
    // Túi đeo ngực: dây từ vai trái chéo xuống, túi dẹt nằm chếch trên ngực.
    {
      geo: merge([
        new THREE.BoxGeometry(0.035, 0.62, 0.02).rotateZ(-0.85).translate(0, 0.24, 0.15),
        new THREE.BoxGeometry(0.035, 0.5, 0.02).rotateZ(-0.85).translate(0, 0.24, -0.15),
      ]),
      slot: "strap", joints: ["body"], show: bag(BAG_CHEST), caster: false,
    },
    { geo: new RoundedBoxGeometry(0.22, 0.12, 0.07, 2, 0.03).rotateZ(-0.5).translate(-0.06, 0.27, 0.17), slot: "pouch", joints: ["body"], show: bag(BAG_CHEST) },
    // Ba lô: thân sau lưng + túi nhỏ phía ngoài, hai quai trước ngực.
    {
      geo: merge([
        new RoundedBoxGeometry(0.36, 0.4, 0.17, 2, 0.06).translate(0, 0.25, -0.21),
        new RoundedBoxGeometry(0.24, 0.15, 0.06, 2, 0.025).translate(0, 0.16, -0.31),
      ]),
      slot: "pack", joints: ["body"], show: bag(BAG_BACKPACK),
    },
    {
      geo: merge([-0.12, 0.12].map((x) => new THREE.BoxGeometry(0.045, 0.34, 0.02).translate(x, 0.26, 0.145))),
      slot: "dark", joints: ["body"], show: bag(BAG_BACKPACK), caster: false,
    },
    // Vali kéo: đứng cạnh tay phải (−x), cần kéo cao tới tay; bánh xe + cần kéo màu tối.
    { geo: new RoundedBoxGeometry(0.32, 0.4, 0.2, 2, 0.04).translate(-0.46, 0.27, 0.02), slot: "case", joints: ["ground"], show: bag(BAG_SUITCASE) },
    {
      geo: merge([
        ...[-0.4, -0.52].map((x) => new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6).translate(x, 0.56, -0.05)),
        new THREE.BoxGeometry(0.16, 0.03, 0.035).translate(-0.46, 0.66, -0.05),
        ...[-0.36, -0.56].map((x) => new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8).rotateZ(Math.PI / 2).translate(x, 0.04, -0.05)),
        new THREE.BoxGeometry(0.33, 0.015, 0.205).translate(-0.46, 0.27, 0.02),
      ]),
      slot: "dark", joints: ["ground"], show: bag(BAG_SUITCASE),
    },
    // Hông (không cúi theo thân): mông quần / váy
    { geo: new RoundedBoxGeometry(0.4, 0.17, 0.26, 2, 0.07), slot: "seat", joints: ["hips"], pattern: true, pants: true },
    { geo: new THREE.CylinderGeometry(0.22, 0.36, 0.36, 16, 1, true).translate(0, -0.06, 0), slot: "top", joints: ["hips"], show: dress, pattern: true },
    // Áo tu: vạt dài chấm gần mắt cá.
    { geo: new THREE.CylinderGeometry(0.22, 0.33, 0.6, 16, 1, true).translate(0, -0.19, 0), slot: "top", joints: ["hips"], show: robe, pattern: true },
    // Đầu
    { geo: sphere(0.36, 0, HY, 0, 1, 0.95, 0.95), slot: "skin", joints: ["neck"], smooth: true },
    { geo: merge([sphere(0.075, -0.35, HY - 0.02, 0), sphere(0.075, 0.35, HY - 0.02, 0)]), slot: "skin", joints: ["neck"], smooth: true },
    { geo: merge([eye(-0.12), eye(0.12)]), slot: "black", joints: ["neck"], caster: false },
    { geo: merge([sphere(0.016, -0.105, HY + 0.03, 0.355), sphere(0.016, 0.135, HY + 0.03, 0.355)]), slot: "white", joints: ["neck"], caster: false },
    { geo: mouth, slot: "mouth", joints: ["neck"], caster: false },
    ...hairGeometries().map((geo, i): PartDef => ({ geo, slot: "hair", joints: ["neck"], show: (l: Look) => l.hairStyle === i, smooth: true })),
    // Tay: tay áo + bắp tay theo vai, cẳng tay + bàn tay theo khuỷu
    { geo: capsule(0.095, 0.05, -0.06), slot: "top", joints: ["shoulderL", "shoulderR"] },
    { geo: capsule(0.055, 0.1, -0.13), slot: "upperArm", joints: ["shoulderL", "shoulderR"] },
    { geo: capsule(0.05, 0.1, -0.08), slot: "forearm", joints: ["elbowL", "elbowR"] },
    { geo: sphere(0.066, 0, -0.19, 0.01), slot: "skin", joints: ["elbowL", "elbowR"] },
    // Chân: đùi theo hông, ống chân + giày theo gối
    { geo: capsule(0.095, 0.1, -0.11), slot: "thigh", joints: ["hipL", "hipR"], pattern: true, pants: true },
    { geo: capsule(0.088, 0.08, -0.08), slot: "shin", joints: ["kneeL", "kneeR"], pattern: true, pants: true },
    { geo: new RoundedBoxGeometry(0.17, 0.11, 0.27, 2, 0.05).translate(0, -0.27, 0.035), slot: "shoes", joints: ["kneeL", "kneeR"] },
  ];
}

const FIXED = {
  black: 0x1c1a1a, white: 0xffffff, mouth: 0x8a2b2b, bag: 0x9c7a55, strap: 0x5a3f2a, shirt: 0xf6f6f2,
  pouch: 0x3a3f47, pack: 0xd0503f, case: 0x2f9fb5, dark: 0x2a2d33,
};

/**
 * Màu từng nhóm bộ phận theo trang phục (cùng quy tắc với hình hộp): váy → chân trần, quần short → ống chân trần,
 * bộ đồ → quần cùng màu áo, vest / áo tu → tay áo dài (bắp tay, cẳng tay cùng màu áo), cà vạt = màu hoa văn.
 */
export function chibiColors(l: Look): Record<Slot, number> {
  const skin = SKIN_COLORS[l.skin], top = CLOTH_COLORS[l.topColor];
  const bottom = l.topType === TOP_SET ? top : CLOTH_COLORS[l.bottomColor];
  const dress = l.topType === TOP_DRESS, shorts = l.bottomType === 1;
  const longSleeve = l.topType === TOP_SUIT || l.topType === TOP_ROBE;
  return {
    skin, top, bottom, seat: dress ? top : bottom, thigh: dress ? skin : bottom, shin: dress || shorts ? skin : bottom,
    forearm: longSleeve ? top : skin, upperArm: longSleeve ? top : skin, tie: CLOTH_COLORS[l.patternColor],
    shoes: SHOE_COLORS[l.shoeColor], hair: HAIR_COLORS[l.hairColor], ...FIXED,
  };
}

/** Hoa văn của một bộ phận: quần chỉ có hoa văn khi mặc bộ đồ; váy / chân trần thì không. */
function partPattern(l: Look, pants: boolean | undefined, slot: Slot): number {
  if (!pants) return l.pattern;
  return l.topType === TOP_SET && (slot === "seat" || slot === "thigh" || (slot === "shin" && l.bottomType !== 1)) ? l.pattern : 0;
}

interface Part extends PartDef {
  mesh: THREE.InstancedMesh;
  /** slot người → chỉ số instance gốc (chỉ dùng cho bộ phận tùy chọn). */
  at: Map<number, number>;
  free: number[];
  used: number;
}

export class ChibiRenderer implements AvatarRenderer {
  private parts: Part[] = [];
  private shadow: THREE.InstancedMesh;
  private root = new THREE.Object3D();
  private tilt = new THREE.Object3D();
  private content = new THREE.Object3D();
  /** Khớp "ground" (không nằm trong rig): vị trí trên mặt đất + hướng nhìn. */
  private ground = new THREE.Object3D();
  private j: Record<Joint, THREE.Object3D>;
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private s = new THREE.Vector3();
  private usedSlots = 0;

  constructor(private scene: THREE.Scene, private capacity: number) {
    const plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const patterned = withPattern(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), "pattern-lambert-smooth");
    for (const d of partDefs()) {
      const n = capacity * d.joints.length;
      const geo = d.pattern ? withPatternAttrs(d.geo, n) : d.geo;
      const mesh = new THREE.InstancedMesh(geo, d.pattern ? patterned : plain, n);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = d.caster !== false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(0, this.c.set(0xffffff));
      scene.add(mesh);
      this.parts.push({ ...d, mesh, at: new Map(), free: [], used: 0 });
    }
    const shadowGeo = new THREE.CircleGeometry(0.42, 14).rotateX(-Math.PI / 2).translate(0, 0.015, 0);
    this.shadow = new THREE.InstancedMesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }), capacity);
    this.shadow.count = 0;
    this.shadow.frustumCulled = false;
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) this.shadow.setMatrixAt(i, ZERO);
    scene.add(this.shadow);

    const o = () => new THREE.Object3D();
    const j = (this.j = {
      ground: this.ground, hips: o(), body: o(), neck: o(), shoulderL: o(), shoulderR: o(), elbowL: o(), elbowR: o(), hipL: o(), hipR: o(), kneeL: o(), kneeR: o(),
    });
    this.root.add(this.tilt);
    this.tilt.add(this.content);
    this.content.add(j.hips, j.body, j.hipL, j.hipR);
    j.hips.position.y = j.body.position.y = HIP;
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

  get drawCalls() { return this.parts.length + 1; }

  setUsed(n: number) {
    this.usedSlots = n;
    for (const p of this.parts) if (!p.show) p.mesh.count = n * p.joints.length;
    this.shadow.count = n;
  }

  /** Chỉ số instance gốc của người `slot` trong bộ phận `p` (undefined = người này không có bộ phận đó). */
  private base(p: Part, slot: number): number | undefined {
    return p.show ? p.at.get(slot) : slot;
  }

  applyLook(a: Avatar) {
    const colors = chibiColors(a.look);
    this.c.setHex(CLOTH_COLORS[a.look.patternColor]);
    const patColor = this.c.clone();
    for (const p of this.parts) {
      if (p.show) {
        const want = p.show(a.look);
        const had = p.at.get(a.slot);
        if (want && had === undefined) {
          const b = p.free.length ? p.free.pop()! : p.used++;
          p.at.set(a.slot, b);
          p.mesh.count = p.used * p.joints.length;
        } else if (!want && had !== undefined) {
          for (let k = 0; k < p.joints.length; k++) p.mesh.setMatrixAt(had * p.joints.length + k, ZERO);
          p.at.delete(a.slot);
          p.free.push(had);
        }
      }
      const b = this.base(p, a.slot);
      if (b === undefined) continue;
      for (let k = 0; k < p.joints.length; k++) {
        const i = b * p.joints.length + k;
        p.mesh.setColorAt(i, this.c.setHex(colors[p.slot]));
        if (p.pattern) setPattern(p.mesh.geometry, i, partPattern(a.look, p.pants, p.slot), patColor);
      }
      p.mesh.instanceColor!.needsUpdate = true;
    }
  }

  write(a: Avatar, o: BodyPose, gy: number) {
    const j = this.j;
    const lift = a.pose === POSE_SIT || a.pose === POSE_GROUND ? SEAT_LIFT : o.lie ? LIE_EXTRA : 0;
    this.root.position.set(a.x, o.y + gy + lift, a.z);
    this.root.rotation.set(0, a.yaw + o.spin, 0);
    this.root.scale.setScalar(growScale(a.grow));
    this.tilt.rotation.x = o.lie ? -Math.PI / 2 : 0;
    this.content.position.y = o.lie ? -LIE_CENTER : 0;
    j.body.rotation.set(o.pitch, 0, o.roll, "XYZ");
    j.neck.rotation.set(o.head, o.headYaw, 0, "YXZ");
    const arms = [j.shoulderL, j.shoulderR], elbows = [j.elbowL, j.elbowR];
    const hips = [j.hipL, j.hipR], knees = [j.kneeL, j.kneeR];
    for (let k = 0; k < 2; k++) {
      const arm = o.arm[k];
      arms[k].rotation.set(arm.x, arm.y, arm.z, "YZX");
      // Khuỷu: hơi cong tự nhiên, cong thêm khi giơ tay lên.
      elbows[k].rotation.x = -0.18 - 0.45 * Math.min(1, Math.max(0, -arm.x / 2.6)) - o.bend;
      hips[k].rotation.x = o.leg[k].x;
      knees[k].rotation.x = o.leg[k].knee;
    }
    this.root.updateMatrixWorld(true);
    this.ground.position.set(a.x, gy, a.z);
    this.ground.rotation.set(0, a.yaw, 0);
    this.ground.scale.copy(this.root.scale);
    this.ground.updateMatrixWorld(true);
    for (const p of this.parts) {
      const b = this.base(p, a.slot);
      if (b === undefined) continue;
      for (let k = 0; k < p.joints.length; k++) p.mesh.setMatrixAt(b * p.joints.length + k, j[p.joints[k]].matrixWorld);
    }
    // Bóng tròn dưới chân: nằm thì kéo dài theo thân, nhảy thì thu nhỏ.
    this.m.makeRotationY(a.yaw + o.spin).scale(this.s.set(o.shadow, 1, o.shadow * (o.lie ? 2.2 : 1))).setPosition(a.x, gy, a.z);
    this.shadow.setMatrixAt(a.slot, this.m);
  }

  hide(a: Avatar) {
    for (const p of this.parts) {
      const b = this.base(p, a.slot);
      if (b === undefined) continue;
      for (let k = 0; k < p.joints.length; k++) p.mesh.setMatrixAt(b * p.joints.length + k, ZERO);
    }
    this.shadow.setMatrixAt(a.slot, ZERO);
  }

  release(a: Avatar) {
    this.hide(a);
    for (const p of this.parts) {
      if (!p.show) continue;
      const b = p.at.get(a.slot);
      if (b === undefined) continue;
      p.at.delete(a.slot);
      p.free.push(b);
    }
  }

  markDirty() {
    for (const p of this.parts) {
      const attr = p.mesh.instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, p.mesh.count * 16);
      attr.needsUpdate = true;
    }
    const s = this.shadow.instanceMatrix;
    s.clearUpdateRanges();
    s.addUpdateRange(0, this.usedSlots * 16);
    s.needsUpdate = true;
  }

  dispose() { disposeMeshes(this.scene, [...this.parts.map((p) => p.mesh), this.shadow]); }
}
