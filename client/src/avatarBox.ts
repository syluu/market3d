import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BAG_BACKPACK, BAG_CHEST, BAG_CROSS, BAG_SUITCASE, CLOTH_COLORS, HAIR_BALD, HAIR_COLORS, HAIR_STYLES, POSE_KNEEL, SHOE_COLORS, SKIN_COLORS, TOP_DRESS, TOP_ROBE, TOP_SET, TOP_SUIT,
} from "../../shared/config.ts";
import type { BodyPose } from "./emotePose.ts";
import type { Avatar } from "./avatars.ts";
import { disposeMeshes, growScale, type AvatarRenderer } from "./avatarRenderer.ts";
import { setPattern, withPattern, withPatternAttrs } from "./avatarPattern.ts";

/**
 * Nhân vật hình hộp low-poly: ~20 InstancedMesh dùng chung cho mọi người.
 *  - Màu da/tóc/áo/quần/giày: màu riêng từng instance (instanceColor) → miễn phí.
 *  - Quần dài/ngắn: chân tách thành đùi + ống chân; quần short = ống chân tô màu da.
 *  - Váy / áo tu / cổ vest + cà vạt: mỗi thứ 1 InstancedMesh; người không mặc thì ma trận = 0 (không vẽ).
 *  - Bộ đồ: quần cùng màu và hoa văn với áo (đùi, ống chân dùng vật liệu hoa văn, người khác hoa văn = 0).
 *  - Túi (đeo chéo / đeo ngực / ba lô / vali kéo): mỗi kiểu 1 InstancedMesh, người không mang kiểu đó ma trận = 0.
 *  - Kiểu tóc: mỗi kiểu 1 InstancedMesh; mỗi người chỉ hiện ở mesh kiểu của mình; đầu trọc không có mesh tóc.
 */

/** Tam giác / đa giác phẳng hướng ra trước (+z) ở độ sâu z, từ các điểm (x, y). */
const flatShape = (pts: [number, number][], z: number) =>
  new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 0, z);

/** Hông (gốc chân), đầu gối (chiều dài đùi), cổ và vai trong toạ độ local, khớp geometry bên dưới. */
const HIP_Y = 0.7;
const THIGH_LEN = 0.32;
const NECK_Y = 1.3;
const SHOULDER_Y = 1.22;
/** Nằm: xoay quanh điểm giữa người (theo chiều cao) để nằm đúng chỗ đang đứng. */
const LIE_CENTER = 0.95;
/** Quỳ gối: ống chân hình hộp dày hơn chibi → hạ thêm cho đầu gối chạm đất. */
const KNEEL_EXTRA = 0.05;

interface Part { mesh: THREE.InstancedMesh; perAvatar: number }

const _m = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _rot = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _headM = new THREE.Matrix4();
const _knee = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, "YZX");
const _c = new THREE.Color();
const _scale = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _hand0 = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Mesh tóc theo chỉ số HAIR_STYLES; null = đầu trọc (không có mesh). */
function hairGeometries(): (THREE.BufferGeometry | null)[] {
  const cap = () => {
    const g = new THREE.SphereGeometry(0.335, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
    g.translate(0, 1.6, -0.03);
    return g;
  };
  const long = mergeGeometries([cap(), new THREE.BoxGeometry(0.62, 0.62, 0.14).translate(0, 1.36, -0.22)])!;
  const bun = mergeGeometries([cap(), new THREE.SphereGeometry(0.15, 8, 6).translate(0, 1.95, -0.12)])!;
  const curly = new THREE.IcosahedronGeometry(0.39, 1).scale(1, 0.86, 0.9).translate(0, 1.72, -0.1);
  const buzz = new THREE.SphereGeometry(0.318, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, 1.58, -0.02);
  const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
    new THREE.IcosahedronGeometry(r, 0).scale(sx, sy, sz).translate(x, y, z);
  // Đuôi gà: chun buộc cao sau đầu, đuôi rủ xuống gáy.
  const ponytail = merge([cap(), ball(0.07, 0, 1.78, -0.31), new THREE.BoxGeometry(0.16, 0.42, 0.13).translate(0, 1.5, -0.4)]);
  // Tết đuôi sam: chuỗi múi so le nhỏ dần xuống giữa lưng.
  const braid = merge([cap(), ...Array.from({ length: 5 }, (_, i) => ball(0.08 - i * 0.006, (i % 2 ? 1 : -1) * 0.02, 1.52 - i * 0.12, -0.36, 1, 1.2, 0.9))]);
  // Undercut: hai bên cắt sát, đỉnh dày hất ra trước.
  const undercut = merge([
    new THREE.SphereGeometry(0.322, 9, 3, 0, Math.PI * 2, 0, Math.PI * 0.28).translate(0, 1.58, -0.02),
    ball(0.25, 0, 1.79, 0.03, 1.05, 0.5, 1.2),
  ]);
  // Mào gà: đầu cắt sát + hàng gai nhọn dọc giữa đỉnh đầu.
  const crest: THREE.BufferGeometry[] = [buzz.clone()];
  for (let i = 0; i < 5; i++) {
    const a = 0.55 - i * 0.4, n = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
    crest.push(new THREE.ConeGeometry(0.07, 0.22, 4).translate(0, 0.11, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n))
      .translate(n.x * 0.28, 1.56 + n.y * 0.28, n.z * 0.28));
  }
  const mohawk = merge(crest);
  // Hói: vành lọn tóc quanh hai bên và sau gáy (chừa mặt), đỉnh đầu trống.
  const balding = merge(Array.from({ length: 7 }, (_, k) => {
    const ang = Math.PI * (0.5 + k / 6); // từ bên này vòng qua sau gáy sang bên kia
    return ball(0.1, Math.sin(ang) * 0.29, 1.6, Math.cos(ang) * 0.29, 1, 1.3, 1);
  }));
  // Xoăn dài: kiểu "Xù" + các lọn tròn phủ sau gáy xuống vai.
  const longCurly = merge([curly.clone(), ...[0, 1].flatMap((row) => Array.from({ length: 5 }, (_, k) => {
    const ang = Math.PI * (0.45 + (k + row * 0.5) * 0.25);
    return ball(0.12, Math.sin(ang) * 0.32, 1.45 - row * 0.15, Math.cos(ang) * 0.32);
  }))]);
  const list = [cap(), long, bun, curly, buzz, null, ponytail, braid, undercut, mohawk, balding, longCurly];
  if (list.length !== HAIR_STYLES.length || list[HAIR_BALD] !== null) throw new Error("Số geometry tóc không khớp HAIR_STYLES");
  return list;
}

export class BoxRenderer implements AvatarRenderer {
  private parts: Part[] = [];
  private torso: Part; private skirt: Part; private robe: Part; private shirt: Part; private tie: Part;
  private head: Part; private eyes: Part;
  private hair: (Part | undefined)[]; private sleeves: Part; private forearms: Part;
  private thighs: Part; private shins: Part; private shoes: Part;
  private bag: Part; private chestBag: Part; private backpack: Part; private suitcase: Part; private shadow: Part;
  /** Kiểu tóc đang vẽ của từng slot (để xóa ở mesh kiểu cũ khi đổi). */
  private hairOf = new Map<number, number>();

  constructor(private scene: THREE.Scene, private capacity: number) {
    this.hands = new Float32Array(capacity * 6);
    const flat = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
    const pattern = (side: THREE.Side = THREE.FrontSide) =>
      withPattern(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side }), "pattern-lambert-flat");
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, perAvatar = 1, colored = false, caster = true): Part => {
      const mesh = new THREE.InstancedMesh(geo, mat, capacity * perAvatar);
      mesh.count = 0;
      mesh.frustumCulled = false; // bounding sphere thay đổi liên tục; tự quản lý ẩn/hiện
      mesh.castShadow = caster;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Mặc định là ma trận đơn vị → slot chưa dùng (vd. kiểu tóc khác) sẽ hiện ở gốc tọa độ. Đặt về 0.
      for (let i = 0; i < capacity * perAvatar; i++) mesh.setMatrixAt(i, ZERO);
      if (colored) mesh.setColorAt(0, _c.setHex(0xffffff)); // tạo instanceColor trước lần render đầu
      scene.add(mesh);
      const p = { mesh, perAvatar };
      this.parts.push(p);
      return p;
    };

    const torsoGeo = withPatternAttrs(new THREE.BoxGeometry(0.5, 0.56, 0.32).translate(0, 0.98, 0), capacity);
    const skirtGeo = withPatternAttrs(new THREE.CylinderGeometry(0.27, 0.44, 0.5, 10, 1, true).translate(0, 0.55, 0), capacity);
    const headGeo = new THREE.IcosahedronGeometry(0.31, 1).translate(0, 1.56, 0);
    const eyesGeo = mergeGeometries([
      new THREE.BoxGeometry(0.06, 0.08, 0.03).translate(-0.1, 1.58, 0.295),
      new THREE.BoxGeometry(0.06, 0.08, 0.03).translate(0.1, 1.58, 0.295),
    ])!;
    const sleeveGeo = new THREE.BoxGeometry(0.15, 0.22, 0.16).translate(0, -0.09, 0);
    const forearmGeo = new THREE.BoxGeometry(0.12, 0.3, 0.13).translate(0, -0.33, 0);
    const thighGeo = withPatternAttrs(new THREE.BoxGeometry(0.19, 0.32, 0.2).translate(0, -0.16, 0), capacity * 2);
    const shinGeo = withPatternAttrs(new THREE.BoxGeometry(0.17, 0.28, 0.18).translate(0, -0.46, 0), capacity * 2);
    const robeGeo = withPatternAttrs(new THREE.CylinderGeometry(0.28, 0.4, 0.68, 10, 1, true).translate(0, 0.4, 0), capacity);
    const shirtGeo = flatShape([[-0.1, 1.24], [0.1, 1.24], [0, 0.96]], 0.162);
    const tieGeo = flatShape([[0, 1.23], [0.03, 1.19], [0.036, 1.0], [0, 0.95], [-0.036, 1.0], [-0.03, 1.19]], 0.165);
    const shoeGeo = new THREE.BoxGeometry(0.2, 0.1, 0.3).translate(0, -0.65, 0.04);
    const bagGeo = new THREE.BoxGeometry(0.3, 0.24, 0.12).translate(0.2, 0.78, 0.17);
    const chestGeo = new THREE.BoxGeometry(0.26, 0.14, 0.08).rotateZ(-0.45).translate(-0.07, 1.06, 0.19);
    const packGeo = mergeGeometries([
      new THREE.BoxGeometry(0.42, 0.46, 0.2).translate(0, 0.98, -0.26),
      new THREE.BoxGeometry(0.28, 0.18, 0.07).translate(0, 0.86, -0.39),
    ])!;
    // Vali kéo đứng cạnh tay phải (−x), cần kéo cao tới tay.
    const caseGeo = mergeGeometries([
      new THREE.BoxGeometry(0.36, 0.5, 0.24).translate(-0.58, 0.33, 0.02),
      new THREE.BoxGeometry(0.03, 0.26, 0.03).translate(-0.5, 0.71, -0.06),
      new THREE.BoxGeometry(0.03, 0.26, 0.03).translate(-0.66, 0.71, -0.06),
      new THREE.BoxGeometry(0.2, 0.04, 0.04).translate(-0.58, 0.84, -0.06),
    ])!;
    const shadowGeo = new THREE.CircleGeometry(0.45, 14).rotateX(-Math.PI / 2).translate(0, 0.015, 0);

    this.torso = make(torsoGeo, pattern(), 1, true);
    this.skirt = make(skirtGeo, pattern(THREE.DoubleSide), 1, true);
    this.robe = make(robeGeo, pattern(THREE.DoubleSide), 1, true);
    this.shirt = make(shirtGeo, flat(0xf6f6f2), 1, false, false);
    this.tie = make(tieGeo, flat(0xffffff), 1, true, false);
    this.head = make(headGeo, flat(0xffffff), 1, true);
    this.eyes = make(eyesGeo, new THREE.MeshBasicMaterial({ color: 0x2a2420 }), 1, false, false);
    this.hair = hairGeometries().map((g) => (g ? make(g, flat(0xffffff), 1, true) : undefined));
    this.sleeves = make(sleeveGeo, flat(0xffffff), 2, true);
    this.forearms = make(forearmGeo, flat(0xffffff), 2, true);
    this.thighs = make(thighGeo, pattern(), 2, true);
    this.shins = make(shinGeo, pattern(), 2, true);
    this.shoes = make(shoeGeo, flat(0xffffff), 2, true);
    this.bag = make(bagGeo, flat(0x6b4a2f));
    this.chestBag = make(chestGeo, flat(0x3a3f47));
    this.backpack = make(packGeo, flat(0xd0503f));
    this.suitcase = make(caseGeo, flat(0x2f9fb5));
    this.shadow = make(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }), 1, false, false);
  }

  get drawCalls() { return this.parts.length; }

  setUsed(n: number) { for (const p of this.parts) p.mesh.count = n * p.perAvatar; }

  applyLook(a: Avatar) {
    const L = a.look;
    const prevHair = this.hairOf.get(a.slot);
    if (prevHair !== undefined && prevHair !== L.hairStyle) this.hair[prevHair]?.mesh.setMatrixAt(a.slot, ZERO);
    this.hairOf.set(a.slot, L.hairStyle);
    const skin = SKIN_COLORS[L.skin];
    const top = CLOTH_COLORS[L.topColor];
    const set = L.topType === TOP_SET;
    const bottom = set ? top : CLOTH_COLORS[L.bottomColor];
    const dress = L.topType === TOP_DRESS;
    const shorts = L.bottomType === 1;
    const longSleeve = L.topType === TOP_SUIT || L.topType === TOP_ROBE;

    this.color(this.torso, a.slot, 0, top);
    this.color(this.skirt, a.slot, 0, top);
    this.color(this.robe, a.slot, 0, top);
    this.color(this.tie, a.slot, 0, CLOTH_COLORS[L.patternColor]);
    this.color(this.head, a.slot, 0, skin);
    const hair = this.hair[L.hairStyle];
    if (hair) this.color(hair, a.slot, 0, HAIR_COLORS[L.hairColor]);
    _c.setHex(CLOTH_COLORS[L.patternColor]);
    for (const p of [this.torso, this.skirt, this.robe]) setPattern(p.mesh.geometry, a.slot, L.pattern, _c);
    for (let k = 0; k < 2; k++) {
      this.color(this.sleeves, a.slot, k, top);
      this.color(this.forearms, a.slot, k, longSleeve ? top : skin);
      this.color(this.thighs, a.slot, k, dress ? skin : bottom);
      this.color(this.shins, a.slot, k, dress || shorts ? skin : bottom);
      this.color(this.shoes, a.slot, k, SHOE_COLORS[L.shoeColor]);
      // Bộ đồ: quần cùng hoa văn với áo (phần chân trần thì không).
      setPattern(this.thighs.mesh.geometry, a.slot * 2 + k, set ? L.pattern : 0, _c);
      setPattern(this.shins.mesh.geometry, a.slot * 2 + k, set && !shorts ? L.pattern : 0, _c);
    }
  }

  /** Giữa hai bàn tay + hướng lên của thân trên theo slot (handAt). */
  private hands: Float32Array;

  handAt(slot: number, pos: THREE.Vector3, up: THREE.Vector3): THREE.Vector3 {
    const h = this.hands, i = slot * 6;
    up.set(h[i + 3], h[i + 4], h[i + 5]);
    return pos.set(h[i], h[i + 1], h[i + 2]);
  }

  write(a: Avatar, o: BodyPose, gy: number) {
    const top = a.look.topType;

    // Gốc: vị trí + hướng (+ "mọc lên" khi mới vào tầm nhìn); nằm thì xoay ngửa quanh giữa người.
    _root.makeRotationY(a.yaw + o.spin);
    if (a.grow < 1) { const g = growScale(a.grow); _root.scale(_scale.set(g, g, g)); }
    _root.setPosition(a.x, o.y + gy - (a.pose === POSE_KNEEL ? KNEEL_EXTRA : 0), a.z);
    if (o.lie) _root.multiply(_rot.makeRotationX(-Math.PI / 2)).multiply(_rot.makeTranslation(0, -LIE_CENTER, 0));
    // Thân trên cúi / nghiêng quanh hông, đầu cúi / quay quanh cổ.
    _body.copy(_root);
    if (o.pitch || o.roll) {
      _m.makeRotationFromEuler(_euler.set(o.pitch, 0, o.roll, "XYZ"));
      _body.multiply(_rot.makeTranslation(0, HIP_Y, 0)).multiply(_m).multiply(_rot.makeTranslation(0, -HIP_Y, 0));
    }
    _headM.copy(_body);
    if (o.head || o.headYaw) {
      _m.makeRotationFromEuler(_euler.set(o.head, o.headYaw, 0, "YXZ"));
      _headM.multiply(_rot.makeTranslation(0, NECK_Y, 0)).multiply(_m).multiply(_rot.makeTranslation(0, -NECK_Y, 0));
    }

    this.torso.mesh.setMatrixAt(a.slot, _body);
    const bag = a.look.bag;
    this.bag.mesh.setMatrixAt(a.slot, bag === BAG_CROSS ? _body : ZERO);
    this.chestBag.mesh.setMatrixAt(a.slot, bag === BAG_CHEST ? _body : ZERO);
    this.backpack.mesh.setMatrixAt(a.slot, bag === BAG_BACKPACK ? _body : ZERO);
    if (bag === BAG_SUITCASE) {
      // Vali đứng trên mặt đất: chỉ theo vị trí và hướng nhìn (không ngồi / nằm / xoay theo người).
      _m.makeRotationY(a.yaw);
      if (a.grow < 1) { const g = growScale(a.grow); _m.scale(_scale.set(g, g, g)); }
      this.suitcase.mesh.setMatrixAt(a.slot, _m.setPosition(a.x, gy, a.z));
    } else this.suitcase.mesh.setMatrixAt(a.slot, ZERO);
    this.shirt.mesh.setMatrixAt(a.slot, top === TOP_SUIT ? _body : ZERO);
    this.tie.mesh.setMatrixAt(a.slot, top === TOP_SUIT ? _body : ZERO);
    this.head.mesh.setMatrixAt(a.slot, _headM);
    this.eyes.mesh.setMatrixAt(a.slot, _headM);
    this.hair[a.look.hairStyle]?.mesh.setMatrixAt(a.slot, _headM);
    this.skirt.mesh.setMatrixAt(a.slot, top === TOP_DRESS ? _root : ZERO);
    this.robe.mesh.setMatrixAt(a.slot, top === TOP_ROBE ? _root : ZERO);

    // Bóng: nằm thì kéo dài theo thân, nhảy thì thu nhỏ.
    _m.makeRotationY(a.yaw + o.spin).scale(_scale.set(o.shadow, 1, o.shadow * (o.lie ? 2.2 : 1))).setPosition(a.x, gy, a.z);
    this.shadow.mesh.setMatrixAt(a.slot, _m);

    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      const i = a.slot * 2 + k;
      // Chân: đùi xoay quanh hông; ống chân + giày gập thêm ở đầu gối.
      const leg = o.leg[k];
      _local.makeTranslation(sgn * 0.12, HIP_Y, 0).multiply(_rot.makeRotationFromEuler(_euler.set(leg.x, 0, leg.z, "ZXY")));
      _m.multiplyMatrices(_root, _local);
      this.thighs.mesh.setMatrixAt(i, _m);
      if (leg.knee) {
        // Geometry ống chân/giày tính từ hông: dời về đầu gối, gập, rồi dời lại.
        _knee.makeTranslation(0, -THIGH_LEN, 0).multiply(_rot.makeRotationX(leg.knee)).multiply(_local.makeTranslation(0, THIGH_LEN, 0));
        _m.multiply(_knee);
      }
      this.shins.mesh.setMatrixAt(i, _m);
      this.shoes.mesh.setMatrixAt(i, _m);
      // Tay: xoay quanh vai, theo thân trên.
      const arm = o.arm[k];
      _local.makeRotationFromEuler(_euler.set(arm.x, arm.y, arm.z, "YZX")).setPosition(sgn * 0.33, SHOULDER_Y, 0);
      _m.multiplyMatrices(_body, _local);
      this.sleeves.mesh.setMatrixAt(i, _m);
      this.forearms.mesh.setMatrixAt(i, _m);
      _hand.set(0, -0.46, 0.02).applyMatrix4(_m);
      if (k === 0) _hand0.copy(_hand); else _hand.add(_hand0).multiplyScalar(0.5);
    }
    const h = this.hands, j = a.slot * 6;
    h[j] = _hand.x; h[j + 1] = _hand.y; h[j + 2] = _hand.z;
    _hand.setFromMatrixColumn(_body, 1).normalize();
    h[j + 3] = _hand.x; h[j + 4] = _hand.y; h[j + 5] = _hand.z;
  }

  hide(a: Avatar) {
    for (const p of this.parts) for (let k = 0; k < p.perAvatar; k++) p.mesh.setMatrixAt(a.slot * p.perAvatar + k, ZERO);
  }

  release(a: Avatar) {
    this.hide(a);
    this.hairOf.delete(a.slot);
  }

  /** Chỉ upload phần buffer đang dùng thay vì cả capacity. */
  markDirty() {
    for (const p of this.parts) {
      const attr = p.mesh.instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, p.mesh.count * 16);
      attr.needsUpdate = true;
    }
  }

  dispose() { disposeMeshes(this.scene, this.parts.map((p) => p.mesh)); }

  private color(p: Part, slot: number, k: number, hex: number) {
    p.mesh.setColorAt(slot * p.perAvatar + k, _c.setHex(hex));
    p.mesh.instanceColor!.needsUpdate = true;
  }
}
