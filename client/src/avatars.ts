import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  CLOTH_COLORS, HAIR_COLORS, HAIR_STYLES, POSE_SIT, POSE_STAND, SHOE_COLORS, SKIN_COLORS, WALK_SPEED, type Look,
} from "../../shared/config.ts";
import { DANCE_BPM, emoteById } from "../../shared/emotes.ts";
import { bodyPose, newBodyPose } from "./emotePose.ts";

/**
 * Toàn bộ nhân vật được vẽ bằng một số InstancedMesh CỐ ĐỊNH (~17), không phụ thuộc số người.
 *
 * Tùy biến trang phục mà không tốn thêm draw call:
 *  - Màu da/tóc/áo/quần/giày: màu riêng từng instance (instanceColor) → miễn phí.
 *  - Quần dài/ngắn: chân tách thành đùi + ống chân; quần short = ống chân tô màu da.
 *  - Váy: 1 InstancedMesh "váy"; người không mặc váy thì ma trận = 0 (không vẽ).
 *  - Kiểu tóc: mỗi kiểu 1 InstancedMesh; mỗi người chỉ hiện ở mesh kiểu của mình.
 *  - Hoa văn (sọc, chấm bi, caro, hoa): vẽ bằng shader từ UV, KHÔNG cần texture;
 *    chỉ số hoa văn + màu hoa văn là thuộc tính instance.
 *
 * Người ở xa (> FAR_DIST) chỉ cập nhật ma trận mỗi STAGGER khung hình và không vung tay chân;
 * quá HIDE_DIST thì ẩn (đã chìm trong sương mù).
 * Tư thế (ngồi ghế, ngồi bệt, nằm) và động tác (vẫy, nhảy…) chỉ đổi ma trận các phần, không thêm mesh:
 * góc khớp tính trong emotePose.ts.
 */

/** MAX_CLIENTS (250, khi tắt AOI) + người ngồi tĩnh ở các sạp vắng. */
const CAPACITY = 400;
/** Hông (gốc chân), đầu gối (chiều dài đùi), cổ và vai trong toạ độ local, khớp geometry bên dưới. */
const HIP_Y = 0.7;
const THIGH_LEN = 0.32;
const NECK_Y = 1.3;
const SHOULDER_Y = 1.22;
/** Nằm: xoay quanh điểm giữa người (theo chiều cao) để nằm đúng chỗ đang đứng. */
const LIE_CENTER = 0.95;
/** Đi nhanh hơn chừng này (m/s) thì động tác ngắn dừng lại. */
const EMOTE_CANCEL_SPEED = 0.5;
const FAR_DIST = 32;
const HIDE_DIST = 105;
const STAGGER = 3;

interface Part {
  mesh: THREE.InstancedMesh;
  perAvatar: number;
}

export interface Avatar {
  slot: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  phase: number;
  look: Look;
  /** 0→1: hiệu ứng "mọc lên" khi người này vừa vào tầm nhìn (AOI), đỡ cảm giác hiện đột ngột */
  grow: number;
  /** khoảng cách tới camera target, cập nhật mỗi khung hình */
  dist: number;
  initialized: boolean;
  /** POSE_STAND / POSE_SIT (ghế, hướng cố định) / POSE_GROUND / POSE_LIE. */
  pose: number;
  /** Động tác ngắn đang diễn (0 = không) và số giây đã diễn. */
  emote: number;
  emoteT: number;
  /** Mốc nhịp nhảy (giờ server, ms) = Player.dance; cùng mốc thì nhảy cùng phách. */
  danceAt: number;
}

const _m = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _rot = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _headM = new THREE.Matrix4();
const _knee = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, "YZX");
const _pose = newBodyPose();
const _c = new THREE.Color();
const _scale = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------- Vật liệu có hoa văn (shader patch cho MeshLambertMaterial) ----------

function patternMaterial(side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
attribute float aPat;
attribute vec3 aPatColor;
attribute vec2 pUv;
varying float vPat;
varying vec3 vPatColor;
varying vec2 vPUv;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vPat = aPat; vPatColor = aPatColor; vPUv = pUv;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
varying float vPat;
varying vec3 vPatColor;
varying vec2 vPUv;
float patMask(vec2 uv, float p) {
  if (p < 0.5) return 0.0;
  if (p < 1.5) return step(0.5, fract(uv.y * 5.0));                    // sọc
  vec2 g = fract(uv * 5.0) - 0.5;
  if (p < 2.5) return 1.0 - step(0.19, length(g));                      // chấm bi
  if (p < 3.5) { vec2 c = step(0.5, fract(uv * 4.0)); return abs(c.x - c.y) * 0.85; } // caro
  float a = atan(g.y, g.x);                                             // hoa 5 cánh
  return 1.0 - step(0.15 + 0.11 * cos(5.0 * a), length(g));
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vPatColor, patMask(vPUv, vPat));`);
  };
  m.customProgramCacheKey = () => "pattern-lambert";
  return m;
}

/** Thêm thuộc tính instance cho hoa văn vào geometry. */
function withPatternAttrs(geo: THREE.BufferGeometry) {
  geo.setAttribute("pUv", geo.attributes.uv);
  geo.setAttribute("aPat", new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1));
  geo.setAttribute("aPatColor", new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3));
  return geo;
}

// ---------- Geometry các kiểu tóc ----------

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

export class AvatarSystem {
  private free: number[] = [];
  private used = 0;
  private frame = 0;
  private parts: Part[] = [];
  private torso: Part; private skirt: Part; private head: Part; private eyes: Part;
  private hair: Part[]; private sleeves: Part; private forearms: Part;
  private thighs: Part; private shins: Part; private shoes: Part;
  private bag: Part; private shadow: Part;
  readonly all: Avatar[] = [];
  /** Độ cao mặt đất ở (x, z) — sàn / bậc sân khấu (shared/stage.ts groundHeight); null = mặt đất phẳng. */
  groundAt: ((x: number, z: number) => number) | null = null;
  /** Giờ server ước lượng (ms), main.ts đặt mỗi khung hình qua update(); nhịp nhảy tính từ đây. */
  private serverNow = 0;

  constructor(scene: THREE.Scene) {
    const flat = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, perAvatar = 1, colored = false): Part => {
      const mesh = new THREE.InstancedMesh(geo, mat, CAPACITY * perAvatar);
      mesh.count = 0;
      mesh.frustumCulled = false; // bounding sphere thay đổi liên tục; tự quản lý ẩn/hiện
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Mặc định là ma trận đơn vị → slot chưa dùng (vd. kiểu tóc khác) sẽ hiện ở gốc tọa độ. Đặt về 0.
      for (let i = 0; i < CAPACITY * perAvatar; i++) mesh.setMatrixAt(i, ZERO);
      if (colored) mesh.setColorAt(0, _c.setHex(0xffffff)); // tạo instanceColor trước lần render đầu
      scene.add(mesh);
      const p = { mesh, perAvatar };
      this.parts.push(p);
      return p;
    };

    const torsoGeo = withPatternAttrs(new THREE.BoxGeometry(0.5, 0.56, 0.32).translate(0, 0.98, 0));
    const skirtGeo = withPatternAttrs(new THREE.CylinderGeometry(0.27, 0.44, 0.5, 10, 1, true).translate(0, 0.55, 0));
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

    this.torso = make(torsoGeo, patternMaterial(), 1, true);
    this.skirt = make(skirtGeo, patternMaterial(THREE.DoubleSide), 1, true);
    this.head = make(headGeo, flat(0xffffff), 1, true);
    this.eyes = make(eyesGeo, new THREE.MeshBasicMaterial({ color: 0x2a2420 }));
    this.hair = hairGeometries().map((g) => make(g, flat(0xffffff), 1, true));
    this.sleeves = make(sleeveGeo, flat(0xffffff), 2, true);
    this.forearms = make(forearmGeo, flat(0xffffff), 2, true);
    this.thighs = make(thighGeo, flat(0xffffff), 2, true);
    this.shins = make(shinGeo, flat(0xffffff), 2, true);
    this.shoes = make(shoeGeo, flat(0xffffff), 2, true);
    this.bag = make(bagGeo, flat(0x6b4a2f));
    this.shadow = make(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
  }

  get drawCalls() { return this.parts.length; }

  hasRoom(): boolean { return this.free.length > 0 || this.used < CAPACITY; }

  /** Đổi tư thế; khi ngồi thì đứng yên và quay theo `yaw` (hướng ra lối đi). */
  setPose(a: Avatar, pose: number, yaw?: number) {
    a.pose = pose;
    if (pose !== POSE_STAND) a.emote = 0; // ngồi ghế / ngồi bệt / nằm: dừng động tác đang diễn
    if (pose === POSE_SIT) { a.speed = 0; if (yaw !== undefined) a.yaw = yaw; }
    this.writeAvatar(a, a.dist > FAR_DIST);
    this.markDirty();
  }

  /** Diễn động tác ngắn (vẫy, nhảy…); đang ngồi/nằm thì bỏ qua (người gọi tự đứng dậy trước), trừ động tác `seated` khi ngồi ghế. */
  playEmote(a: Avatar, id: number) {
    const e = emoteById(id);
    if (!e || !(a.pose === POSE_STAND || (a.pose === POSE_SIT && e.seated))) return;
    a.emote = id;
    a.emoteT = 0;
  }

  /** Đặt thẳng vị trí (ngồi xuống, đứng dậy, người ngồi tĩnh): không nội suy, không tính tốc độ. */
  place(a: Avatar, x: number, z: number) {
    a.x = x; a.z = z; a.speed = 0; a.initialized = true;
  }

  add(x: number, z: number, look: Look): Avatar {
    const slot = this.free.length ? this.free.pop()! : this.used++;
    if (slot >= CAPACITY) throw new Error("Vượt quá số nhân vật tối đa");
    const a: Avatar = { slot, x, z, yaw: 0, speed: 0, phase: Math.random() * 6, look: { ...look }, grow: 0, dist: 0, initialized: false, pose: POSE_STAND, emote: 0, emoteT: 0, danceAt: 0 };
    for (const p of this.parts) p.mesh.count = this.used * p.perAvatar;
    this.applyLook(a);
    this.all.push(a);
    return a;
  }

  setLook(a: Avatar, look: Look) {
    // Xóa slot ở mesh kiểu tóc cũ trước khi đổi.
    if (look.hairStyle !== a.look.hairStyle) this.hair[a.look.hairStyle].mesh.setMatrixAt(a.slot, ZERO);
    a.look = { ...look };
    this.applyLook(a);
    this.writeAvatar(a, a.dist > FAR_DIST);
    this.markDirty();
  }

  remove(a: Avatar) {
    this.writeZero(a);
    this.markDirty();
    this.free.push(a.slot);
    const i = this.all.indexOf(a);
    if (i >= 0) this.all.splice(i, 1);
  }

  /**
   * Cập nhật vị trí đích (đã nội suy) cho avatar; hàm tự suy ra hướng mặt và tốc độ.
   */
  moveTo(a: Avatar, x: number, z: number, dt: number) {
    if (a.pose === POSE_SIT) { this.place(a, x, z); return; }
    if (!a.initialized) { a.x = x; a.z = z; a.initialized = true; return; }
    const dx = x - a.x, dz = z - a.z;
    const d = Math.hypot(dx, dz);
    const inst = dt > 0 ? d / dt : 0;
    // Làm mượt tốc độ để animation không giật khi gói tin đến không đều.
    a.speed += (Math.min(inst, WALK_SPEED * 1.5) - a.speed) * Math.min(1, dt * 10);
    if (d > 0.002) {
      const target = Math.atan2(dx, dz);
      let diff = target - a.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      a.yaw += diff * Math.min(1, dt * 12);
    }
    a.x = x; a.z = z;
  }

  update(dt: number, cx: number, cz: number, serverNow = 0) {
    this.serverNow = serverNow;
    this.frame++;
    for (const a of this.all) {
      a.dist = Math.hypot(a.x - cx, a.z - cz);
      a.phase += a.speed * dt * 3.4;
      if (a.emote) {
        a.emoteT += dt;
        if (a.emoteT >= (emoteById(a.emote)?.dur ?? 0) || a.speed > EMOTE_CANCEL_SPEED) a.emote = 0;
      }
      if (a.dist > HIDE_DIST) { this.writeZero(a); continue; }
      const growing = a.grow < 1;
      if (growing) a.grow = Math.min(1, a.grow + dt * 4); // ~0.25 s
      const far = a.dist > FAR_DIST;
      if (far && !growing && (this.frame + a.slot) % STAGGER !== 0) continue;
      this.writeAvatar(a, far);
    }
    this.markDirty();
  }

  // ---------- nội bộ ----------

  private applyLook(a: Avatar) {
    const L = a.look;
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
    for (const p of [this.torso, this.skirt]) {
      const pat = p.mesh.geometry.getAttribute("aPat") as THREE.InstancedBufferAttribute;
      const col = p.mesh.geometry.getAttribute("aPatColor") as THREE.InstancedBufferAttribute;
      pat.setX(a.slot, L.pattern);
      col.setXYZ(a.slot, _c.r, _c.g, _c.b);
      pat.needsUpdate = true;
      col.needsUpdate = true;
    }
  }

  private writeAvatar(a: Avatar, far: boolean) {
    const walk = far ? 0 : Math.min(a.speed / WALK_SPEED, 1);
    const beat = (Math.max(0, this.serverNow - a.danceAt) / 60000) * DANCE_BPM;
    const o = bodyPose(_pose, a.pose, a.emote, a.emoteT, walk, a.phase, beat);
    const dress = a.look.topType === 1;

    // Gốc: vị trí + hướng (+ "mọc lên" khi mới vào tầm nhìn); nằm thì xoay ngửa quanh giữa người.
    _root.makeRotationY(a.yaw + o.spin);
    if (a.grow < 1) { const g = 1 - (1 - a.grow) ** 3; _root.scale(_scale.set(g, g, g)); }
    const gy = this.groundAt ? this.groundAt(a.x, a.z) : 0;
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

  private writeZero(a: Avatar) {
    for (const p of this.parts) for (let k = 0; k < p.perAvatar; k++) p.mesh.setMatrixAt(a.slot * p.perAvatar + k, ZERO);
  }

  private color(p: Part, slot: number, k: number, hex: number) {
    p.mesh.setColorAt(slot * p.perAvatar + k, _c.setHex(hex));
    p.mesh.instanceColor!.needsUpdate = true;
  }

  /** Chỉ upload phần buffer đang dùng thay vì cả CAPACITY. */
  private markDirty() {
    for (const p of this.parts) {
      const attr = p.mesh.instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, p.mesh.count * 16);
      attr.needsUpdate = true;
    }
  }
}
