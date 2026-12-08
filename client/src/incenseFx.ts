import * as THREE from "three";
import { ALTAR_X, ALTAR_Z, POSE_INCENSE } from "../../shared/config.ts";
import { INCENSE_PLANT_T } from "../../shared/incense.ts";
import type { Avatar, AvatarSystem } from "./avatars.ts";
import { Parts, unit } from "./meshParts.ts";
import { playBlessing } from "./sfx.ts";

/**
 * Hiệu ứng thắp hương (shared/incense.ts):
 *  - nén hương (3 nén, đầu đỏ rực) trên tay người đang thắp hương, theo giữa hai bàn tay (AvatarSystem.handAt);
 *  - bó hương vừa cắm đứng trong bát hương một lúc (PLANTED_MS);
 *  - lúc cắm hương (INCENSE_PLANT_T): Thần Tài hiện mờ ảo trên mái miếu (hào quang xoay + hình Thần Tài + chữ
 *    "Phát Tài · Phát Lộc") và đồng xu, thỏi vàng, bao lì xì, tờ tiền, ánh lấp lánh bay xoáy lên rồi tan.
 * Không cần tin nhắn mạng: mỗi máy tự thấy người thắp hương (Player.pose / Player.dance) đi qua mốc cắm hương.
 *
 * Chi phí: 5 draw call cố định (2 InstancedMesh, 1 Points, 2 Sprite); hạt / sprite chỉ vẽ trong vài giây sau khi cắm hương.
 */

const HELD_CAP = 16;
const PLANTED_CAP = 12;
const PLANTED_MS = 90_000;
const BURSTS = 4;
const PER_BURST = 72;
/** Thời gian hiện hình Thần Tài (giây). */
const FX_DUR = 5.2;
/** Người thắp hương ở xa hơn chừng này (m) thì không hiện hiệu ứng / không nghe tiếng. */
const FX_SEE = 45;
/** Miệng bát hương (thế giới): bàn thờ xoay mặt +x nên local z → +x, local x → −z (altar.ts). */
const BOWL = { x: ALTAR_X + 0.45, y: 1.6, z: ALTAR_Z };
/** Tâm hiện hình: ngay trên nóc miếu. */
const VISION = new THREE.Vector3(ALTAR_X + 0.15, 4.85, ALTAR_Z);
/** Gốc tiền bay: trước hai pho tượng. */
const ORIGIN = new THREE.Vector3(ALTAR_X + 0.2, 2.0, ALTAR_Z);

/** Bó 3 nén hương, gốc ở (0, 0, 0) (chỗ tay cầm), dựng theo trục +y. */
function sticksGeometry(): THREE.BufferGeometry {
  const P = new Parts();
  const len = 0.34;
  for (const [dx, tilt] of [[-0.025, 0.1], [0, 0], [0.025, -0.1]] as const) {
    P.box(0x9c2a1f, [dx - Math.sin(tilt) * len * 0.5, len * 0.5 - 0.06, 0], [0.012, len, 0.012], [0, 0, tilt]);
    P.add(unit.ico(0), 0xff6a2a, [dx - Math.sin(tilt) * len, len - 0.05, 0], [0, 0, 0], [0.022, 0.036, 0.022]);
  }
  return P.build()!;
}

/** Bảng hình 2×2 (mỗi ô 128 px): đồng xu lỗ vuông, thỏi vàng, bao lì xì, tờ tiền. */
function moneyAtlas(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d")!;
  const gold = (x0: number, y0: number, r: number) => {
    const gr = g.createRadialGradient(x0 - r * 0.3, y0 - r * 0.3, r * 0.1, x0, y0, r);
    gr.addColorStop(0, "#fff3b0"); gr.addColorStop(0.55, "#f5c542"); gr.addColorStop(1, "#b9831c");
    return gr;
  };
  // Đồng xu vàng lỗ vuông
  g.fillStyle = gold(64, 64, 46); g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#9a6a12"; g.lineWidth = 5; g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(64, 64, 34, 0, Math.PI * 2); g.stroke();
  g.clearRect(54, 54, 20, 20); g.strokeRect(53, 53, 22, 22);
  // Thỏi vàng (hình thuyền, gờ cong hai đầu)
  g.fillStyle = gold(192, 70, 56);
  g.beginPath();
  g.moveTo(140, 58); g.quadraticCurveTo(150, 92, 192, 96); g.quadraticCurveTo(234, 92, 244, 58);
  g.quadraticCurveTo(222, 72, 210, 64); g.quadraticCurveTo(192, 30, 174, 64); g.quadraticCurveTo(162, 72, 140, 58);
  g.fill();
  g.strokeStyle = "#a06d16"; g.lineWidth = 3; g.stroke();
  g.fillStyle = "rgba(255,255,255,.55)"; g.beginPath(); g.ellipse(186, 52, 8, 5, -0.4, 0, Math.PI * 2); g.fill();
  // Bao lì xì đỏ viền vàng, chữ Phúc
  g.fillStyle = "#d4161e"; g.fillRect(36, 146, 56, 92);
  g.strokeStyle = "#f5c542"; g.lineWidth = 4; g.strokeRect(40, 150, 48, 84);
  g.fillStyle = "#f5c542"; g.beginPath(); g.arc(64, 192, 16, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#d4161e"; g.font = "700 22px serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("福", 64, 193);
  // Tờ tiền (chung chung, không theo mẫu tiền thật)
  g.fillStyle = "#8fd6a8"; g.fillRect(140, 168, 104, 48);
  g.strokeStyle = "#2e7d4f"; g.lineWidth = 3; g.strokeRect(144, 172, 96, 40);
  g.fillStyle = "#2e7d4f"; g.beginPath(); g.arc(192, 192, 12, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#e9fff0"; g.font = "700 16px system-ui, sans-serif"; g.fillText("₫", 192, 193);
  g.fillStyle = "#2e7d4f"; g.font = "700 12px system-ui, sans-serif"; g.fillText("LỘC", 162, 192); g.fillText("TÀI", 222, 192);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // gl_PointCoord tính từ trên xuống
  return tex;
}

/** Hào quang: quầng vàng tròn + các tia sáng. */
function haloTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d")!;
  g.translate(128, 128);
  for (let i = 0; i < 18; i++) {
    g.rotate((Math.PI * 2) / 18);
    const gr = g.createLinearGradient(0, 0, 0, -126);
    gr.addColorStop(0, "rgba(255,220,120,.55)"); gr.addColorStop(1, "rgba(255,200,80,0)");
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-6, 0); g.lineTo(0, -126); g.lineTo(6, 0); g.fill();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 110);
  gr.addColorStop(0, "rgba(255,240,180,.95)"); gr.addColorStop(0.35, "rgba(255,205,90,.55)"); gr.addColorStop(1, "rgba(255,190,60,0)");
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 110, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Hình Thần Tài vàng óng (mũ cánh chuồn, râu, áo bào, ôm thỏi vàng) và dòng chữ "PHÁT TÀI · PHÁT LỘC". */
function visionTexture(): THREE.CanvasTexture {
  const W = 256, H = 320;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const cx = W / 2;
  g.shadowColor = "rgba(255,200,80,.9)"; g.shadowBlur = 18;
  const robe = g.createLinearGradient(0, 120, 0, 270);
  robe.addColorStop(0, "#ffe27a"); robe.addColorStop(1, "#d99a1e");
  // Áo bào
  g.fillStyle = robe;
  g.beginPath(); g.moveTo(cx - 44, 132); g.quadraticCurveTo(cx - 86, 200, cx - 82, 262); g.lineTo(cx + 82, 262);
  g.quadraticCurveTo(cx + 86, 200, cx + 44, 132); g.closePath(); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "#c0392b"; g.fillRect(cx - 7, 134, 14, 120); // nẹp áo đỏ
  g.fillStyle = "#b8741a"; g.fillRect(cx - 60, 206, 120, 9); // đai lưng
  // Mặt
  g.fillStyle = "#ffe7c2"; g.beginPath(); g.arc(cx, 102, 34, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#3a2410";
  g.beginPath(); g.arc(cx - 12, 98, 3.5, 0, Math.PI * 2); g.arc(cx + 12, 98, 3.5, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#3a2410"; g.lineWidth = 3; g.beginPath(); g.arc(cx, 108, 11, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); // cười
  // Râu dài
  g.beginPath(); g.moveTo(cx - 14, 122); g.quadraticCurveTo(cx, 168, cx + 14, 122); g.fill();
  // Mũ cánh chuồn
  g.fillStyle = "#2a1c10"; g.beginPath(); g.ellipse(cx, 66, 34, 20, 0, Math.PI, 0); g.fill();
  g.fillRect(cx - 34, 64, 68, 10);
  g.fillStyle = "#f5c542"; g.fillRect(cx - 34, 70, 68, 5);
  g.fillStyle = "#2a1c10";
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 56, 58, 24, 8, s * -0.2, 0, Math.PI * 2); g.fill(); }
  // Hai tay ôm thỏi vàng trước bụng
  g.fillStyle = "#ffe7c2";
  g.beginPath(); g.arc(cx - 30, 186, 11, 0, Math.PI * 2); g.arc(cx + 30, 186, 11, 0, Math.PI * 2); g.fill();
  g.shadowColor = "rgba(255,240,150,1)"; g.shadowBlur = 14;
  const ingot = g.createLinearGradient(0, 166, 0, 200);
  ingot.addColorStop(0, "#fff6b8"); ingot.addColorStop(1, "#e0a422");
  g.fillStyle = ingot;
  g.beginPath(); g.moveTo(cx - 30, 172); g.quadraticCurveTo(cx - 24, 200, cx, 202); g.quadraticCurveTo(cx + 24, 200, cx + 30, 172);
  g.quadraticCurveTo(cx + 14, 178, cx, 166); g.quadraticCurveTo(cx - 14, 178, cx - 30, 172); g.fill();
  // Chữ
  g.shadowColor = "rgba(160,20,20,.9)"; g.shadowBlur = 8;
  g.fillStyle = "#ffd84a"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "800 25px 'Be Vietnam Pro', system-ui, sans-serif";
  g.fillText("PHÁT TÀI · PHÁT LỘC", cx, 294);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Tiền bay: mỗi hạt xuất phát từ uOrigin lúc aStart (+ trễ ngẫu nhiên), bay xoáy lên, toả ra, xoay tròn, lấp lánh rồi tan.
const MONEY_VS = /* glsl */ `
  uniform float uTime, uPx;
  uniform vec3 uOrigin;
  attribute vec3 aSeed;
  attribute float aKind, aStart;
  varying float vAlpha, vRot, vKind;
  void main() {
    float life = 2.8 + aSeed.y * 1.8;
    float age = (uTime - aStart - aSeed.x * 1.4) / life;
    if (age < 0.0 || age > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vRot = 0.0; vKind = 0.0; return; }
    float dir = aSeed.z > 0.5 ? 1.0 : -1.0;
    float ang = aSeed.z * 12.566 + dir * age * (2.2 + aSeed.y * 2.4);
    float r = 0.15 + (0.5 + aSeed.y * 1.5) * sqrt(age);
    float rise = (1.4 + aSeed.x * 2.0) * (1.0 - (1.0 - age) * (1.0 - age)) - 0.5 * age * age;
    vec3 p = uOrigin + vec3(cos(ang) * r, rise, sin(ang) * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (aKind > 3.5 ? 0.2 : 0.32) * (0.75 + 0.5 * aSeed.y);
    gl_PointSize = min(size * uPx / -mv.z, 110.0);
    float flicker = 0.75 + 0.25 * sin(uTime * 8.0 + aSeed.x * 50.0);
    vAlpha = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.55, 1.0, age)) * flicker;
    vRot = aSeed.y * 6.283 + dir * uTime * (1.2 + aSeed.x * 2.0);
    vKind = aKind;
  }`;
const MONEY_FS = /* glsl */ `
  uniform sampler2D uTex;
  varying float vAlpha, vRot, vKind;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (vKind > 3.5) {
      // Ánh lấp lánh: lõi sáng + chữ thập
      float d = length(c);
      float core = pow(max(0.0, 1.0 - d * 2.0), 3.0);
      float cross = max(0.0, 1.0 - abs(c.x) * 18.0) * max(0.0, 1.0 - abs(c.y) * 2.0)
                  + max(0.0, 1.0 - abs(c.y) * 18.0) * max(0.0, 1.0 - abs(c.x) * 2.0);
      float a = clamp(core + cross * 0.8, 0.0, 1.0) * vAlpha;
      if (a < 0.01) discard;
      gl_FragColor = vec4(1.0, 0.9, 0.55, a);
      return;
    }
    float s = sin(vRot), co = cos(vRot);
    vec2 uv = vec2(co * c.x - s * c.y, s * c.x + co * c.y) * 1.15 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
    vec2 cell = vec2(mod(vKind, 2.0), floor(vKind / 2.0));
    vec4 t = texture2D(uTex, (uv + cell) * 0.5);
    float a = t.a * vAlpha * 0.85; // hơi trong: mờ ảo
    if (a < 0.02) discard;
    gl_FragColor = vec4(t.rgb * 1.12, a);
  }`;

export interface IncenseFx {
  /** Mỗi khung hình, sau avatars.update: `serverNow` = giờ server (ms), `me` = nhân vật của mình (tiếng to hơn). */
  update(avatars: AvatarSystem, serverNow: number, me: Avatar | null): void;
  dispose(): void;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0);

export function buildIncenseFx(scene: THREE.Scene): IncenseFx {
  const sticksGeo = sticksGeometry();
  const sticksMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const held = new THREE.InstancedMesh(sticksGeo, sticksMat, HELD_CAP);
  const planted = new THREE.InstancedMesh(sticksGeo, sticksMat, PLANTED_CAP);
  for (const m of [held, planted]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
  const plantedAt: { at: number; x: number; z: number; tilt: number }[] = [];

  // Hạt tiền bay
  const n = BURSTS * PER_BURST;
  const seed = new Float32Array(n * 3), kind = new Float32Array(n), start = new Float32Array(n).fill(-1e4);
  let rs = 11;
  const rnd = () => ((rs = (rs * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < n; i++) {
    seed[i * 3] = rnd(); seed[i * 3 + 1] = rnd(); seed[i * 3 + 2] = rnd();
    // Nhiều đồng xu và ánh lấp lánh, ít bao lì xì / tờ tiền hơn.
    const k = rnd();
    kind[i] = k < 0.3 ? 0 : k < 0.45 ? 1 : k < 0.58 ? 2 : k < 0.72 ? 3 : 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  const startAttr = new THREE.BufferAttribute(start, 1);
  startAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aStart", startAttr);
  const atlas = moneyAtlas();
  const moneyMat = new THREE.ShaderMaterial({
    vertexShader: MONEY_VS, fragmentShader: MONEY_FS, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 600 }, uOrigin: { value: ORIGIN }, uTex: { value: atlas } },
  });
  const money = new THREE.Points(geo, moneyMat);
  money.frustumCulled = false;
  money.renderOrder = 3;
  money.visible = false;
  money.onBeforeRender = (renderer, _scene, camera) => {
    const cam = camera as THREE.PerspectiveCamera;
    moneyMat.uniforms.uPx.value = renderer.getContext().drawingBufferHeight / (2 * Math.tan(((cam.fov ?? 55) * Math.PI) / 360));
  };
  scene.add(money);

  // Hiện hình Thần Tài: hào quang xoay (cộng sáng) phía sau, hình Thần Tài phía trước.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  const vision = new THREE.Sprite(new THREE.SpriteMaterial({ map: visionTexture(), transparent: true, depthWrite: false, opacity: 0 }));
  halo.renderOrder = 2; vision.renderOrder = 3;
  halo.visible = vision.visible = false;
  scene.add(halo, vision);

  const t0 = performance.now();
  let nextBurst = 0;
  let lastFire = -1e4;
  /** Mốc thắp hương (Player.dance) đã bắn hiệu ứng, theo từng người: mỗi lần thắp chỉ một lần. */
  const fired = new WeakMap<Avatar, number>();

  function fire(t: number, volume: number) {
    const b = nextBurst++ % BURSTS;
    start.fill(t, b * PER_BURST, (b + 1) * PER_BURST);
    startAttr.clearUpdateRanges();
    startAttr.addUpdateRange(b * PER_BURST, PER_BURST);
    startAttr.needsUpdate = true;
    lastFire = t;
    if (volume > 0.02) playBlessing(volume);
  }

  return {
    update(avatars, serverNow, me) {
      const now = performance.now();
      const t = (now - t0) / 1000;
      let h = 0;
      for (const a of avatars.all) {
        if (a.pose !== POSE_INCENSE || a.dist > FX_SEE) continue;
        const el = (serverNow - a.danceAt) / 1000;
        if (el >= INCENSE_PLANT_T && el < INCENSE_PLANT_T + 1.5 && Math.abs((fired.get(a) ?? -1e12) - a.danceAt) > 3000) {
          fired.set(a, a.danceAt);
          fire(t, a === me ? 1 : Math.max(0, 1 - a.dist / FX_SEE) * 0.6);
          // Bó hương vừa cắm đứng trong bát (lệch nhẹ để nhiều bó không trùng nhau).
          if (plantedAt.length >= PLANTED_CAP) plantedAt.shift();
          plantedAt.push({ at: now, x: BOWL.x + (Math.random() - 0.5) * 0.12, z: BOWL.z + (Math.random() - 0.5) * 0.22, tilt: (Math.random() - 0.5) * 0.25 });
        }
        if (!a.rite.holding || h >= HELD_CAP) continue;
        avatars.handAt(a, _p, _up);
        _q.setFromUnitVectors(Y, _up);
        held.setMatrixAt(h++, _m.compose(_p, _q, _s));
      }
      held.count = h;
      if (h) held.instanceMatrix.needsUpdate = true;

      while (plantedAt.length && now - plantedAt[0].at > PLANTED_MS) plantedAt.shift();
      if (plantedAt.length || planted.count) {
        plantedAt.forEach((p, i) => {
          _q.setFromAxisAngle(_up.set(0, 0, 1), p.tilt);
          planted.setMatrixAt(i, _m.compose(_p.set(p.x, BOWL.y + 0.04, p.z), _q, _s));
        });
        planted.count = plantedAt.length;
        planted.instanceMatrix.needsUpdate = true;
      }

      // Tiền bay: hạt sống tối đa ~6 s sau lần bắn cuối.
      const age = t - lastFire;
      money.visible = age < 6.5;
      moneyMat.uniforms.uTime.value = t;

      const on = age < FX_DUR;
      halo.visible = vision.visible = on;
      if (on) {
        const fade = Math.min(1, age / 0.8) * (1 - Math.max(0, (age - (FX_DUR - 1.8)) / 1.8));
        const bob = Math.sin(age * 2.2) * 0.06;
        const grow = 0.85 + 0.15 * Math.min(1, age / 1.2);
        vision.position.set(VISION.x, VISION.y + 0.35 * Math.min(1, age / 1.5) + bob, VISION.z);
        vision.scale.set(1.5 * grow, 1.875 * grow, 1);
        // Mờ ảo: không bao giờ đặc hẳn, lung linh nhẹ.
        (vision.material as THREE.SpriteMaterial).opacity = fade * (0.72 + 0.1 * Math.sin(age * 7));
        halo.position.copy(vision.position).y += 0.05;
        halo.scale.setScalar(3.2 * grow * (1 + 0.04 * Math.sin(age * 3)));
        (halo.material as THREE.SpriteMaterial).opacity = fade * 0.75;
        (halo.material as THREE.SpriteMaterial).rotation = age * 0.35;
      }
    },
    dispose() {
      for (const o of [held, planted, money, halo, vision]) scene.remove(o);
      held.dispose(); planted.dispose(); sticksGeo.dispose(); sticksMat.dispose();
      geo.dispose(); moneyMat.dispose(); atlas.dispose();
      for (const s of [halo, vision]) { (s.material as THREE.SpriteMaterial).map?.dispose(); s.material.dispose(); }
    },
  };
}
