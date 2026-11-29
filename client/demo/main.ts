/**
 * Demo (chỉ chạy ở dev: /demo/): thử ánh sáng "có không khí" và nhân vật chibi trên chính cảnh chợ thật.
 * Không sửa gì trong game: dựng chợ bằng buildMarket(), nhân vật hộp bằng AvatarSystem như game,
 * nhân vật chibi bằng ChibiSystem (code, không GLB); tư thế cả hai lấy từ emotePose.ts của game.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";
import { buildMarket } from "../src/scene.ts";
import { loadCatalog } from "../src/api.ts";
import { AvatarSystem, type Avatar } from "../src/avatars.ts";
import { POSE_DANCE, POSE_STAND, randomLook } from "../../shared/config.ts";
import { EMOTE_CHEER, EMOTE_CLAP, EMOTE_WAVE, emoteById } from "../../shared/emotes.ts";
import { bodyPose, newBodyPose } from "../src/emotePose.ts";
import { ChibiSystem, randomChibiLook, type Chibi } from "./chibi.ts";
import { FallingLeaves } from "./leaves.ts";

const $ = (id: string) => document.getElementById(id)!;

// ---------- Renderer, cảnh, camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // three r18x: PCF đã lọc mềm sẵn
renderer.info.autoReset = false; // cộng cả các pass hậu kỳ vào số draw call
$("app").append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 3;
controls.maxDistance = 16;
controls.screenSpacePanning = false;

const catalog = await loadCatalog();
const market = await buildMarket(scene, catalog);
const zs = market.slots.map((s) => s.z);
const zMin = Math.min(...zs), zMax = Math.max(...zs);
const focusZ = Math.min(zMin + 14, (zMin + zMax) / 2);
controls.target.set(0, 1.4, focusZ);
camera.position.set(1.2, 2.8, focusZ - 9);

// Đèn và đèn trang trí của cảnh gốc (để bật/tắt so sánh "Hiện tại").
let hemi!: THREE.HemisphereLight, sun!: THREE.DirectionalLight;
const lamps: { mesh: THREE.InstancedMesh; base: THREE.Color }[] = [];
market.root.traverse((o) => {
  if (o instanceof THREE.HemisphereLight) hemi = o;
  else if (o instanceof THREE.DirectionalLight) sun = o;
  else if (o instanceof THREE.InstancedMesh && o.material instanceof THREE.MeshBasicMaterial) {
    const hex = o.material.color.getHex();
    if (hex === 0xfff1c9 || hex === 0xffb98a) lamps.push({ mesh: o, base: o.material.color.clone() });
  }
});
const orig = {
  hemiSky: hemi.color.clone(), hemiGround: hemi.groundColor.clone(), hemiI: hemi.intensity,
  sunC: sun.color.clone(), sunI: sun.intensity, sunPos: sun.position.clone(),
  bg: (scene.background as THREE.Color).clone(), fog: (scene.fog as THREE.Fog).clone(),
};
scene.add(sun.target);

// Bầu trời gradient (thay nền phẳng).
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(450, 24, 12),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } },
    vertexShader: "varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 horizon; varying float h; void main(){ gl_FragColor = vec4(mix(horizon, top, pow(clamp(h,0.0,1.0),0.55)),1.0); }",
  }),
);
sky.renderOrder = -1;
scene.add(sky);

// Vài đèn điểm ấm đặt ở những lồng đèn gần camera nhất (luôn có đủ số đèn để shader không phải biên dịch lại).
const LANTERN_LIGHTS = 6;
const lanternLights = Array.from({ length: LANTERN_LIGHTS }, () => {
  const l = new THREE.PointLight(0xffa860, 0, 9, 2);
  scene.add(l);
  return l;
});
const lanternPos: THREE.Vector3[] = [];
for (const { mesh, base } of lamps) {
  if (base.getHex() !== 0xffb98a) continue;
  const m = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); lanternPos.push(new THREE.Vector3().setFromMatrixPosition(m)); }
}

// Bóng đổ: mọi khối (trừ vật liệu không chiếu sáng như bóng đèn, bóng tròn dưới chân).
const shadowFlags = (root: THREE.Object3D) => root.traverse((o) => {
  if (!(o instanceof THREE.Mesh) || o === sky || o.userData.noShadow) return;
  const basic = o.material instanceof THREE.MeshBasicMaterial || o.material instanceof THREE.ShaderMaterial;
  o.castShadow = !basic;
  o.receiveShadow = !basic;
});
shadowFlags(market.root);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 140 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;

// ---------- Hậu kỳ ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.4, 1.0);
composer.addPass(bloom);
const vignette = new ShaderPass(VignetteShader);
vignette.uniforms.offset.value = 0.95;
vignette.uniforms.darkness.value = 1.15;
composer.addPass(vignette);
composer.addPass(new OutputPass());

// ---------- Hạt: bụi nắng (ngày) / đom đóm (tối) ----------
const P = 600;
const pPos = new Float32Array(P * 3);
const pSeed = new Float32Array(P);
for (let i = 0; i < P; i++) {
  pPos[i * 3] = (Math.random() - 0.5) * 26;
  pPos[i * 3 + 1] = 0.3 + Math.random() * 6;
  pPos[i * 3 + 2] = focusZ + (Math.random() - 0.5) * 60;
  pSeed[i] = Math.random() * 100;
}
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
const dot = (() => {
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
})();
const pMat = new THREE.PointsMaterial({ map: dot, size: 0.08, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe2b0 });
const particles = new THREE.Points(pGeo, pMat);
particles.frustumCulled = false;
scene.add(particles);

// ---------- Lá rơi ----------
const leaves = new FallingLeaves(scene);

// ---------- Thời điểm trong ngày ----------
type TimeKey = "old" | "noon" | "sunset" | "night";
interface Preset {
  top: number; horizon: number; fog: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; hemiI: number; sunC: number; sunI: number; sunDir: [number, number, number];
  exposure: number; lamp: number; lanternI: number; particle: number; particleSize: number;
  /**
   * Glow: chỉ phần sáng hơn `bloomThreshold` mới lan sáng. Ban ngày nắng chiếu lên đường, mái… đã rất sáng,
   * ngưỡng thấp sẽ làm cả cảnh nhoè mờ → trưa đặt ngưỡng cao (chỉ vật thật sự phát sáng mới glow).
   */
  bloom: number; bloomThreshold: number;
}
const PRESETS: Record<Exclude<TimeKey, "old">, Preset> = {
  noon: {
    top: 0x5f9fe0, horizon: 0xdcebf5, fog: 0xd8e6ef, fogNear: 40, fogFar: 140,
    hemiSky: 0xdfefff, hemiGround: 0x9a8f7e, hemiI: 1.3, sunC: 0xfff1dc, sunI: 2.6, sunDir: [-0.5, 1, -0.35],
    exposure: 0.92, lamp: 1, lanternI: 0, particle: 0xfff0c8, particleSize: 0.05, bloom: 0.25, bloomThreshold: 4,
  },
  sunset: {
    top: 0x3b4f8f, horizon: 0xffa66b, fog: 0xe9a57e, fogNear: 22, fogFar: 115,
    hemiSky: 0xffc9a0, hemiGround: 0x4f4060, hemiI: 1.1, sunC: 0xff9a55, sunI: 3.4, sunDir: [-1, 0.28, -0.55],
    exposure: 1.05, lamp: 2.4, lanternI: 2.5, particle: 0xffc890, particleSize: 0.07, bloom: 0.45, bloomThreshold: 1.6,
  },
  night: {
    top: 0x070b22, horizon: 0x26244a, fog: 0x161734, fogNear: 12, fogFar: 75,
    hemiSky: 0x5d6fa8, hemiGround: 0x16121c, hemiI: 0.6, sunC: 0x9fb8ff, sunI: 0.55, sunDir: [0.6, 1, 0.4],
    exposure: 1.15, lamp: 4.5, lanternI: 9, particle: 0xfff38a, particleSize: 0.13, bloom: 0.85, bloomThreshold: 0.9,
  },
};
let time: TimeKey = "sunset";
const sunDir = new THREE.Vector3();

function applyTime(t: TimeKey) {
  time = t;
  for (const b of $("timeSeg").querySelectorAll("button")) b.classList.toggle("on", b.dataset.t === t);
  const fog = scene.fog as THREE.Fog;
  if (t === "old") {
    renderer.toneMapping = THREE.NoToneMapping;
    hemi.color.copy(orig.hemiSky); hemi.groundColor.copy(orig.hemiGround); hemi.intensity = orig.hemiI;
    sun.color.copy(orig.sunC); sun.intensity = orig.sunI; sunDir.copy(orig.sunPos).normalize();
    scene.background = orig.bg.clone(); fog.color.copy(orig.fog.color); fog.near = orig.fog.near; fog.far = orig.fog.far;
    sky.visible = false;
    for (const l of lamps) (l.mesh.material as THREE.MeshBasicMaterial).color.copy(l.base);
    for (const l of lanternLights) l.intensity = 0;
  } else {
    const p = PRESETS[t];
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = p.exposure;
    hemi.color.setHex(p.hemiSky); hemi.groundColor.setHex(p.hemiGround); hemi.intensity = p.hemiI;
    sun.color.setHex(p.sunC); sun.intensity = p.sunI; sunDir.set(...p.sunDir).normalize();
    scene.background = null; fog.color.setHex(p.fog); fog.near = p.fogNear; fog.far = p.fogFar;
    sky.visible = true;
    (sky.material as THREE.ShaderMaterial).uniforms.top.value.setHex(p.top);
    (sky.material as THREE.ShaderMaterial).uniforms.horizon.value.setHex(p.horizon);
    for (const l of lamps) (l.mesh.material as THREE.MeshBasicMaterial).color.copy(l.base).multiplyScalar(p.lamp);
    for (const l of lanternLights) l.intensity = p.lanternI;
    pMat.color.setHex(p.particle).multiplyScalar(t === "night" ? 3 : 1.2);
    pMat.size = p.particleSize;
    bloom.strength = p.bloom;
    bloom.threshold = p.bloomThreshold;
  }
  // Lá rơi mặc định bật cho buổi chiều (vẫn bật/tắt tay được ở mọi giờ).
  ($("leaves") as HTMLInputElement).checked = t === "sunset";
  applyToggles();
}

function applyToggles() {
  const fancy = time !== "old";
  const on = (id: string) => ($(id) as HTMLInputElement).checked;
  sun.castShadow = fancy && on("shadows");
  bloom.enabled = fancy && on("bloom");
  vignette.enabled = fancy && on("vignette");
  particles.visible = fancy && on("particles");
  leaves.setVisible(fancy && on("leaves"));
}

// ---------- Nhân vật: chibi (code) hoặc hình hộp (như game hiện tại) ----------
type Model = "chibi" | "box";
let model: Model = "chibi";
const avatars = new AvatarSystem(scene);
const chibis = new ChibiSystem(scene);
const chibiPose = newBodyPose();

type Role = "idle" | "wave" | "dance" | "walk" | "work" | "cheer";
const ROLES: Role[] = ["idle", "wave", "dance", "walk", "work", "cheer", "walk", "idle", "dance", "wave"];
/** Động tác ngắn lặp lại theo vai (dùng cho cả chibi và hình hộp). */
const ROLE_EMOTE: Partial<Record<Role, number>> = { wave: EMOTE_WAVE, work: EMOTE_CLAP, cheer: EMOTE_CHEER };
/** Mốc nhịp chung khi bấm "đồng diễn". */
let danceEpoch = Date.now();
const WALK_SPEED = 1.3;

interface Char { x: number; z: number; yaw: number; role: Role; dir: number; box: Avatar | null; chibi: Chibi | null; nextEmote: number; seed: number; phase: number }
const chars: Char[] = [];

function setBox(c: Char, want: boolean) {
  if (want && !c.box) {
    c.box = avatars.add(c.x, c.z, randomLook());
    avatars.place(c.box, c.x, c.z);
    c.box.yaw = c.yaw;
    applyBoxRole(c);
  }
  if (!want && c.box) { avatars.remove(c.box); c.box = null; }
}
function applyBoxRole(c: Char) {
  if (!c.box) return;
  if (c.role === "dance") { avatars.setPose(c.box, POSE_DANCE); c.box.danceAt = danceEpoch; } else avatars.setPose(c.box, POSE_STAND);
}
function setChibi(c: Char, want: boolean) {
  if (want && !c.chibi) c.chibi = chibis.add(randomChibiLook());
  if (!want && c.chibi) { chibis.remove(c.chibi); c.chibi = null; }
}
/** Chibi dùng đúng hàm tư thế của game (emotePose.ts): vẫy, vỗ tay, hoan hô lặp lại; nhảy theo nhịp chung. */
function writeChibi(c: Char, dt: number) {
  if (!c.chibi) return;
  const walking = c.role === "walk";
  if (walking) c.phase += WALK_SPEED * dt * 3.4;
  const em = ROLE_EMOTE[c.role] ?? 0;
  const dur = emoteById(em)?.dur ?? 1;
  const t = (Date.now() / 1000 + c.seed) % (dur + 1);
  const beat = ((Date.now() - danceEpoch) / 60000) * 120;
  bodyPose(chibiPose, c.role === "dance" ? POSE_DANCE : POSE_STAND, t < dur ? em : 0, t, walking ? 1 : 0, c.phase, beat);
  chibis.write(c.chibi, c.x, c.z, c.yaw, chibiPose);
}
function applyModel() {
  for (const c of chars) { setChibi(c, model === "chibi"); setBox(c, model === "box"); }
  shadowFlags(scene); // nhân vật mới thêm cũng đổ bóng
}

function spawn(n: number) {
  while (chars.length > n) { const c = chars.pop()!; setBox(c, false); setChibi(c, false); }
  while (chars.length < n) {
    const i = chars.length;
    chars.push({
      x: (Math.random() - 0.5) * 7, z: focusZ + (Math.random() - 0.5) * 50, yaw: Math.random() * Math.PI * 2,
      role: ROLES[i % ROLES.length], dir: Math.random() < 0.5 ? 1 : -1, box: null, chibi: null,
      nextEmote: Math.random() * 3, seed: Math.random() * 10, phase: 0,
    });
  }
  applyModel();
}

function setAllRoles(f: (i: number) => Role) {
  danceEpoch = Date.now();
  chars.forEach((c, i) => {
    c.role = f(i);
    if (c.role !== "walk") c.yaw = Math.PI; // quay về phía camera ban đầu
    applyBoxRole(c);
  });
}

// ---------- Giao diện ----------
$("timeSeg").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).dataset.t as TimeKey | undefined;
  if (t) applyTime(t);
});
$("modelSeg").addEventListener("click", (e) => {
  const m = (e.target as HTMLElement).dataset.model as Model | undefined;
  if (!m) return;
  model = m;
  for (const b of $("modelSeg").querySelectorAll("button")) b.classList.toggle("on", b.dataset.model === m);
  applyModel();
});
for (const id of ["shadows", "bloom", "particles", "vignette", "leaves"]) $(id).addEventListener("change", applyToggles);
$("count").addEventListener("input", () => {
  const n = Number(($("count") as HTMLInputElement).value);
  $("countVal").textContent = String(n);
  spawn(n);
});
$("danceAll").addEventListener("click", () => setAllRoles(() => "dance"));
$("mixAll").addEventListener("click", () => setAllRoles((i) => ROLES[i % ROLES.length]));
$("tour").addEventListener("change", () => { tour = ($("tour") as HTMLInputElement).checked; });
$("collapse").addEventListener("click", () => $("panel").classList.toggle("min"));
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ---------- Vòng lặp ----------
const frames: number[] = [];
let cpuMs = 0;
let last = performance.now();
let lastHud = 0;
let lastLights = 0;
let tour = true;
let tourDir = 1;

function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  frames.push(now - last);
  if (frames.length > 120) frames.shift();
  last = now;

  // Camera đi chậm dọc lối đi (cả camera và điểm nhìn), quay đầu ở hai đầu đoạn.
  if (tour) {
    const d = tourDir * 1.2 * dt;
    camera.position.z += d;
    controls.target.z += d;
    if (Math.abs(controls.target.z - focusZ) > 22) tourDir *= -1;
  }
  controls.update();

  // Người đi dạo qua lại dọc lối đi; người khác lặp lại động tác theo vai.
  const t0 = performance.now();
  for (const c of chars) {
    if (c.role === "walk") {
      c.z += c.dir * WALK_SPEED * dt;
      if (Math.abs(c.z - focusZ) > 25) c.dir *= -1;
      c.yaw = c.dir > 0 ? 0 : Math.PI;
    }
    if (c.box) {
      if (c.role === "walk") avatars.moveTo(c.box, c.x, c.z, dt);
      else {
        c.box.yaw = c.yaw;
        c.nextEmote -= dt;
        const em = ROLE_EMOTE[c.role];
        if (em && c.nextEmote <= 0) { avatars.playEmote(c.box, em); c.nextEmote = 3; }
      }
    }
    writeChibi(c, dt);
  }
  chibis.flush();
  avatars.update(dt, camera.position.x, camera.position.z, Date.now());
  cpuMs = cpuMs * 0.9 + (performance.now() - t0) * 0.1;

  // Bóng đổ đi theo điểm nhìn: chỉ vùng ±22 m quanh camera có bóng (rẻ, nét).
  sun.target.position.copy(controls.target);
  sun.position.copy(controls.target).addScaledVector(sunDir, 60);

  // Đèn điểm ở các lồng đèn gần điểm nhìn nhất.
  if (now - lastLights > 400 && lanternPos.length) {
    lastLights = now;
    const near = [...lanternPos].sort((a, b) => a.distanceToSquared(controls.target) - b.distanceToSquared(controls.target));
    lanternLights.forEach((l, i) => near[i] && l.position.copy(near[i]).add(new THREE.Vector3(0, -0.3, 0)));
  }

  // Hạt trôi chậm (đom đóm lượn vòng).
  if (particles.visible) {
    const t = now / 1000;
    const night = time === "night";
    for (let i = 0; i < P; i++) {
      const s = pSeed[i];
      pPos[i * 3] += Math.sin(t * 0.3 + s) * dt * (night ? 0.4 : 0.15);
      pPos[i * 3 + 1] += (night ? Math.sin(t * 0.8 + s) * 0.3 : 0.05) * dt;
      pPos[i * 3 + 2] += Math.cos(t * 0.25 + s) * dt * (night ? 0.4 : 0.15);
      if (pPos[i * 3 + 1] > 6.5) pPos[i * 3 + 1] = 0.3;
    }
    pGeo.attributes.position.needsUpdate = true;
  }
  leaves.update(dt, now / 1000, controls.target);

  renderer.info.reset();
  composer.render(dt);

  if (now - lastHud > 500) {
    lastHud = now;
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    const p95 = [...frames].sort((a, b) => a - b)[Math.floor(frames.length * 0.95)] ?? 0;
    $("sFps").textContent = (1000 / avg).toFixed(0);
    $("sFrame").textContent = p95.toFixed(1) + " ms";
    $("sCalls").textContent = String(renderer.info.render.calls);
    $("sTris").textContent = (renderer.info.render.triangles / 1000).toFixed(0) + "k";
    $("sChars").textContent = `${chars.length} ${model === "chibi" ? "chibi" : "hình hộp"}`;
    $("sCpu").textContent = cpuMs.toFixed(2) + " ms";
  }
  requestAnimationFrame(frame);
}

spawn(Number(($("count") as HTMLInputElement).value));
applyTime("sunset");
$("loading").classList.add("hidden");
requestAnimationFrame(frame);
