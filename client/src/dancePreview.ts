/**
 * Trang xem thử điệu nhảy (chỉ chạy khi dev: http://localhost:5173/dance.html?style=hiphop).
 * Hai nhân vật chibi: một quay mặt vào camera, một nghiêng 3/4 để thấy động tác trước / sau.
 * Tham số: style = dance | hiphop | bar · t = đứng yên ở phách này (chụp ảnh) · speed = tốc độ (1 = 120 BPM)
 *   · grid = n: bảng dáng đứng yên, mỗi hàng một đoạn, n cột chia đều 2 phách của đoạn (soi từng dáng)
 *   · side = 1: bảng nhìn nghiêng 3/4 thay vì nhìn thẳng.
 */
import * as THREE from "three";
import { POSE_BAR, POSE_DANCE, POSE_HIPHOP, randomLook, type Look } from "../../shared/config.ts";
import { DANCE_BPM } from "../../shared/emotes.ts";
import { incenseStep } from "../../shared/incense.ts";
import { ChibiRenderer } from "./avatarChibi.ts";
import type { Avatar } from "./avatars.ts";
import { bodyPose, danceLoopBeats, newBodyPose } from "./emotePose.ts";

const q = new URLSearchParams(location.search);
const STYLES: Record<string, number> = { dance: POSE_DANCE, hiphop: POSE_HIPHOP, bar: POSE_BAR };
const style = STYLES[q.get("style") ?? "hiphop"] ?? POSE_HIPHOP;
const fixedBeat = q.has("t") ? Number(q.get("t")) : null;
const speed = Number(q.get("speed") ?? 1) || 1;
const grid = Number(q.get("grid") ?? 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf3e3cf);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a6a4a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(2, 5, 4);
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshLambertMaterial({ color: 0xd9b48a }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
camera.position.set(0, 1.1, 5.2);
camera.lookAt(0, 0.62, 0);

const chibi = new ChibiRenderer(scene, 4);
const look: Look = { ...randomLook(), topType: 0, bag: 0, accessory: 0, hairStyle: 1, topColor: 0, bottomType: 1, bottomColor: 8 };
const mk = (slot: number, x: number, yaw: number): Avatar => ({
  slot, x, z: 0, yaw, speed: 0, phase: 0, look, grow: 1, dist: 0, initialized: true, pose: style, emote: 0, emoteT: 0, danceAt: 0,
  ax: x, az: 0, rite: incenseStep(0, x, 0),
});
const avatars = [mk(0, -0.75, 0), mk(1, 0.85, -0.95)];
chibi.setUsed(avatars.length);
for (const a of avatars) chibi.applyLook(a);

const hud = document.getElementById("hud")!;
const pose = newBodyPose();
const t0 = performance.now();

/** Bảng dáng: vẽ từng ô bằng viewport riêng (một nhân vật, đổi dáng giữa các lần vẽ). */
function drawGrid() {
  const loop = danceLoopBeats(style), rows = loop / 2, cols = grid;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  renderer.setScissorTest(true);
  renderer.autoClear = true;
  const cw = w / cols, ch = h / rows;
  camera.aspect = cw / ch;
  camera.fov = 30;
  camera.position.set(0, 1.0, 4.4);
  camera.lookAt(0, 0.78, 0);
  camera.updateProjectionMatrix();
  const a = { ...avatars[0], x: 0, yaw: q.get("side") ? -0.95 : 0 };
  chibi.write(avatars[1], newBodyPose(), -50); // nhân vật thứ hai ra khỏi khung
  const labels: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const beat = 2 * r + (2 * c) / cols;
      bodyPose(pose, a.pose, 0, 0, 0, 0, beat, 0);
      chibi.write(a, pose, 0);
      chibi.markDirty();
      const x = c * cw, y = h - (r + 1) * ch;
      renderer.setViewport(x, y, cw, ch);
      renderer.setScissor(x, y, cw, ch);
      renderer.render(scene, camera);
      labels.push(`<span style="position:fixed;left:${x + 4}px;top:${r * ch + 2}px;font:11px system-ui;color:#555">${beat.toFixed(2)}</span>`);
    }
  }
  hud.outerHTML = labels.join("");
}

function frame() {
  if (grid) { drawGrid(); return; }
  const w = innerWidth, h = innerHeight;
  if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const beat = fixedBeat ?? (((performance.now() - t0) / 60000) * DANCE_BPM * speed);
  for (const a of avatars) {
    bodyPose(pose, a.pose, 0, 0, 0, 0, beat, 0);
    chibi.write(a, pose, 0);
  }
  chibi.markDirty();
  const loop = danceLoopBeats(style);
  const inLoop = ((beat % loop) + loop) % loop;
  hud.innerHTML = `Phách <b>${(Math.floor(inLoop) + 1)}</b> / ${loop} · đoạn <b>${Math.floor(inLoop / 2) + 1}</b>`;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
