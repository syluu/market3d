import * as THREE from "three";
import { Parts, unit } from "./meshParts.ts";
import { SHOOT_BACK_Z, SHOOT_BOOTH, SHOOT_COUNTER_Z, SHOOT_HALF_W, SHOOT_NEAR } from "../../shared/shootingGallery.ts";
import type { ShootingGame, ShootResult } from "./shootingGame.ts";

/**
 * Gian bắn bia ở đầu chợ, bên trái lối đi (shared/shootingGallery.ts). Đứng gần → nút "🔫 Bắn bia (F)".
 * Bấm thì mới tải code trò (shootingGame.ts, import động) và mở lớp canvas 2D phủ kín màn hình. Trong lúc chơi
 * `active` = true và main.ts bỏ qua cả khung hình chợ 3D (không vẽ, không cập nhật) cho tới khi thôi chơi.
 *
 * Chi phí trong chợ (không tăng theo số người): 2 draw call — gian gộp một geometry màu đỉnh (Lambert), biển tên
 * "BẮN BIA" (một texture canvas 512 × 128). Camera ở xa > HIDE_FAR m thì ẩn cả gian.
 * Kỷ lục lưu ở máy (localStorage); chưa có bảng điểm chung.
 */

const HIDE_FAR = 65;
const BEST_KEY = "shootingGallery.best";

export interface ShootingGalleryHost {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  pos(): { x: number; z: number } | null;
  /** Được chơi không (đã vào chợ, không ngồi, không mở popup, không đang ném vòng…). */
  canPlay(): boolean;
  /** Tên hiện trong trò. */
  name(): string;
  note(text: string): void;
  /** Quay nhân vật về phía gian khi bắt đầu chơi. */
  face(yaw: number): void;
  /** Bật / tắt chợ 3D (main.ts ngừng vẽ khi đang chơi). */
  onActive(active: boolean): void;
  /** Chơi xong một lượt (ví dụ: hoan hô khi được nhiều điểm). */
  onFinish(r: ShootResult): void;
  /** Admin có bật trò bắn bia không (tab "Trò chơi"). Tắt: nút thành "tạm đóng", đang chơi thì thôi. */
  enabled(): boolean;
}

export interface ShootingGallery {
  readonly group: THREE.Group;
  readonly active: boolean;
  readonly near: boolean;
  /** Trò đang mở (test tự động). */
  readonly game: ShootingGame | null;
  start(): Promise<void>;
  stop(): void;
  update(): void;
}

// ---------- Gian (tĩnh, một geometry) ----------
function buildBooth(): THREE.BufferGeometry {
  const P = new Parts();
  const RED = 0xd7263d, WHITE = 0xf4f1ea, WOOD = 0xa86a3c, DARK = 0x5b3a24, GOLD = 0xffd43b;
  const W = SHOOT_HALF_W, ZC = SHOOT_COUNTER_Z, ZB = SHOOT_BACK_Z;
  // Sàn gỗ, quầy (thân + mặt), vách sau.
  P.box(DARK, [0, 0.03, (ZC + ZB) / 2], [2 * W, 0.06, ZB - ZC + 0.4]);
  P.box(WOOD, [0, 0.5, ZC + 0.15], [2 * W, 1.0, 0.3]);
  P.box(0xc8864d, [0, 1.03, ZC + 0.15], [2 * W + 0.1, 0.06, 0.42]);
  for (let i = 0; i < 6; i++) P.box(i % 2 ? WHITE : RED, [-W + (i + 0.5) * (2 * W / 6), 0.55, ZC - 0.005], [2 * W / 6, 0.7, 0.01]);
  P.box(0x4a2e1b, [0, 1.6, ZB], [2 * W, 3.2, 0.12]);
  // Cột bốn góc.
  for (const x of [-W + 0.08, W - 0.08]) for (const z of [ZC + 0.05, ZB]) P.box(0x7a4a2a, [x, 1.6, z], [0.14, 3.2, 0.14]);
  // Vách hai bên (thấp, để vẫn nhìn được vào gian từ lối đi chéo).
  for (const x of [-W, W]) P.box(0x6b4226, [x, 1.0, (ZC + ZB) / 2], [0.08, 2.0, ZB - ZC]);
  // Mái sọc đỏ trắng, dốc ra phía trước.
  const n = 8, sw = (2 * W + 0.3) / n;
  for (let i = 0; i < n; i++) {
    P.box(i % 2 ? WHITE : RED, [-W - 0.15 + (i + 0.5) * sw, 3.35, (ZC + ZB) / 2 - 0.15], [sw, 0.08, ZB - ZC + 0.7], [-0.18, 0, 0]);
    // Diềm mép trước.
    P.box(i % 2 ? WHITE : RED, [-W - 0.15 + (i + 0.5) * sw, 3.32, ZC - 0.48], [sw, 0.26, 0.04]);
  }
  // Ba thanh ray, bia tròn nhiều vòng và một quả bom trên ray (nhìn từ lối đi).
  const rails = [{ y: 1.35, z: ZB - 0.25, k: 0.8 }, { y: 1.9, z: ZB - 0.18, k: 0.7 }, { y: 2.45, z: ZB - 0.12, k: 0.6 }];
  rails.forEach((rl, ri) => {
    P.box(0x2b1a10, [0, rl.y, rl.z], [2 * W - 0.2, 0.06, 0.08]);
    for (let j = 0; j < 4; j++) {
      const x = -W + 0.45 + j * ((2 * W - 0.9) / 3) + (ri % 2 ? 0.25 : 0), r = 0.2 * rl.k;
      if (x > W - 0.3) continue;
      const cy = rl.y + 0.08 + r + 0.12;
      P.box(0x5a3a1e, [x, rl.y + 0.12, rl.z], [0.03, 0.2, 0.03]);
      if ((ri + j) % 4 === 3) {
        P.add(unit.ico(1), 0x1e1e24, [x, cy, rl.z], [0, 0, 0], [r * 1.7, r * 1.7, r * 1.7]);
        P.add(unit.cyl(6), GOLD, [x + r * 0.4, cy + r * 0.9, rl.z], [0, 0, 0.6], [0.03, 0.12, 0.03]);
        continue;
      }
      ([[1, RED], [0.78, WHITE], [0.56, RED], [0.34, GOLD]] as const).forEach(([f, c], k) =>
        P.add(unit.cyl(16), c, [x, cy, rl.z - 0.05 - k * 0.006], [Math.PI / 2, 0, 0], [2 * r * f, 0.02, 2 * r * f]));
    }
  });
  // Hai khẩu súng gỗ đặt trên quầy.
  for (const x of [-0.55, 0.55]) {
    P.box(0x3a3a44, [x, 1.1, ZC + 0.15], [0.05, 0.05, 0.42], [0, x > 0 ? 0.2 : -0.2, 0]);
    P.box(0x8a5530, [x - (x > 0 ? 0.04 : -0.04), 1.1, ZC - 0.02], [0.08, 0.07, 0.2], [0, x > 0 ? 0.2 : -0.2, 0]);
  }
  // Vòng tròn chỗ đứng.
  P.add(new THREE.RingGeometry(0.3, 0.38, 24).rotateX(-Math.PI / 2), 0xffd34d, [0, 0.014, 0]);
  return P.build()!;
}

function buildSign(): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2b1a10"; g.fillRect(0, 0, 512, 128);
  g.fillStyle = "#ffd43b"; g.fillRect(6, 6, 500, 116);
  g.fillStyle = "#d7263d"; g.fillRect(14, 14, 484, 100);
  g.font = "900 72px 'Be Vietnam Pro', system-ui, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#fff";
  g.fillText("🎯 BẮN BIA", 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: tex }));
  // Mặt phẳng nhìn về +z; xoay 180° để nhìn ra lối đi (−z cục bộ).
  m.rotation.y = Math.PI;
  m.position.set(0, 3.7, SHOOT_COUNTER_Z - 0.5);
  return m;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function createShootingGallery(h: ShootingGalleryHost): ShootingGallery {
  const group = new THREE.Group();
  group.position.set(SHOOT_BOOTH.x, 0, SHOOT_BOOTH.z);
  group.rotation.y = SHOOT_BOOTH.yaw;
  group.add(new THREE.Mesh(buildBooth(), new THREE.MeshLambertMaterial({ vertexColors: true })));
  group.add(buildSign());
  h.scene.add(group);
  group.updateMatrixWorld(true);

  const actions = el("div", "ring-actions sg-actions hidden");
  const btn = el("button", "seat-btn sg-btn", "🔫 Bắn bia (F)");
  btn.type = "button";
  btn.title = "Gian bắn bia: 60 giây, bắn càng nhiều bia càng tốt";
  actions.append(btn);
  document.body.append(actions);

  let active = false, near = false, loading = false;
  let game: ShootingGame | null = null;
  let best = Number(localStorage.getItem(BEST_KEY)) || 0;

  async function start() {
    if (!h.enabled()) { h.note("Gian bắn bia đang tạm đóng"); return; }
    const p = h.pos();
    if (active || loading || !h.canPlay() || !p || Math.hypot(p.x - SHOOT_BOOTH.x, p.z - SHOOT_BOOTH.z) > SHOOT_NEAR) return;
    loading = true;
    btn.textContent = "⏳ Đang mở…";
    try {
      const { createShootingGame } = await import("./shootingGame.ts");
      if (!h.canPlay() || !h.enabled()) return;
      active = true;
      h.face(SHOOT_BOOTH.yaw);
      actions.classList.add("hidden");
      near = false;
      h.onActive(true);
      game = createShootingGame({
        name: h.name(),
        best,
        onFinish: (r) => {
          if (r.score > best) { best = r.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* riêng tư */ } }
          h.onFinish(r);
        },
        onExit: stop,
      });
    } catch {
      h.note("Không mở được trò bắn bia, thử lại sau");
    } finally {
      loading = false;
      shownOpen = null; // update() vẽ lại nút theo trạng thái bật / tắt
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    game?.destroy();
    game = null;
    h.onActive(false);
  }

  btn.addEventListener("click", () => void start());

  /** Trạng thái bật / tắt đang hiện trên nút (null = cần vẽ lại). */
  let shownOpen: boolean | null = null;

  function update() {
    const open = h.enabled();
    if (active && !open) { stop(); h.note("Gian bắn bia vừa tạm đóng"); }
    if (open !== shownOpen && !loading) {
      shownOpen = open;
      btn.disabled = !open;
      btn.classList.toggle("closed", !open);
      btn.textContent = open ? "🔫 Bắn bia (F)" : "🔒 Bắn bia tạm đóng";
    }
    const cp = h.camera.position;
    group.visible = Math.hypot(cp.x - SHOOT_BOOTH.x, cp.z - SHOOT_BOOTH.z) < HIDE_FAR;
    const p = h.pos();
    const nearNow = !active && !!p && h.canPlay() && Math.hypot(p.x - SHOOT_BOOTH.x, p.z - SHOOT_BOOTH.z) <= SHOOT_NEAR;
    if (nearNow !== near) { near = nearNow; actions.classList.toggle("hidden", !near); }
  }

  return {
    group,
    get active() { return active; },
    get near() { return near; },
    get game() { return game; },
    start, stop, update,
  };
}
