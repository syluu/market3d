import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";
import { DEFAULT_EFFECTS, type Effects } from "../../shared/settings.ts";
import { SKY_DAY, type MarketScene } from "./scene.ts";
import { periodAt, type DayPeriod } from "./timeOfDay.ts";
import { FallingLeaves } from "./leaves.ts";

/**
 * Không khí của chợ: ánh sáng theo giờ máy người xem (trưa / chiều / tối, timeOfDay.ts), trời gradient, bóng đổ mềm
 * quanh người chơi, đèn / lồng đèn sáng lên và glow, bụi nắng / đom đóm, lá rơi buổi chiều, viền tối.
 * Admin bật/tắt từng hiệu ứng (settings.effects); máy chất lượng "Thấp" tự bỏ bóng đổ và hậu kỳ (glow, viền tối).
 * Bật nhạc sân khấu không đổi ánh sáng môi trường (không làm tối trời).
 */

interface Preset {
  top: number; horizon: number; fog: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; hemiI: number; sunC: number; sunI: number; sunDir: [number, number, number];
  exposure: number; lamp: number; lanternI: number; particle: number; particleBoost: number; particleSize: number;
  /** Glow: chỉ phần sáng hơn ngưỡng mới lan sáng. Ban ngày ngưỡng cao để nắng trên đường / mái không làm nhoè cả cảnh. */
  bloom: number; bloomThreshold: number;
}

const PRESETS: Record<DayPeriod, Preset> = {
  noon: {
    top: 0x5f9fe0, horizon: 0xdcebf5, fog: 0xd8e6ef, fogNear: 40, fogFar: 130,
    hemiSky: 0xdfefff, hemiGround: 0x9a8f7e, hemiI: 1.3, sunC: 0xfff1dc, sunI: 2.6, sunDir: [-0.5, 1, -0.35],
    exposure: 0.92, lamp: 1, lanternI: 0, particle: 0xfff0c8, particleBoost: 1.2, particleSize: 0.05, bloom: 0.25, bloomThreshold: 4,
  },
  afternoon: {
    top: 0x3b4f8f, horizon: 0xffa66b, fog: 0xe9a57e, fogNear: 22, fogFar: 115,
    hemiSky: 0xffc9a0, hemiGround: 0x4f4060, hemiI: 1.1, sunC: 0xff9a55, sunI: 3.4, sunDir: [-1, 0.28, -0.55],
    exposure: 1.05, lamp: 2.4, lanternI: 2.5, particle: 0xffc890, particleBoost: 1.2, particleSize: 0.07, bloom: 0.45, bloomThreshold: 1.6,
  },
  night: {
    top: 0x070b22, horizon: 0x26244a, fog: 0x161734, fogNear: 12, fogFar: 75,
    hemiSky: 0x5d6fa8, hemiGround: 0x16121c, hemiI: 0.6, sunC: 0x9fb8ff, sunI: 0.55, sunDir: [0.6, 1, 0.4],
    exposure: 1.15, lamp: 4.5, lanternI: 9, particle: 0xfff38a, particleBoost: 3, particleSize: 0.13, bloom: 0.85, bloomThreshold: 0.9,
  },
};

/** Ánh sáng ban ngày cố định như trước (khi admin tắt "Ánh sáng theo giờ"). */
const CLASSIC = { hemiSky: 0xffffff, hemiGround: 0xb7c0c8, hemiI: 2.2, sunC: 0xfff3e0, sunI: 1.6, sunDir: [-20, 30, -10] as const, fogNear: 45, fogFar: 115 };

const LANTERN_LIGHTS = 4;
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const PARTICLES = 400;
const SHADOW_HALF = 20;

export class Ambience {
  private market: MarketScene | null = null;
  private effects: Effects = DEFAULT_EFFECTS;
  private quality: "high" | "low" = "high";
  private period: DayPeriod = periodAt(new Date());
  private lastPeriodCheck = 0;
  private sunDir = new THREE.Vector3();
  private lampBase: { mesh: THREE.InstancedMesh; color: THREE.Color }[] = [];
  private lanternPos: THREE.Vector3[] = [];
  private lastLights = -1;

  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private lanternLights: THREE.PointLight[];
  private particles: THREE.Points;
  private pPos = new Float32Array(PARTICLES * 3);
  private pSeed = new Float32Array(PARTICLES);
  private pMat: THREE.PointsMaterial;
  private leaves: FallingLeaves;
  private leafCenter = new THREE.Vector3();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private vignette: ShaderPass;

  private bg = new THREE.Color();
  private focus = new THREE.Vector3();
  private lightRot = new THREE.Matrix4();
  private lightInv = new THREE.Matrix4();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = false; // cộng cả các pass hậu kỳ vào số draw call (render() tự reset mỗi khung hình)

    // Trời gradient: quả cầu quanh camera (bán kính < camera.far), vẽ trước mọi thứ, không bị sương che.
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(camera.far * 0.85, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } },
        vertexShader: "varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: "uniform vec3 top; uniform vec3 horizon; varying float h; void main(){ gl_FragColor = vec4(mix(horizon, top, pow(clamp(h,0.0,1.0),0.55)),1.0); }",
      }),
    );
    this.sky.renderOrder = -1000;
    this.sky.frustumCulled = false;
    this.sky.visible = false;
    scene.add(this.sky);

    // Đèn ấm ở vài lồng đèn gần người chơi nhất (luôn đủ số đèn để shader không phải biên dịch lại khi bật/tắt).
    this.lanternLights = Array.from({ length: LANTERN_LIGHTS }, () => {
      const l = new THREE.PointLight(0xffa860, 0, 9, 2);
      scene.add(l);
      return l;
    });

    // Bụi nắng / đom đóm.
    for (let i = 0; i < PARTICLES; i++) this.pSeed[i] = Math.random() * 100;
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3));
    this.pMat = new THREE.PointsMaterial({ map: dotTexture(), size: 0.08, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.particles = new THREE.Points(pGeo, this.pMat);
    this.particles.frustumCulled = false;
    this.particles.visible = false;
    scene.add(this.particles);
    this.respawnParticles(0, 0);

    this.leaves = new FallingLeaves(scene);

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.4, 1.6);
    this.composer.addPass(this.bloom);
    this.vignette = new ShaderPass(VignetteShader);
    this.vignette.uniforms.offset.value = 0.95;
    this.vignette.uniforms.darkness.value = 1.15;
    this.composer.addPass(this.vignette);
    this.composer.addPass(new OutputPass());
  }

  /** Gọi sau mỗi lần dựng chợ: lấy đèn, đèn trang trí và bật bóng đổ cho các khối. */
  attach(m: MarketScene) {
    this.market = m;
    m.root.add(m.lights.sun.target);
    const sh = m.lights.sun.shadow;
    sh.mapSize.set(2048, 2048);
    Object.assign(sh.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 140 });
    sh.camera.updateProjectionMatrix();
    sh.bias = -0.0004;
    sh.normalBias = 0.03;
    this.lampBase = [m.lamps.bulbs, m.lamps.lanterns].map((mesh) => ({ mesh, color: (mesh.material as THREE.MeshBasicMaterial).color.clone() }));
    this.lanternPos = [];
    const mat = new THREE.Matrix4();
    for (let i = 0; i < m.lamps.lanterns.count; i++) {
      m.lamps.lanterns.getMatrixAt(i, mat);
      this.lanternPos.push(new THREE.Vector3().setFromMatrixPosition(mat));
    }
    this.shadowFlags(m.root);
    this.lastLights = -1;
  }

  /** Khối có chiếu sáng thì đổ / nhận bóng; vật liệu không chiếu sáng (chữ, đèn, bóng tròn) thì không. */
  shadowFlags(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || o === this.sky) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const lit = mats.every((x) => !(x instanceof THREE.MeshBasicMaterial || x instanceof THREE.ShaderMaterial || x.transparent));
      mesh.castShadow = lit;
      mesh.receiveShadow = lit;
    });
  }

  setEffects(e: Effects) { this.effects = e; }
  setQuality(q: "high" | "low") { this.quality = q; }
  /** Khung giờ đang hiển thị (null = admin tắt ánh sáng theo giờ). */
  get currentPeriod(): DayPeriod | null { return this.effects.dayCycle ? this.period : null; }

  /** Bộ đệm hậu kỳ theo đúng tỉ lệ điểm ảnh hiện tại của renderer (đổi chất lượng / kích thước cửa sổ). */
  setSize(w: number, h: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  /** Mỗi khung hình: áp ánh sáng (rẻ: chỉ đổi màu / cường độ), di chuyển bóng đổ, đèn, hạt, lá theo người chơi. */
  update(dt: number, nowSec: number, x: number, z: number) {
    const m = this.market;
    if (!m) return;
    if (nowSec - this.lastPeriodCheck > 30) { this.lastPeriodCheck = nowSec; this.period = periodAt(new Date()); }
    const e = this.effects;
    const cycle = e.dayCycle;
    const high = this.quality === "high";
    const { hemi, sun } = m.lights;
    const fog = this.scene.fog as THREE.Fog | null;

    if (!cycle) {
      // Như trước đây: ban ngày cố định, không tone mapping.
      this.renderer.toneMapping = THREE.NoToneMapping;
      hemi.color.setHex(CLASSIC.hemiSky); hemi.groundColor.setHex(CLASSIC.hemiGround);
      hemi.intensity = CLASSIC.hemiI;
      sun.color.setHex(CLASSIC.sunC); sun.intensity = CLASSIC.sunI;
      this.sunDir.set(...CLASSIC.sunDir).normalize();
      this.bg.setHex(SKY_DAY);
      if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.bg);
      else this.scene.background = this.bg.clone();
      if (fog) { fog.color.copy(this.bg); fog.near = CLASSIC.fogNear; fog.far = CLASSIC.fogFar; }
      this.sky.visible = false;
      for (const l of this.lampBase) (l.mesh.material as THREE.MeshBasicMaterial).color.copy(l.color);
      for (const l of this.lanternLights) l.intensity = 0;
    } else {
      const p = PRESETS[this.period];
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = p.exposure;
      hemi.color.setHex(p.hemiSky); hemi.groundColor.setHex(p.hemiGround);
      hemi.intensity = p.hemiI;
      sun.color.setHex(p.sunC); sun.intensity = p.sunI;
      this.sunDir.set(...p.sunDir).normalize();
      this.scene.background = null;
      this.sky.visible = true;
      this.sky.material.uniforms.top.value.setHex(p.top);
      this.sky.material.uniforms.horizon.value.setHex(p.horizon);
      if (fog) { fog.color.setHex(p.fog); fog.near = p.fogNear; fog.far = p.fogFar; }
      for (const l of this.lampBase) (l.mesh.material as THREE.MeshBasicMaterial).color.copy(l.color).multiplyScalar(p.lamp);
      for (const l of this.lanternLights) l.intensity = p.lanternI;
      this.bloom.strength = p.bloom;
      this.bloom.threshold = p.bloomThreshold;
      this.pMat.color.setHex(p.particle).multiplyScalar(p.particleBoost);
      this.pMat.size = p.particleSize;
    }
    this.sky.position.copy(this.camera.position);

    // Bóng đổ chỉ vùng quanh người chơi (rẻ, nét); máy chất lượng thấp bỏ.
    sun.castShadow = cycle && e.shadows && high;
    this.snapToShadowTexel(x, z, sun.shadow.mapSize.x);
    sun.target.position.copy(this.focus);
    sun.position.copy(this.focus).addScaledVector(this.sunDir, 60);

    // Đèn điểm theo những lồng đèn gần nhất (sắp xếp lại 2 lần / giây).
    if (cycle && this.lanternPos.length && (this.lastLights < 0 || nowSec - this.lastLights > 0.5)) {
      this.lastLights = nowSec;
      const d2 = (v: THREE.Vector3) => (v.x - x) ** 2 + (v.z - z) ** 2;
      const near = [...this.lanternPos].sort((a, b) => d2(a) - d2(b));
      this.lanternLights.forEach((l, i) => { if (near[i]) l.position.set(near[i].x, near[i].y - 0.3, near[i].z); });
    }

    // Bụi nắng / đom đóm (giờ nào cũng có, tối thì sáng hơn) và lá rơi (chỉ buổi chiều).
    this.particles.visible = cycle && e.particles;
    if (this.particles.visible) this.moveParticles(dt, nowSec, x, z);
    this.leaves.setVisible(cycle && e.leaves && this.period === "afternoon");
    this.leaves.update(dt, nowSec, this.leafCenter.set(x, 0, z));

    this.bloom.enabled = cycle && e.glow && high;
    this.vignette.enabled = cycle && e.vignette && high;
  }

  /** Vẽ: có hậu kỳ thì qua composer, không thì vẽ thẳng (tone mapping vẫn áp khi vẽ ra màn hình). */
  render() {
    this.renderer.info.reset();
    if (this.bloom.enabled || this.vignette.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /**
   * Vùng bóng đổ đi theo người chơi nhưng chỉ dịch theo từng ô điểm ảnh của bản đồ bóng (tính trong hệ toạ độ của
   * ánh nắng). Dịch liên tục từng chút thì mép bóng nhấp nháy ("shadow shimmer") khi đi.
   */
  private snapToShadowTexel(x: number, z: number, mapSize: number) {
    const texel = (2 * SHADOW_HALF) / mapSize;
    this.lightRot.lookAt(this.sunDir, ORIGIN, UP); // trục z = hướng nắng
    this.lightInv.copy(this.lightRot).invert();
    this.focus.set(x, 0, z).applyMatrix4(this.lightInv);
    this.focus.x = Math.round(this.focus.x / texel) * texel;
    this.focus.y = Math.round(this.focus.y / texel) * texel;
    this.focus.applyMatrix4(this.lightRot);
  }

  private respawnParticles(x: number, z: number) {
    for (let i = 0; i < PARTICLES; i++) {
      this.pPos[i * 3] = x + (Math.random() - 0.5) * 26;
      this.pPos[i * 3 + 1] = 0.3 + Math.random() * 6;
      this.pPos[i * 3 + 2] = z + (Math.random() - 0.5) * 50;
    }
  }

  private moveParticles(dt: number, t: number, x: number, z: number) {
    const p = this.pPos, night = this.period === "night";
    for (let i = 0; i < PARTICLES; i++) {
      const s = this.pSeed[i];
      p[i * 3] += Math.sin(t * 0.3 + s) * dt * (night ? 0.4 : 0.15);
      p[i * 3 + 1] += (night ? Math.sin(t * 0.8 + s) * 0.3 : 0.05) * dt;
      p[i * 3 + 2] += Math.cos(t * 0.25 + s) * dt * (night ? 0.4 : 0.15);
      if (p[i * 3 + 1] > 6.5) p[i * 3 + 1] = 0.3;
      // Người chơi đi xa thì đưa hạt về quanh họ.
      if (Math.abs(p[i * 3 + 2] - z) > 26) p[i * 3 + 2] = z + (Math.random() - 0.5) * 50;
      if (Math.abs(p[i * 3] - x) > 14) p[i * 3] = x + (Math.random() - 0.5) * 26;
    }
    (this.particles.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

function dotTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
