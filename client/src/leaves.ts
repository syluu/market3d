import * as THREE from "three";

/**
 * Lá rơi (buổi chiều): một InstancedMesh → 1 draw call cho mọi chiếc lá.
 * Lá rơi chậm, chao qua lại, lật vòng; chạm đất thì nằm vài giây rồi rơi lại từ trên cao, luôn quanh điểm nhìn.
 */
const N = 240;
const COLORS = [0xd9822b, 0xc8552a, 0xe0b13a, 0xa8431f, 0x9c7a2a, 0xe27a2f, 0xb8902f];
const AREA_X = 8;   // nửa bề ngang (lối đi + mái sạp hai bên)
const AREA_Z = 22;  // nửa chiều dọc quanh điểm nhìn

function leafGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.07);
  s.quadraticCurveTo(0.055, -0.02, 0, 0.075);
  s.quadraticCurveTo(-0.055, -0.02, 0, -0.07);
  const g = new THREE.ShapeGeometry(s, 4);
  g.scale(1.4, 1.4, 1);
  g.rotateX(-Math.PI / 2); // nằm ngang theo mặt đất khi không xoay
  return g;
}

export class FallingLeaves {
  readonly mesh: THREE.InstancedMesh;
  private pos = new Float32Array(N * 3);
  private rot = new Float32Array(N * 3);
  private spin = new Float32Array(N * 3);
  private fall = new Float32Array(N);
  private sway = new Float32Array(N * 3); // biên độ, tần số, pha
  private rest = new Float32Array(N);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private seeded = false;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(leafGeometry(), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: 0x4a2208 }), N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.userData.noShadow = true; // lá nhỏ: không đổ bóng (đỡ tốn)
    // emissive ấm nhẹ: lá ngược sáng (trước nền trời) không thành vệt đen.
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) this.mesh.setColorAt(i, c.setHex(COLORS[i % COLORS.length]).multiplyScalar(0.85 + Math.random() * 0.3));
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setVisible(v: boolean) {
    if (v && !this.mesh.visible) this.seeded = false; // bật lại: rải lá khắp không trung
    this.mesh.visible = v;
  }

  private spawn(i: number, cz: number, top: boolean) {
    const p = this.pos, r = Math.random;
    p[i * 3] = (r() - 0.5) * 2 * AREA_X;
    p[i * 3 + 1] = top ? 6 + r() * 4 : 0.3 + r() * 9;
    p[i * 3 + 2] = cz + (r() - 0.5) * 2 * AREA_Z;
    for (let k = 0; k < 3; k++) { this.rot[i * 3 + k] = r() * Math.PI * 2; this.spin[i * 3 + k] = (r() - 0.5) * 4; }
    this.fall[i] = 0.35 + r() * 0.45;
    this.sway[i * 3] = 0.4 + r() * 0.8;
    this.sway[i * 3 + 1] = 0.8 + r() * 1.4;
    this.sway[i * 3 + 2] = r() * Math.PI * 2;
    this.rest[i] = 0;
  }

  update(dt: number, t: number, center: THREE.Vector3) {
    if (!this.mesh.visible) return;
    const cz = center.z; // lối đi chạy theo trục z, lá rải quanh tim lối đi
    if (!this.seeded) { for (let i = 0; i < N; i++) this.spawn(i, cz, false); this.seeded = true; }
    const p = this.pos, r = this.rot;
    for (let i = 0; i < N; i++) {
      if (this.rest[i] > 0) {
        this.rest[i] -= dt;
        if (this.rest[i] <= 0) this.spawn(i, cz, true);
      } else {
        const amp = this.sway[i * 3], f = this.sway[i * 3 + 1], ph = this.sway[i * 3 + 2];
        p[i * 3] += Math.sin(t * f + ph) * amp * dt;
        p[i * 3 + 1] -= this.fall[i] * dt * (0.75 + 0.5 * Math.abs(Math.sin(t * f + ph))); // chao thì rơi chậm lại
        p[i * 3 + 2] += Math.cos(t * f * 0.7 + ph) * amp * 0.5 * dt;
        for (let k = 0; k < 3; k++) r[i * 3 + k] += this.spin[i * 3 + k] * dt;
        if (p[i * 3 + 1] <= 0.012) {
          // Chạm đất: nằm phẳng vài giây.
          p[i * 3 + 1] = 0.012;
          r[i * 3] = 0;
          r[i * 3 + 2] = 0;
          this.rest[i] = 3 + Math.random() * 5;
        }
      }
      if (Math.abs(p[i * 3 + 2] - cz) > AREA_Z + 3) this.spawn(i, cz, true); // camera đã đi xa
      this.e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
      this.m.compose(this.v.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), this.q.setFromEuler(this.e), this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
