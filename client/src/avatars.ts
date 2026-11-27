import * as THREE from "three";
import { HAIR_COLORS, SHIRT_COLORS, WALK_SPEED } from "../../shared/config.ts";

/**
 * Toàn bộ nhân vật (kể cả 100+ người) được vẽ bằng 7 InstancedMesh:
 * thân, đầu, tóc, tay, chân, túi đeo, bóng. Số draw call KHÔNG tăng theo số người.
 * Animation đi bộ là procedural (xoay tay/chân bằng ma trận), không dùng skeleton.
 *
 * Người ở xa (> FAR_DIST) chỉ cập nhật ma trận mỗi STAGGER khung hình (staggered update)
 * và không vung tay chân; quá HIDE_DIST thì ẩn (đã chìm trong sương mù).
 */

const CAPACITY = 300;
const FAR_DIST = 32;
const HIDE_DIST = 105;
const STAGGER = 3;

const SKIN = 0xf2c7a5;
const PANTS = 0x24304a;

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
  shirt: number;
  hair: number;
  /** khoảng cách tới camera target, cập nhật mỗi khung hình */
  dist: number;
  initialized: boolean;
}

const _m = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _rot = new THREE.Matrix4();
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class AvatarSystem {
  private free: number[] = [];
  private used = 0;
  private frame = 0;
  private torso: Part; private head: Part; private hairP: Part;
  private arms: Part; private legs: Part; private bag: Part; private shadow: Part;
  readonly all: Avatar[] = [];

  constructor(scene: THREE.Scene) {
    const flat = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, perAvatar = 1): Part => {
      const mesh = new THREE.InstancedMesh(geo, mat, CAPACITY * perAvatar);
      mesh.count = 0;
      mesh.frustumCulled = false; // bounding sphere thay đổi liên tục; tự quản lý ẩn/hiện
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return { mesh, perAvatar };
    };

    const torsoGeo = new THREE.BoxGeometry(0.5, 0.56, 0.32); torsoGeo.translate(0, 0.98, 0);
    const headGeo = new THREE.IcosahedronGeometry(0.31, 1); headGeo.translate(0, 1.56, 0);
    const hairGeo = new THREE.SphereGeometry(0.335, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
    hairGeo.translate(0, 1.6, -0.03);
    const armGeo = new THREE.BoxGeometry(0.13, 0.5, 0.14); armGeo.translate(0, -0.22, 0);
    const legGeo = new THREE.BoxGeometry(0.19, 0.6, 0.2); legGeo.translate(0, -0.3, 0);
    const bagGeo = new THREE.BoxGeometry(0.3, 0.24, 0.12); bagGeo.translate(0.2, 0.78, 0.17);
    const shadowGeo = new THREE.CircleGeometry(0.45, 14); shadowGeo.rotateX(-Math.PI / 2); shadowGeo.translate(0, 0.015, 0);

    this.torso = make(torsoGeo, flat(0xffffff));
    this.head = make(headGeo, flat(SKIN));
    this.hairP = make(hairGeo, flat(0xffffff));
    this.arms = make(armGeo, flat(SKIN), 2);
    this.legs = make(legGeo, flat(PANTS), 2);
    this.bag = make(bagGeo, flat(0x6b4a2f));
    this.shadow = make(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
  }

  get drawCalls() { return 7; }

  add(x: number, z: number, shirt: number, hair: number): Avatar {
    const slot = this.free.length ? this.free.pop()! : this.used++;
    if (slot >= CAPACITY) throw new Error("Vượt quá số nhân vật tối đa");
    const a: Avatar = { slot, x, z, yaw: 0, speed: 0, phase: Math.random() * 6, shirt, hair, dist: 0, initialized: false };
    this.setColor(this.torso, slot, 0, SHIRT_COLORS[shirt % SHIRT_COLORS.length]);
    this.setColor(this.hairP, slot, 0, HAIR_COLORS[hair % HAIR_COLORS.length]);
    for (const p of this.parts()) p.mesh.count = this.used * p.perAvatar;
    this.all.push(a);
    return a;
  }

  remove(a: Avatar) {
    for (const p of this.parts()) {
      for (let k = 0; k < p.perAvatar; k++) p.mesh.setMatrixAt(a.slot * p.perAvatar + k, ZERO);
      p.mesh.instanceMatrix.needsUpdate = true;
    }
    this.free.push(a.slot);
    const i = this.all.indexOf(a);
    if (i >= 0) this.all.splice(i, 1);
  }

  /**
   * Cập nhật vị trí đích (đã nội suy) cho avatar; hàm tự suy ra hướng mặt và tốc độ.
   */
  moveTo(a: Avatar, x: number, z: number, dt: number) {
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

  update(dt: number, cx: number, cz: number) {
    this.frame++;
    for (const a of this.all) {
      a.dist = Math.hypot(a.x - cx, a.z - cz);
      a.phase += a.speed * dt * 3.4;
      if (a.dist > HIDE_DIST) { this.writeZero(a); continue; }
      const far = a.dist > FAR_DIST;
      if (far && (this.frame + a.slot) % STAGGER !== 0) continue;
      this.writeAvatar(a, far);
    }
    for (const p of this.parts()) p.mesh.instanceMatrix.needsUpdate = true;
  }

  private writeAvatar(a: Avatar, far: boolean) {
    const walk = far ? 0 : Math.min(a.speed / WALK_SPEED, 1);
    const swing = Math.sin(a.phase) * 0.7 * walk;
    const bob = Math.abs(Math.sin(a.phase)) * 0.06 * walk;

    _root.makeRotationY(a.yaw).setPosition(a.x, bob, a.z);
    this.torso.mesh.setMatrixAt(a.slot, _root);
    this.head.mesh.setMatrixAt(a.slot, _root);
    this.hairP.mesh.setMatrixAt(a.slot, _root);
    this.bag.mesh.setMatrixAt(a.slot, _root);

    _m.makeRotationY(a.yaw).setPosition(a.x, 0, a.z);
    this.shadow.mesh.setMatrixAt(a.slot, _m);

    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      // chân
      _local.makeTranslation(sgn * 0.12, 0.7, 0).multiply(_rot.makeRotationX(swing * sgn));
      this.legs.mesh.setMatrixAt(a.slot * 2 + k, _m.multiplyMatrices(_root, _local));
      // tay vung ngược chiều chân
      _local.makeTranslation(sgn * 0.33, 1.22, 0).multiply(_rot.makeRotationX(-swing * sgn * 0.9));
      this.arms.mesh.setMatrixAt(a.slot * 2 + k, _m.multiplyMatrices(_root, _local));
    }
  }

  private writeZero(a: Avatar) {
    for (const p of this.parts()) for (let k = 0; k < p.perAvatar; k++) p.mesh.setMatrixAt(a.slot * p.perAvatar + k, ZERO);
  }

  private setColor(p: Part, slot: number, k: number, hex: number) {
    p.mesh.setColorAt(slot * p.perAvatar + k, _c.setHex(hex));
    p.mesh.instanceColor!.needsUpdate = true;
  }

  private parts(): Part[] {
    return [this.torso, this.head, this.hairP, this.arms, this.legs, this.bag, this.shadow];
  }
}
