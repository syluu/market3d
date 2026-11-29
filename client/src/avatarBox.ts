import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CLOTH_COLORS, HAIR_COLORS, HAIR_STYLES, SHOE_COLORS, SKIN_COLORS } from "../../shared/config.ts";
import type { BodyPose } from "./emotePose.ts";
import type { Avatar } from "./avatars.ts";
import { disposeMeshes, growScale, type AvatarRenderer } from "./avatarRenderer.ts";
import { setPattern, withPattern, withPatternAttrs } from "./avatarPattern.ts";

/**
 * Nhân vật hình hộp low-poly: ~17 InstancedMesh dùng chung cho mọi người.
 *  - Màu da/tóc/áo/quần/giày: màu riêng từng instance (instanceColor) → miễn phí.
 *  - Quần dài/ngắn: chân tách thành đùi + ống chân; quần short = ống chân tô màu da.
 *  - Váy: 1 InstancedMesh "váy"; người không mặc váy thì ma trận = 0 (không vẽ).
 *  - Kiểu tóc: mỗi kiểu 1 InstancedMesh; mỗi người chỉ hiện ở mesh kiểu của mình.
 */

/** Hông (gốc chân), đầu gối (chiều dài đùi), cổ và vai trong toạ độ local, khớp geometry bên dưới. */
const HIP_Y = 0.7;
const THIGH_LEN = 0.32;
const NECK_Y = 1.3;
const SHOULDER_Y = 1.22;
/** Nằm: xoay quanh điểm giữa người (theo chiều cao) để nằm đúng chỗ đang đứng. */
const LIE_CENTER = 0.95;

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
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function hairGeometries(): THREE.BufferGeometry[] {
  const cap = () => {
    const g = new THREE.SphereGeometry(0.335, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
    g.translate(0, 1.6, -0.03);
    return g;
  };
  const long = mergeGeometries([cap(), new THREE.BoxGeometry(0.62, 0.62, 0.14).translate(0, 1.36, -0.22)])!;
  const bun = mergeGeometries([cap(), new THREE.SphereGeometry(0.15, 8, 6).translate(0, 1.95, -0.12)])!;
  const curly = new THREE.IcosahedronGeometry(0.39, 1).scale(1, 0.86, 0.9).translate(0, 1.72, -0.1);
  const buzz = new THREE.SphereGeometry(0.318, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, 1.58, -0.02);
  const list = [cap(), long, bun, curly, buzz];
  if (list.length !== HAIR_STYLES.length) throw new Error("Số geometry tóc không khớp HAIR_STYLES");
  return list;
}

export class BoxRenderer implements AvatarRenderer {
  private parts: Part[] = [];
  private torso: Part; private skirt: Part; private head: Part; private eyes: Part;
  private hair: Part[]; private sleeves: Part; private forearms: Part;
  private thighs: Part; private shins: Part; private shoes: Part;
  private bag: Part; private shadow: Part;
  /** Kiểu tóc đang vẽ của từng slot (để xoá ở mesh kiểu cũ khi đổi). */
  private hairOf = new Map<number, number>();

  constructor(private scene: THREE.Scene, private capacity: number) {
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
    const thighGeo = new THREE.BoxGeometry(0.19, 0.32, 0.2).translate(0, -0.16, 0);
    const shinGeo = new THREE.BoxGeometry(0.17, 0.28, 0.18).translate(0, -0.46, 0);
    const shoeGeo = new THREE.BoxGeometry(0.2, 0.1, 0.3).translate(0, -0.65, 0.04);
    const bagGeo = new THREE.BoxGeometry(0.3, 0.24, 0.12).translate(0.2, 0.78, 0.17);
    const shadowGeo = new THREE.CircleGeometry(0.45, 14).rotateX(-Math.PI / 2).translate(0, 0.015, 0);

    this.torso = make(torsoGeo, pattern(), 1, true);
    this.skirt = make(skirtGeo, pattern(THREE.DoubleSide), 1, true);
    this.head = make(headGeo, flat(0xffffff), 1, true);
    this.eyes = make(eyesGeo, new THREE.MeshBasicMaterial({ color: 0x2a2420 }), 1, false, false);
    this.hair = hairGeometries().map((g) => make(g, flat(0xffffff), 1, true));
    this.sleeves = make(sleeveGeo, flat(0xffffff), 2, true);
    this.forearms = make(forearmGeo, flat(0xffffff), 2, true);
    this.thighs = make(thighGeo, flat(0xffffff), 2, true);
    this.shins = make(shinGeo, flat(0xffffff), 2, true);
    this.shoes = make(shoeGeo, flat(0xffffff), 2, true);
    this.bag = make(bagGeo, flat(0x6b4a2f));
    this.shadow = make(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }), 1, false, false);
  }

  get drawCalls() { return this.parts.length; }

  setUsed(n: number) { for (const p of this.parts) p.mesh.count = n * p.perAvatar; }

  applyLook(a: Avatar) {
    const L = a.look;
    const prevHair = this.hairOf.get(a.slot);
    if (prevHair !== undefined && prevHair !== L.hairStyle) this.hair[prevHair].mesh.setMatrixAt(a.slot, ZERO);
    this.hairOf.set(a.slot, L.hairStyle);
    const skin = SKIN_COLORS[L.skin];
    const top = CLOTH_COLORS[L.topColor];
    const bottom = CLOTH_COLORS[L.bottomColor];
    const dress = L.topType === 1;
    const shorts = L.bottomType === 1;

    this.color(this.torso, a.slot, 0, top);
    this.color(this.skirt, a.slot, 0, top);
    this.color(this.head, a.slot, 0, skin);
    this.color(this.hair[L.hairStyle], a.slot, 0, HAIR_COLORS[L.hairColor]);
    for (let k = 0; k < 2; k++) {
      this.color(this.sleeves, a.slot, k, top);
      this.color(this.forearms, a.slot, k, skin);
      this.color(this.thighs, a.slot, k, dress ? skin : bottom);
      this.color(this.shins, a.slot, k, dress || shorts ? skin : bottom);
      this.color(this.shoes, a.slot, k, SHOE_COLORS[L.shoeColor]);
    }
    _c.setHex(CLOTH_COLORS[L.patternColor]);
    for (const p of [this.torso, this.skirt]) setPattern(p.mesh.geometry, a.slot, L.pattern, _c);
  }

  write(a: Avatar, o: BodyPose, gy: number) {
    const dress = a.look.topType === 1;

    // Gốc: vị trí + hướng (+ "mọc lên" khi mới vào tầm nhìn); nằm thì xoay ngửa quanh giữa người.
    _root.makeRotationY(a.yaw + o.spin);
    if (a.grow < 1) { const g = growScale(a.grow); _root.scale(_scale.set(g, g, g)); }
    _root.setPosition(a.x, o.y + gy, a.z);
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
    this.bag.mesh.setMatrixAt(a.slot, _body);
    for (const p of [this.head, this.eyes, this.hair[a.look.hairStyle]]) p.mesh.setMatrixAt(a.slot, _headM);
    this.skirt.mesh.setMatrixAt(a.slot, dress ? _root : ZERO);

    // Bóng: nằm thì kéo dài theo thân, nhảy thì thu nhỏ.
    _m.makeRotationY(a.yaw + o.spin).scale(_scale.set(o.shadow, 1, o.shadow * (o.lie ? 2.2 : 1))).setPosition(a.x, gy, a.z);
    this.shadow.mesh.setMatrixAt(a.slot, _m);

    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      const i = a.slot * 2 + k;
      // Chân: đùi xoay quanh hông; ống chân + giày gập thêm ở đầu gối.
      const leg = o.leg[k];
      _local.makeTranslation(sgn * 0.12, HIP_Y, 0).multiply(_rot.makeRotationX(leg.x));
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
    }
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
