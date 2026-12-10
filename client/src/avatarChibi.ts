import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  ACC_BOW, ACC_CAT_EARS, ACC_GLASSES, BAG_BACKPACK, BAG_CHEST, BAG_CROSS, BAG_SUITCASE, CLOTH_COLORS, HAIR_BALD, HAIR_COLORS, HAIR_STYLES, MOUTH_OPEN, POSE_GROUND,
  POSE_SIT, SHOE_COLORS, SKIN_COLORS, TOP_DRESS, TOP_ROBE, TOP_SET, TOP_SUIT, type Look,
} from "../../shared/config.ts";
import type { BodyPose } from "./emotePose.ts";
import type { Avatar } from "./avatars.ts";
import { disposeMeshes, growScale, type AvatarRenderer } from "./avatarRenderer.ts";
import { setPattern, withPattern, withPatternAttrs } from "./avatarPattern.ts";
import { blinkScale, faceFor, type Face } from "./face.ts";

/**
 * Nhân vật "chibi bo tròn" dựng hoàn toàn bằng code (không file model): đầu cầu to, mắt chấm, miệng cười,
 * tóc ghép khối tròn, tay chân con nhộng có khớp khuỷu / gối, giày bo góc, túi (đeo chéo / đeo ngực / ba lô / vali kéo).
 * Mặt: lông mày + chớp mắt cho mọi người; mắt / má hồng / miệng theo Look; nét mặt đổi theo động tác (face.ts). Phụ kiện: nơ, tai mèo, kính.
 * Mỗi bộ phận là MỘT InstancedMesh dùng chung (~45 draw call cố định, không tăng theo số người); tư thế nhận BodyPose của emotePose.ts.
 * Bước đi nảy nhẹ: BodyPose.squash co giãn cả người theo trục đứng.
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
  | "forearm" | "upperArm" | "shirt" | "tie" | "pouch" | "pack" | "case" | "dark"
  | "brow" | "blush" | "star" | "tongue" | "bow" | "ear" | "earIn";
/** "ground": đứng trên mặt đất cạnh người, chỉ xoay theo hướng nhìn (vali kéo không ngồi / nằm / xoay theo người). */
type Joint = "ground" | "hips" | "body" | "neck" | "shoulderL" | "shoulderR" | "elbowL" | "elbowR" | "hipL" | "hipR" | "kneeL" | "kneeR";
interface PartDef {
  geo: THREE.BufferGeometry; slot: Slot; joints: Joint[];
  /** Bộ phận tùy chọn: chỉ người có look thỏa điều kiện mới có instance. */
  show?: (l: Look) => boolean;
  pattern?: boolean; smooth?: boolean; caster?: boolean;
  /** Phần quần: chỉ có hoa văn khi mặc bộ đồ (TOP_SET). */
  pants?: boolean;
  /** Nét mặt theo động tác (face.ts): false → ẩn ở khung hình này (instance vẫn giữ). */
  face?: (f: Face, l: Look) => boolean;
  /** Biến đổi thêm trong hệ khớp (chớp mắt: co theo trục đứng quanh tâm mắt; nhướng mày khi ngạc nhiên). null = không. */
  local?: (f: Face, blink: number) => THREE.Matrix4 | null;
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

/** Gai nhọn (nón) mọc từ mặt đầu theo hướng `dir` (từ tâm đầu), dài `h`, gốc rộng `r`. */
const spike = (dir: THREE.Vector3, r: number, h: number, d = 0.33) => {
  const n = dir.clone().normalize();
  return new THREE.ConeGeometry(r, h, 7)
    .translate(0, h / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n))
    .translate(n.x * d, HY + n.y * d, n.z * d);
};

/** Mesh tóc theo chỉ số HAIR_STYLES; null = đầu trọc (không có mesh). */
function hairGeometries(): (THREE.BufferGeometry | null)[] {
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
  // Mái trước (dùng chung cho đuôi gà / tết).
  const fringe = () => sphere(0.16, 0.07, HY + 0.27, 0.17, 1.5, 0.75, 1);
  // Đuôi gà: buộc cao sau đầu, đuôi rủ xuống gáy.
  const ponytail = merge([
    cap(), fringe(),
    sphere(0.07, 0, HY + 0.2, -0.33),
    sphere(0.1, 0, HY + 0.1, -0.43, 1, 1.5, 0.9),
    sphere(0.085, 0, HY - 0.08, -0.45, 1, 1.6, 0.9),
    sphere(0.06, 0, HY - 0.24, -0.42, 1, 1.4, 0.9),
  ]);
  // Tết đuôi sam: chuỗi múi nhỏ dần so le trái phải xuống giữa lưng, chùm nhỏ ở đuôi.
  const braidBeads: THREE.BufferGeometry[] = [cap(), fringe()];
  for (let i = 0; i < 6; i++) {
    const r = 0.085 - i * 0.006;
    braidBeads.push(sphere(r, (i % 2 ? 1 : -1) * 0.018, HY - 0.02 - i * 0.1, -0.37 + i * 0.008, 1, 1.25, 0.9));
  }
  braidBeads.push(sphere(0.05, 0, HY - 0.63, -0.33, 1, 1.5, 1));
  const braid = merge(braidBeads);
  // Undercut: hai bên + gáy cắt sát (lớp mỏng), phần đỉnh dày hất lên ra trước.
  const undercut = merge([
    cap(0.3),
    sphere(0.22, 0, HY + 0.25, -0.01, 1.3, 0.75, 1.45),
    sphere(0.15, 0.05, HY + 0.3, 0.17, 1.45, 0.72, 1),
  ]);
  // Mào gà: đầu cắt sát, một hàng gai nhọn chạy dọc giữa đỉnh đầu từ trán ra gáy.
  // Dải tóc nền hẹp dọc giữa đỉnh (hai bên cạo, lộ da) để gai mọc ra.
  const crest: THREE.BufferGeometry[] = [sphere(0.37, 0, HY + 0.02, -0.03, 0.32, 1, 1)];
  for (let i = 0; i < 6; i++) {
    const a = 0.75 - i * 0.4; // từ trước trán (+z) qua đỉnh ra sau gáy
    const h = 0.3 - Math.abs(i - 2) * 0.035;
    crest.push(spike(new THREE.Vector3(0, Math.cos(a), Math.sin(a)), 0.085, h, 0.34));
  }
  const mohawk = merge(crest);
  // Hói: đỉnh đầu trống, vành lọn tóc tròn từ trên tai này vòng qua gáy sang tai kia (chừa mặt).
  const fringeRing: THREE.BufferGeometry[] = [];
  for (let k = 0; k <= 8; k++) {
    const ang = Math.PI * (0.5 + k * 0.125); // 0.5π (bên này) → 1.5π (bên kia) qua sau gáy
    fringeRing.push(sphere(0.1, Math.sin(ang) * 0.335, HY + 0.03, Math.cos(ang) * 0.335, 1, 1.3, 1));
  }
  const balding = merge(fringeRing);
  // Xoăn dài: đỉnh xù như kiểu "Xù", thêm các lọn tròn phủ sau gáy và hai bên xuống tới vai.
  const longCurls: THREE.BufferGeometry[] = [...curls, sphere(0.2, 0, HY - 0.14, -0.19, 1.7, 1.9, 0.8)];
  for (let row = 0; row < 3; row++) {
    const y = HY - 0.05 - row * 0.14;
    const rr = 0.34 + row * 0.02;
    for (let k = 0; k < 7; k++) {
      // Góc quanh trục đứng (0 = trước mặt): 0.35π..1.65π → từ bên này vòng qua sau gáy sang bên kia, chừa mặt; hàng lệch nửa bước.
      const ang = Math.PI * (0.35 + (k + (row % 2) * 0.5) * 0.2);
      longCurls.push(sphere(0.11 - row * 0.01, Math.sin(ang) * rr, y, Math.cos(ang) * rr));
    }
  }
  const longCurly = merge(longCurls);
  const list: (THREE.BufferGeometry | null)[] = [swoop, long, bun, curly, buzz, null, ponytail, braid, undercut, mohawk, balding, longCurly];
  if (list.length !== HAIR_STYLES.length || list[HAIR_BALD] !== null) throw new Error("Số kiểu tóc chibi không khớp HAIR_STYLES");
  return list;
}

// ---------- Khuôn mặt ----------
/** Mặt đầu (cầu 0.36 co 0.95 theo y, z): độ nhô z của điểm (x, y) — y tính từ tâm đầu. */
const HEAD_R = 0.36, HEAD_RY = 0.36 * 0.95, HEAD_RZ = 0.36 * 0.95;
const headZ = (x: number, y: number) => HEAD_RZ * Math.sqrt(Math.max(0, 1 - (x / HEAD_R) ** 2 - (y / HEAD_RY) ** 2));
const _blinkM = new THREE.Matrix4();
const _tmpM = new THREE.Matrix4();
/** Chớp mắt: co theo trục đứng quanh đường ngang y0 (hai mắt cùng độ cao nên một ma trận cho cả hai). */
const blinkAt = (y0: number) => (_f: Face, b: number) =>
  b < 1 ? _blinkM.makeTranslation(0, y0, 0).multiply(_tmpM.makeScale(1, b, 1)).multiply(_tmpM.makeTranslation(0, -y0, 0)) : null;
const eyesOpen = (f: Face) => f === "normal" || f === "wow";
/** Một bên lông mày: vạch bo tròn nằm ngang, hơi xếch lên phía ngoài. */
const brow = (s: 1 | -1) => new THREE.CapsuleGeometry(0.013, 0.064, 2, 6).rotateZ(Math.PI / 2 - s * 0.12);
const browLift = (f: Face) => (f === "wow" ? _blinkM.makeTranslation(0, 0.03, 0) : null);
const styleMouth = (f: Face) => f === "normal" || f === "sleep";
/** Miệng cười tươi (chữ D + lưỡi): kiểu miệng số 3, hoặc khi cười tít / nhảy múa (mọi kiểu miệng). */
const openMouth = (f: Face, l: Look) => f === "happy" || f === "star" || (l.mouth === MOUTH_OPEN && styleMouth(f));
/** Ngôi sao 5 cánh phẳng (mắt khi nhảy múa) tâm (cx, cy), bán kính ngoài r. */
const star = (cx: number, cy: number, r: number, z: number) =>
  flatShape(Array.from({ length: 10 }, (_, i): [number, number] => {
    const a = Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  }), z);

/**
 * Nét mặt: lông mày + chớp mắt cho mọi người; mắt (thường / to tròn), má hồng, miệng (cười / mỉm / mèo / tươi) theo Look;
 * biểu cảm theo động tác (face.ts) cho mọi người: mắt ^ ^, mắt sao, mắt ngủ, miệng chữ O, miệng cười tươi.
 */
function faceParts(eye: (x: number) => THREE.BufferGeometry, mouth: THREE.BufferGeometry): PartDef[] {
  const N: Joint[] = ["neck"];
  const both = (f: (s: 1 | -1) => THREE.BufferGeometry) => merge([f(-1), f(1)]);
  const at = (x: number, y: number, out = 0) => headZ(x, y) + out;
  // Mắt to tròn: thấp hơn tâm đầu một chút, cách xa hơn (mặt "em bé").
  const BX = 0.13, BY = -0.035, bz = at(BX, BY);
  const EX = 0.125;
  return [
    // Mắt thường (kiểu 0, như trước).
    { geo: merge([eye(-0.12), eye(0.12)]), slot: "black", joints: N, caster: false, show: (l) => l.eyes === 0, face: eyesOpen, local: blinkAt(HY) },
    {
      geo: merge([sphere(0.016, -0.105, HY + 0.03, 0.355), sphere(0.016, 0.135, HY + 0.03, 0.355)]),
      slot: "white", joints: N, caster: false, show: (l) => l.eyes === 0, face: eyesOpen, local: blinkAt(HY),
    },
    // Mắt to tròn (kiểu 1): tròng đen bầu dục + hai đốm sáng.
    {
      geo: both((s) => sphere(0.072, s * BX, HY + BY, bz - 0.006, 0.95, 1.3, 0.35)),
      slot: "black", joints: N, caster: false, show: (l) => l.eyes === 1, face: eyesOpen, local: blinkAt(HY + BY),
    },
    {
      geo: merge([
        ...[-1, 1].map((s) => sphere(0.028, s * BX + 0.022, HY + BY + 0.04, bz + 0.016)),
        ...[-1, 1].map((s) => sphere(0.013, s * BX - 0.022, HY + BY - 0.035, bz + 0.014)),
      ]),
      slot: "white", joints: N, caster: false, show: (l) => l.eyes === 1, face: eyesOpen, local: blinkAt(HY + BY),
    },
    // Cười tít ^ ^ / ngủ ‿ ‿ / mắt sao (mọi người, chỉ hiện theo động tác).
    {
      geo: both((s) => new THREE.TorusGeometry(0.048, 0.013, 5, 12, Math.PI).translate(s * EX, HY - 0.025, at(EX, -0.025, 0.004))),
      slot: "black", joints: N, caster: false, face: (f) => f === "happy",
    },
    {
      geo: both((s) => new THREE.TorusGeometry(0.045, 0.012, 5, 12, Math.PI).rotateZ(Math.PI).translate(s * EX, HY + 0.01, at(EX, 0.01, 0.004))),
      slot: "black", joints: N, caster: false, face: (f) => f === "sleep",
    },
    { geo: both((s) => star(s * EX, HY - 0.015, 0.07, at(EX, -0.015, 0.012))), slot: "star", joints: N, caster: false, face: (f) => f === "star" },
    // Lông mày (mọi người), nhướng lên khi ngạc nhiên. Mái tóc phủ xuống tới ngang trán nên lông mày vẽ NỔI trên tóc
    // (như anime, màu tóc sẫm hơn); đầu trọc thì nằm trên da.
    {
      geo: both((s) => brow(s).translate(s * EX, HY + 0.1, 0.352)),
      slot: "brow", joints: N, caster: false, show: (l) => l.hairStyle !== HAIR_BALD, local: browLift,
    },
    {
      geo: both((s) => brow(s).translate(s * EX, HY + 0.1, at(EX, 0.1, 0.006))),
      slot: "brow", joints: N, caster: false, show: (l) => l.hairStyle === HAIR_BALD, local: browLift,
    },
    // Má hồng.
    {
      geo: both((s) => new THREE.SphereGeometry(0.05, 10, 6).scale(1.35, 0.7, 0.25).rotateY(s * 0.66).translate(s * 0.225, HY - 0.1, at(0.225, -0.1, -0.004))),
      slot: "blush", joints: N, caster: false, show: (l) => l.blush === 1,
    },
    // Miệng theo kiểu: 0 cười (như trước), 1 cười mỉm, 2 mèo :3.
    { geo: mouth, slot: "mouth", joints: N, caster: false, show: (l) => l.mouth === 0, face: styleMouth },
    {
      geo: new THREE.TorusGeometry(0.028, 0.011, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, HY - 0.105, at(0, -0.105, 0.004)),
      slot: "mouth", joints: N, caster: false, show: (l) => l.mouth === 1, face: styleMouth,
    },
    {
      geo: both((s) => new THREE.TorusGeometry(0.022, 0.009, 6, 12, Math.PI).rotateZ(Math.PI).translate(s * 0.022, HY - 0.105, at(0.022, -0.105, 0.004))),
      slot: "mouth", joints: N, caster: false, show: (l) => l.mouth === 2, face: styleMouth,
    },
    // Cười tươi chữ D + lưỡi (kiểu 3, hoặc khi cười tít / nhảy múa).
    {
      geo: new THREE.SphereGeometry(0.048, 12, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.85, 0.35).translate(0, HY - 0.095, at(0, -0.095, -0.004)),
      slot: "mouth", joints: N, caster: false, face: openMouth,
    },
    { geo: sphere(0.02, 0, HY - 0.124, at(0, -0.124, -0.002), 1.3, 0.6, 0.35), slot: "tongue", joints: N, caster: false, face: openMouth },
    // Ngạc nhiên: miệng chữ O.
    { geo: sphere(0.045, 0, HY - 0.12, at(0, -0.12, -0.006), 0.85, 1.2, 0.3), slot: "mouth", joints: N, caster: false, face: (f) => f === "wow" },
  ];
}

/** Phụ kiện trên đầu: nơ, tai mèo (màu tóc, lòng tai hồng), kính. */
function accessoryParts(): PartDef[] {
  const N: Joint[] = ["neck"];
  const acc = (k: number) => (l: Look) => l.accessory === k;
  const wing = (s: 1 | -1) => new THREE.ConeGeometry(0.075, 0.15, 7).rotateZ(s * Math.PI / 2).translate(s * 0.075, 0, 0).scale(1, 1, 0.45);
  const ear = (s: 1 | -1, r: number, h: number, dz: number) =>
    new THREE.ConeGeometry(r, h, 8).scale(1, 1, 0.55).rotateZ(-s * 0.4).translate(s * 0.22, HY + 0.38, dz);
  return [
    {
      geo: merge([wing(1), wing(-1), sphere(0.04, 0, 0, 0, 1, 1, 0.8)]).scale(1.35, 1.35, 1.35).rotateZ(-0.35).translate(0.2, HY + 0.3, 0.12),
      slot: "bow", joints: N, show: acc(ACC_BOW), smooth: true,
    },
    { geo: merge([ear(1, 0.12, 0.24, -0.02), ear(-1, 0.12, 0.24, -0.02)]), slot: "ear", joints: N, show: acc(ACC_CAT_EARS), smooth: true },
    { geo: merge([ear(1, 0.068, 0.15, 0.03), ear(-1, 0.068, 0.15, 0.03)]).translate(0, -0.025, 0), slot: "earIn", joints: N, show: acc(ACC_CAT_EARS), caster: false },
    {
      geo: merge([
        ...[-1, 1].map((s) => new THREE.TorusGeometry(0.082, 0.012, 6, 18).translate(s * 0.125, HY - 0.015, 0.352)),
        new THREE.BoxGeometry(0.06, 0.014, 0.014).translate(0, HY - 0.005, 0.36),
        ...[-1, 1].map((s) => new THREE.BoxGeometry(0.012, 0.012, 0.3).translate(s * 0.205, HY - 0.005, 0.2)),
      ]),
      slot: "dark", joints: N, show: acc(ACC_GLASSES), caster: false,
    },
  ];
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
    ...faceParts(eye, mouth),
    ...accessoryParts(),
    ...hairGeometries().flatMap((geo, i): PartDef[] => geo ? [{ geo, slot: "hair", joints: ["neck"], show: (l: Look) => l.hairStyle === i, smooth: true }] : []),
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
  blush: 0xff9fb0, star: 0xffc83d, tongue: 0xff7a8a, bow: 0xff5d8f, earIn: 0xffb3c6,
};

/**
 * Màu từng nhóm bộ phận theo trang phục (cùng quy tắc với hình hộp): váy → chân trần, quần short → ống chân trần,
 * bộ đồ → quần cùng màu áo, vest / áo tu → tay áo dài (bắp tay, cẳng tay cùng màu áo), cà vạt = màu hoa văn.
 */
const _dk = new THREE.Color();
const darken = (hex: number, k: number) => _dk.setHex(hex).multiplyScalar(k).getHex();

export function chibiColors(l: Look): Record<Slot, number> {
  const skin = SKIN_COLORS[l.skin], top = CLOTH_COLORS[l.topColor];
  const bottom = l.topType === TOP_SET ? top : CLOTH_COLORS[l.bottomColor];
  const dress = l.topType === TOP_DRESS, shorts = l.bottomType === 1;
  const longSleeve = l.topType === TOP_SUIT || l.topType === TOP_ROBE;
  return {
    skin, top, bottom, seat: dress ? top : bottom, thigh: dress ? skin : bottom, shin: dress || shorts ? skin : bottom,
    forearm: longSleeve ? top : skin, upperArm: longSleeve ? top : skin, tie: CLOTH_COLORS[l.patternColor],
    shoes: SHOE_COLORS[l.shoeColor], hair: HAIR_COLORS[l.hairColor],
    // Lông mày: màu tóc sẫm đi (nổi trên mái tóc); đầu trọc: nâu sẫm.
    brow: l.hairStyle === HAIR_BALD ? 0x3a2a22 : darken(HAIR_COLORS[l.hairColor], 0.55),
    ear: HAIR_COLORS[l.hairColor], ...FIXED,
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
  /** Giữa hai bàn tay + hướng lên của thân trên theo slot (handAt). */
  private hands: Float32Array;
  private hv = new THREE.Vector3();
  private hv0 = new THREE.Vector3();
  private usedSlots = 0;

  constructor(private scene: THREE.Scene, private capacity: number) {
    this.hands = new Float32Array(capacity * 6);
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
    // Bước đi nảy nhẹ: co giãn theo trục đứng, giữ thể tích (bề ngang ngược lại).
    const wide = 1 / Math.sqrt(o.squash);
    this.content.scale.set(wide, o.squash, wide);
    j.body.rotation.set(o.pitch, 0, o.roll, "XYZ");
    j.neck.rotation.set(o.head, o.headYaw, 0, "YXZ");
    const arms = [j.shoulderL, j.shoulderR], elbows = [j.elbowL, j.elbowR];
    const hips = [j.hipL, j.hipR], knees = [j.kneeL, j.kneeR];
    for (let k = 0; k < 2; k++) {
      const arm = o.arm[k];
      arms[k].rotation.set(arm.x, arm.y, arm.z, "YZX");
      // Khuỷu: hơi cong tự nhiên, cong thêm khi giơ tay lên.
      elbows[k].rotation.x = -0.18 - 0.45 * Math.min(1, Math.max(0, -arm.x / 2.6)) - o.bend;
      hips[k].rotation.set(o.leg[k].x, 0, o.leg[k].z, "ZXY"); // dang / bắt chéo chân rồi mới đá trước / sau
      knees[k].rotation.x = o.leg[k].knee;
    }
    this.root.updateMatrixWorld(true);
    // Bàn tay (khối cầu ở (0, −0.19, 0.01) của khuỷu): giữa hai tay, cho handAt.
    const hv = this.hv.set(0, -0.19, 0.01).applyMatrix4(j.elbowL.matrixWorld);
    hv.add(this.hv0.set(0, -0.19, 0.01).applyMatrix4(j.elbowR.matrixWorld)).multiplyScalar(0.5);
    const h = this.hands, hi = a.slot * 6;
    h[hi] = hv.x; h[hi + 1] = hv.y; h[hi + 2] = hv.z;
    hv.setFromMatrixColumn(j.body.matrixWorld, 1).normalize();
    h[hi + 3] = hv.x; h[hi + 4] = hv.y; h[hi + 5] = hv.z;
    this.ground.position.set(a.x, gy, a.z);
    this.ground.rotation.set(0, a.yaw, 0);
    this.ground.scale.copy(this.root.scale);
    this.ground.updateMatrixWorld(true);
    const face = faceFor(a.pose, a.emote);
    const blink = face === "normal" || face === "wow" ? blinkScale(performance.now() / 1000, a.slot) : 1;
    for (const p of this.parts) {
      const b = this.base(p, a.slot);
      if (b === undefined) continue;
      const off = p.face !== undefined && !p.face(face, a.look);
      const local = off ? null : p.local?.(face, blink) ?? null;
      for (let k = 0; k < p.joints.length; k++) {
        const mw = j[p.joints[k]].matrixWorld;
        p.mesh.setMatrixAt(b * p.joints.length + k, off ? ZERO : local ? this.m.multiplyMatrices(mw, local) : mw);
      }
    }
    // Bóng tròn dưới chân: nằm thì kéo dài theo thân, nhảy thì thu nhỏ.
    this.m.makeRotationY(a.yaw + o.spin).scale(this.s.set(o.shadow, 1, o.shadow * (o.lie ? 2.2 : 1))).setPosition(a.x, gy, a.z);
    this.shadow.setMatrixAt(a.slot, this.m);
  }

  handAt(slot: number, pos: THREE.Vector3, up: THREE.Vector3): THREE.Vector3 {
    const h = this.hands, i = slot * 6;
    up.set(h[i + 3], h[i + 4], h[i + 5]);
    return pos.set(h[i], h[i + 1], h[i + 2]);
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
