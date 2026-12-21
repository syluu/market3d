import * as THREE from "three";
import { Parts, unit, type V3 } from "./meshParts.ts";
import {
  BOTTLES, RING_BOOTH, RT, TOSS_LANES, TOSS_NEAR, clampAim, flightPoint, laneLocalX, laneSpot, powerAt, powerFor, restY, tossOutcome,
  verdict, type Judge, type TossBoard, type TossEntry, type TossLaneMsg, type TossResMsg,
} from "../../shared/ringToss.ts";
import { clockVn, vnDayStart } from "../../shared/events.ts";
import { playRingDrop, playRingHit, playRingRim, playWhoosh } from "./sfx.ts";
import { h as hEl, openModal } from "./modal.ts";

/**
 * Gian ném vòng cổ chai ở lối vào chợ (bên phải lối đi, giữa hòm công đức và lều Tarot), 3 làn cho 3 người ném cùng lúc.
 * Bấm "Ném vòng" → server giữ một làn trống + seed của lượt (MarketRoom "tossStart") → tự đi vào vạch → chỉ vào chai, giữ cho
 * thanh lực chạy, thả để ném. Mỗi cú ném gửi lực + góc lên server; client tự tính kết quả bằng cùng hàm và seed
 * (shared/ringToss.ts) nên vẽ ngay, server tính điểm thật và ghi bảng điểm (điểm cao nhất + 10 lượt gần nhất) treo trên mái gian.
 * Người khác không thấy vòng bay của mình (chỉ thấy đứng ở làn).
 *
 * Chi phí vẽ (không tăng theo số người): 1) gian hàng + 27 chai gộp một geometry màu đỉnh; 2) bảng điểm (texture canvas, vẽ lại
 * khi bảng đổi); 3) các vòng của mình: InstancedMesh 5 vòng. Camera ở xa > HIDE_FAR m thì ẩn cả gian.
 * Không vật lý: đường bay tính một lần lúc ném, mỗi khung hình chỉ nội suy vị trí vòng đang bay.
 *
 * Toạ độ cục bộ của gian: gốc = chỗ đứng làn giữa, +z = hướng ném (d), +x = bên trái người ném; mỗi làn lệch laneLocalX(i).
 * Toạ độ trong một làn: −x = lat (bên phải).
 */

/** Rời chỗ ném quá chừng này (đi bằng phím / joystick) thì thôi chơi. */
const LEAVE = 0.45;
const HIDE_FAR = 65;
const HAND: V3 = [-0.28, 1.25, 0.35];
const RING_R = 0.11, RING_TUBE = 0.024;
const RING_COLORS = [0xff4d4d, 0xffc928, 0x3f8cff, 0x34c46a, 0xff6ad5];
const BEST_KEY = "ringToss.best";
/** Nửa bề ngang gian (3 làn). */
const W = laneLocalX(TOSS_LANES - 1) + 0.95;
/** Bảng điểm trên mái: kích thước (m) và độ phân giải canvas. */
const BOARD_W = 3.3, BOARD_H = 2.35, BOARD_PX_W = 1024, BOARD_PX_H = Math.round((1024 * BOARD_H) / BOARD_W);
const BOARD_Y = 3.15;

interface Seg { from: V3; to: V3; arc: number; dur: number }
interface Ring {
  segs: Seg[];
  seg: number;
  t: number;
  spin: number;
  /** Nghiêng lúc nằm yên (vòng trượt nằm hơi lệch cho tự nhiên). */
  tilt: [number, number];
  result: Judge;
  /** Đã báo kết quả (âm thanh, chữ) chưa. */
  told: boolean;
}

export interface RingTossHost {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  /** Vị trí nhân vật của mình (null nếu chưa vào chợ). */
  pos(): { x: number; z: number } | null;
  /** Đang được chơi không (đã vào chợ, không ngồi, không mở popup, không chọn trang phục…). */
  canPlay(): boolean;
  /** Tự đi tới (x, z); trả về đích để so với arrived(). */
  walkTo(x: number, z: number): object;
  /** Đích vừa đi tới (null nếu chưa tới) và đích đang đi (null nếu đứng yên). */
  arrived(): object | null;
  target(): object | null;
  clearArrived(): void;
  /** Quay mặt nhân vật về hướng ném; đặt hướng camera đi theo khi thôi chơi. */
  face(yaw: number): void;
  setCamYaw(yaw: number): void;
  note(text: string): void;
  cheer(): void;
  /** Gửi message lên room; false nếu đang mất kết nối. */
  send(type: string, data?: unknown): boolean;
  /** Admin có bật trò ném vòng không (tab "Trò chơi"). Tắt: nút thành "tạm đóng", đang chơi thì thôi. */
  enabled(): boolean;
}

export interface RingToss {
  /** Cả gian (test / đo hiệu năng). */
  readonly group: THREE.Group;
  /** Lần ném gần nhất (test). */
  readonly lastShot: object | null;
  readonly active: boolean;
  /** Làn đang giữ (−1 = không). */
  readonly lane: number;
  /** Đang đứng gần, hiện nút "Ném vòng". */
  readonly near: boolean;
  start(): void;
  stop(): void;
  /** Mỗi khung hình (sau khi di chuyển nhân vật). */
  update(dt: number): void;
  /** Đang chơi: đặt camera sau lưng người ném, nhìn vào bàn chai. */
  updateCamera(dt: number): void;
  /** Phím lúc đang chơi; true = đã xử lý (main không dùng phím đó nữa). */
  keydown(e: KeyboardEvent): boolean;
  /** Message từ room. */
  onLane(m: TossLaneMsg): void;
  onDenied(text: string): void;
  onResult(m: TossResMsg): void;
  setBoard(b: TossBoard): void;
  /** Chạm / nhấp vào bảng điểm trên mái gian? */
  boardAt(clientX: number, clientY: number): boolean;
  /** Popup bảng điểm (chữ to, dễ đọc trên điện thoại). */
  openBoard(): void;
}

// ---------- Gian hàng (tĩnh, một geometry) ----------
function buildBooth(): THREE.BufferGeometry {
  const P = new Parts();
  const Z0 = 3.2, Z1 = 6.05;
  const RED = 0xe23b3b, WHITE = 0xfaf7f0, WOOD = 0xb07a45, DARK = 0x6e4a2b, GOLD = 0xf2c14e;
  // Sàn gỗ dưới gian.
  P.box(WOOD, [0, 0.03, (Z0 + Z1) / 2], [2 * W, 0.06, Z1 - Z0]);
  const glass = [0x2e8b57, 0x8b5a2b, 0x3f7fbf];
  for (let lane = 0; lane < TOSS_LANES; lane++) {
    const ox = laneLocalX(lane);
    // Bàn 3 bậc phủ khăn sọc, mỗi bậc một hàng chai.
    RT.ROWS.forEach((d, i) => {
      const h = RT.STEP_Y[i], z0 = d - 0.25, z1 = i === RT.ROWS.length - 1 ? d + 0.3 : d + 0.25;
      P.box(WHITE, [ox, h / 2, (z0 + z1) / 2], [2 * RT.TABLE_HALF_W + 0.1, h, z1 - z0]);
      P.box(RED, [ox, h + 0.005, (z0 + z1) / 2], [2 * RT.TABLE_HALF_W + 0.14, 0.02, z1 - z0 + 0.02]);
      const n = 8, w = (2 * RT.TABLE_HALF_W + 0.1) / n;
      for (let k = 0; k < n; k += 2) P.box(RED, [ox - RT.TABLE_HALF_W - 0.05 + w * (k + 0.5), h / 2, z0 - 0.006], [w, h, 0.012]);
    });
    // 9 chai: thân, vai (nón), cổ, nắp, nhãn.
    BOTTLES.forEach((b, i) => {
      const y = RT.STEP_Y[b.row], x = ox - b.lat, z = b.d, c = glass[(i + b.row + lane) % glass.length];
      P.add(unit.cyl(10), c, [x, y + RT.BOTTLE_BODY_H / 2, z], [0, 0, 0], [0.2, RT.BOTTLE_BODY_H, 0.2]);
      P.add(unit.cone(10), c, [x, y + RT.BOTTLE_BODY_H + 0.04, z], [0, 0, 0], [0.2, 0.08, 0.2]);
      P.add(unit.cyl(8), c, [x, y + RT.BOTTLE_H - 0.04, z], [0, 0, 0], [0.06, 0.1, 0.06]);
      P.add(unit.cyl(8), GOLD, [x, y + RT.BOTTLE_H, z], [0, 0, 0], [0.07, 0.025, 0.07]);
      P.box(0xffffff, [x, y + 0.11, z - 0.1], [0.12, 0.08, 0.005]);
    });
    // Vạch ném, vòng tròn chỗ đứng, số làn trên vạch, ghế đẩu có chồng vòng bên trái.
    P.box(0xffffff, [ox, 0.012, 0.5], [1.4, 0.012, 0.08]);
    P.add(new THREE.RingGeometry(0.3, 0.38, 24).rotateX(-Math.PI / 2), 0xffd34d, [ox, 0.014, 0]);
    for (let k = 0; k <= lane; k++) P.add(unit.cyl(8), 0xffd34d, [ox + (k - lane / 2) * 0.16, 0.014, 0.75], [0, 0, 0], [0.1, 0.01, 0.1]);
    P.add(unit.cyl(10), DARK, [ox + 0.8, 0.3, 1.0], [0, 0, 0], [0.4, 0.6, 0.4]);
    RING_COLORS.forEach((c, i) => P.add(new THREE.TorusGeometry(RING_R, RING_TUBE, 5, 14).rotateX(Math.PI / 2), c,
      [ox + 0.8 + (i % 2) * 0.03, 0.62 + i * 0.035, 1.0], [0.05 * (i - 2), i, 0]));
  }
  // Vách ngăn thấp giữa các làn.
  for (let lane = 0; lane < TOSS_LANES - 1; lane++) {
    const x = (laneLocalX(lane) + laneLocalX(lane + 1)) / 2;
    P.box(0xe8d3b0, [x, 0.65, 4.5], [0.04, 1.3, 2.0]);
    P.box(RED, [x, 1.32, 4.5], [0.07, 0.06, 2.02]);
  }
  // Cột, mái sọc, diềm lượn sóng.
  for (const sx of [-1, 1]) for (const z of [Z0 + 0.05, Z1 - 0.05]) P.add(unit.cyl(6), WHITE, [sx * (W - 0.08), 1.45, z], [0, 0, 0], [0.1, 2.9, 0.1]);
  const stripes = 16;
  for (let k = 0; k < stripes; k++) {
    const w = (2 * W + 0.3) / stripes, x = -W - 0.15 + w * (k + 0.5);
    P.box(k % 2 ? WHITE : RED, [x, 2.98, (Z0 + Z1) / 2 - 0.1], [w, 0.06, Z1 - Z0 + 0.5], [-0.08, 0, 0]);
    P.add(unit.cyl(8), k % 2 ? WHITE : RED, [x, 2.72, Z0 - 0.35], [Math.PI / 2, 0, 0], [w, 0.04, 0.3]);
  }
  // Vách sau + hai kệ thú bông làm quà.
  P.box(0xfff0d6, [0, 1.5, Z1 + 0.02], [2 * W, 2.9, 0.06]);
  for (let k = 0; k < 11; k++) P.box(k % 2 ? 0xffd6a5 : 0xfff0d6, [-W + 0.25 + k * ((2 * W - 0.5) / 10), 1.5, Z1 - 0.02], [0.25, 2.9, 0.01]);
  const plush = [0xf28db2, 0x9ad0ec, 0xf9d56e, 0xb39ddb, 0x8fd694, 0xffab76];
  [1.55, 2.2].forEach((y, r) => {
    P.box(DARK, [0, y - 0.04, Z1 - 0.18], [2 * W - 0.2, 0.05, 0.32]);
    for (let k = 0; k < 8; k++) {
      const x = -W + 0.45 + k * ((2 * W - 0.9) / 7), c = plush[(k + r * 2) % plush.length], z = Z1 - 0.2;
      P.add(unit.ico(1), c, [x, y + 0.15, z], [0, 0, 0], [0.28, 0.26, 0.22]);
      P.add(unit.ico(1), c, [x, y + 0.38, z - 0.02], [0, 0, 0], [0.22, 0.2, 0.2]);
      for (const e of [-1, 1]) P.add(unit.ico(0), c, [x + e * 0.08, y + 0.48, z - 0.02], [0, 0, 0], [0.08, 0.08, 0.06]);
      P.add(unit.ico(0), 0x3a2a20, [x, y + 0.37, z - 0.12], [0, 0, 0], [0.04, 0.03, 0.02]);
    }
  });
  // Bóng đèn tròn dọc diềm mái.
  const nb = 15;
  for (let k = 0; k < nb; k++) P.add(unit.ico(0), [0xfff1c9, 0xffd34d][k % 2], [-W + 0.2 + k * ((2 * W - 0.4) / (nb - 1)), 2.6, Z0 - 0.38], [0, 0, 0], [0.09, 0.09, 0.09]);
  // Hai cột đỡ bảng điểm trên mái.
  for (const sx of [-1, 1]) P.box(DARK, [sx * (BOARD_W / 2 - 0.3), BOARD_Y - 0.2, 3.25], [0.08, 0.6, 0.08]);
  return P.build()!;
}

// ---------- Bảng điểm ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** "20:15" nếu trong hôm nay (giờ Việt Nam), không thì "08/12". */
function whenText(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  if (vnDayStart(t) === vnDayStart(now)) return clockVn(t);
  const d = new Date(t + 7 * 3_600_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function fit(g: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (g.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  return s + "…";
}

function drawBoard(c: HTMLCanvasElement, b: TossBoard) {
  const g = c.getContext("2d")!;
  const Wd = c.width, Ht = c.height, F = "'Be Vietnam Pro', system-ui, sans-serif";
  const grd = g.createLinearGradient(0, 0, 0, Ht);
  grd.addColorStop(0, "#2b1d3a"); grd.addColorStop(1, "#1a1426");
  g.fillStyle = grd;
  g.fillRect(0, 0, Wd, Ht);
  g.strokeStyle = "#f2c14e"; g.lineWidth = 10;
  g.strokeRect(5, 5, Wd - 10, Ht - 10);
  // Đầu bảng: tên trò chơi.
  g.fillStyle = "#e23b3b";
  g.fillRect(10, 10, Wd - 20, 104);
  g.textBaseline = "middle"; g.textAlign = "center";
  g.fillStyle = "#ffe08a"; g.font = `800 58px ${F}`;
  g.fillText("🎯 NÉM VÒNG", Wd / 2, 52);
  g.fillStyle = "#fff"; g.font = `600 22px ${F}`;
  g.fillText("Lọt cổ chai: hàng gần 1 · giữa 2 · xa 3 điểm", Wd / 2, 96);
  // Kỷ lục (ghim trên đầu).
  const y0 = 130;
  g.fillStyle = "#f2c14e";
  g.fillRect(24, y0, Wd - 48, 92);
  g.fillStyle = "#3a2600"; g.textAlign = "left";
  g.font = `700 24px ${F}`;
  g.fillText("👑 KỶ LỤC", 44, y0 + 28);
  if (b.top) {
    g.font = `800 40px ${F}`;
    g.fillText(fit(g, b.top.name, Wd - 380), 44, y0 + 64);
    g.textAlign = "right";
    g.font = `800 46px ${F}`;
    g.fillText(`${b.top.score} điểm`, Wd - 44, y0 + 50);
  } else {
    g.font = `600 30px ${F}`;
    g.fillText("Chưa có ai — bạn là người đầu tiên!", 44, y0 + 64);
  }
  // 10 lượt gần nhất.
  const y1 = y0 + 116;
  g.textAlign = "left"; g.fillStyle = "#c9b8ff"; g.font = `700 24px ${F}`;
  g.fillText("10 LƯỢT GẦN NHẤT", 44, y1);
  const rowH = (Ht - y1 - 40) / 10;
  g.font = `600 28px ${F}`;
  for (let i = 0; i < 10; i++) {
    const e = b.recent[i], y = y1 + 34 + i * rowH;
    if (i % 2 === 0) { g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(24, y - rowH / 2 + 2, Wd - 48, rowH - 4); }
    if (!e) continue;
    g.fillStyle = "#9b8fb8"; g.textAlign = "left";
    g.fillText(whenText(e.at), 44, y);
    g.fillStyle = "#fff";
    g.fillText(fit(g, e.name, Wd - 470), 150, y);
    g.textAlign = "right";
    g.fillStyle = e.score >= 9 ? "#ffd34d" : e.score > 0 ? "#fff" : "#9b8fb8";
    g.fillText(`${e.score} điểm`, Wd - 150, y);
    g.fillStyle = "#9b8fb8";
    g.fillText(`${e.hits}/5`, Wd - 44, y);
  }
}

// ---------- HUD ----------
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function createRingToss(h: RingTossHost): RingToss {
  const group = new THREE.Group();
  group.position.set(RING_BOOTH.x, 0, RING_BOOTH.z);
  group.rotation.y = RING_BOOTH.yaw;
  const booth = new THREE.Mesh(buildBooth(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(booth);
  // Bảng điểm trên mái, quay về phía người ném, nghiêng nhẹ xuống.
  const boardCanvas = document.createElement("canvas");
  boardCanvas.width = BOARD_PX_W; boardCanvas.height = BOARD_PX_H;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 4;
  const boardHolder = new THREE.Object3D();
  boardHolder.position.set(0, BOARD_Y + BOARD_H / 2, 3.2);
  boardHolder.rotation.y = Math.PI;
  const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), new THREE.MeshBasicMaterial({ map: boardTex }));
  boardMesh.rotation.x = 0.12;
  boardHolder.add(boardMesh);
  group.add(boardHolder);
  // Làn đang chơi: các vòng của mình nằm trong khung của làn.
  const laneObj = new THREE.Object3D();
  group.add(laneObj);
  const ringGeo = new THREE.TorusGeometry(RING_R, RING_TUBE, 6, 18).rotateX(Math.PI / 2);
  const rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), RT.RINGS);
  RING_COLORS.forEach((c, i) => rings.setColorAt(i, new THREE.Color(c)));
  rings.count = 0;
  rings.frustumCulled = false; // vòng bay ra ngoài hình bao lúc dựng
  laneObj.add(rings);
  h.scene.add(group);
  group.updateMatrixWorld(true);

  let board: TossBoard = { top: null, recent: [] };
  const redrawBoard = () => { drawBoard(boardCanvas, board); boardTex.needsUpdate = true; };
  redrawBoard();
  void document.fonts?.ready.then(redrawBoard);

  // HUD
  const coarse = matchMedia("(pointer: coarse)").matches;
  const actions = el("div", "ring-actions hidden");
  const btn = el("button", "seat-btn ring-btn", "🎯 Ném vòng (E)");
  btn.type = "button";
  btn.title = "Gian ném vòng: lọt cổ chai nhận điểm";
  const boardBtn = el("button", "seat-btn ring-board-btn", "🏆 Bảng điểm");
  boardBtn.type = "button";
  boardBtn.title = "Kỷ lục và 10 lượt chơi gần nhất";
  actions.append(btn, boardBtn);
  const hud = el("div", "rt-hud hidden");
  const top = el("div", "rt-top");
  const dots = el("span", "rt-rings");
  const scoreEl = el("b", "rt-score");
  const bestEl = el("span", "rt-best");
  const exit = el("button", "rt-exit", "✕ Thôi");
  exit.type = "button";
  top.append(dots, scoreEl, bestEl, exit);
  const rec = el("div", "rt-rec");
  const hint = el("div", "rt-hint", coarse
    ? "Chạm vào chai muốn ném, <b>giữ ngón tay</b> cho thanh lực chạy, <b>nhấc ra</b> để ném"
    : "Rê chuột chọn chai · <b>giữ chuột</b> (hoặc Space) cho thanh lực chạy · <b>thả ra</b> để ném · Esc: thôi");
  hud.append(top, rec, hint);
  const power = el("div", "rt-power hidden");
  const fill = el("div", "rt-fill");
  power.append(fill);
  RT.ROWS.forEach((d, i) => {
    const m = el("div", "rt-mark", `<span>${RT.POINTS[i]}đ</span>`);
    m.style.bottom = `${powerFor(d) * 100}%`;
    power.append(m);
  });
  const pop = el("div", "rt-pop hidden");
  const result = el("div", "rt-result hidden");
  document.body.append(actions, hud, power, pop, result);

  let active = false, near = false;
  /** Trạng thái bật / tắt đang hiện trên nút. */
  let shownOpen = true;
  /** Làn server giữ cho mình (−1 = chưa) và seed của lượt đang chơi (null = chưa có / lượt đã xong, chờ server). */
  let lane = -1;
  let seed: number | null = null;
  /** Đã gửi tossStart, đang chờ server trả làn (performance.now lúc gửi; 0 = không chờ). */
  let asking = 0;
  let pending: object | null = null;
  let thrown = 0, score = 0, hits = 0, ended = false;
  /** Kết quả server cho lượt vừa xong (để hiện "kỷ lục cả chợ"). */
  let serverDone: TossResMsg | null = null;
  let best = Number(localStorage.getItem(BEST_KEY)) || 0;
  let aim = 0, charging = false, chargeT = 0;
  let lastShot: object | null = null;
  const aimKeys = new Set<string>();
  const flying: Ring[] = [];
  let endTimer = 0;
  let popTimer = 0;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
  let camInit = false;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

  const spot = () => laneSpot(Math.max(0, lane));
  const ringsInHand = () => (active && !ended && seed !== null && thrown < RT.RINGS ? 1 : 0);
  const busy = () => flying.some((r) => r.seg < r.segs.length && r.seg === 0);

  function renderRec() {
    rec.textContent = board.top ? `👑 Kỷ lục chợ: ${board.top.name} · ${board.top.score} điểm` : "👑 Chưa có kỷ lục — ném đi nào!";
  }
  function renderHud() {
    dots.innerHTML = RING_COLORS.map((c, i) => `<i style="--c:#${c.toString(16).padStart(6, "0")}" class="${i < thrown ? "used" : ""}"></i>`).join("");
    scoreEl.textContent = `${score} điểm`;
    bestEl.textContent = `Của bạn: ${best}`;
    renderRec();
  }
  function showPop(text: string, kind: string) {
    pop.textContent = text;
    pop.className = `rt-pop ${kind}`;
    popTimer = 1.3;
  }
  function setRing(i: number, p: V3, tiltX: number, tiltZ: number, spin: number) {
    _e.set(tiltX, spin, tiltZ);
    rings.setMatrixAt(i, _m.compose(_p.set(p[0], p[1], p[2]), _q.setFromEuler(_e), _s));
  }
  function useLane(i: number) {
    lane = i;
    laneObj.position.x = laneLocalX(i);
    laneObj.updateMatrixWorld(true);
  }

  function reset() {
    thrown = 0; score = 0; hits = 0; ended = false; flying.length = 0; endTimer = 0; serverDone = null;
    charging = false; aim = 0;
    rings.count = 0;
    result.classList.add("hidden");
    power.classList.toggle("hidden", !active);
    renderHud();
  }

  function begin() {
    pending = null;
    active = true;
    camInit = false;
    reset();
    h.face(RING_BOOTH.yaw);
    hud.classList.remove("hidden");
    document.body.classList.add("rt-on");
    actions.classList.add("hidden");
  }

  /** Thôi chơi (hoặc thôi đi tới làn): nhả làn trên server. */
  function stop() {
    if (lane >= 0 || asking) h.send("tossStop");
    pending = null;
    asking = 0;
    seed = null;
    lane = -1;
    leaveUi();
  }
  /** Tắt chế độ chơi ở máy mình (camera, HUD). */
  function leaveUi() {
    if (!active) return;
    active = false;
    charging = false;
    aimKeys.clear();
    hud.classList.add("hidden");
    power.classList.add("hidden");
    result.classList.add("hidden");
    pop.classList.add("hidden");
    document.body.classList.remove("rt-on");
    h.setCamYaw(RING_BOOTH.yaw);
    rings.count = thrown; // vòng đã ném vẫn nằm trên bàn đến lượt sau
  }

  /** Bấm "Ném vòng" / "Chơi lại": xin server một làn (giữ làn cũ nếu đang có) và seed của lượt mới. */
  function start() {
    if (!h.enabled()) { h.note("Gian ném vòng đang tạm đóng"); return; }
    if (!h.canPlay() || asking) return;
    if (!h.send("tossStart")) { h.note("Đang mất kết nối, thử lại sau ít giây"); return; }
    asking = performance.now();
  }

  function onLane(m: TossLaneMsg) {
    if (!asking) { h.send("tossStop"); return; } // trả lời muộn sau khi đã thôi
    asking = 0;
    const p = h.pos();
    if (!p || (!active && !h.canPlay())) { h.send("tossStop"); return; }
    seed = m.seed;
    if (active && m.lane === lane) { reset(); return; } // chơi lại ở làn cũ
    leaveUi(); // (hiếm) server đổi sang làn khác: đi sang làn mới
    useLane(m.lane);
    seed = m.seed;
    const s = laneSpot(m.lane);
    if (Math.hypot(p.x - s.x, p.z - s.z) < 0.2) begin();
    else pending = h.walkTo(s.x, s.z);
  }

  function onDenied(text: string) {
    asking = 0;
    h.note(text);
    if (active) stop();
  }

  function onResult(m: TossResMsg) {
    if (!m.done) return;
    serverDone = m;
    if (ended) renderResult(); // panel đã hiện trước khi server trả lời: cập nhật dòng kỷ lục
  }

  function setBoard(b: TossBoard) {
    board = b;
    redrawBoard();
    renderRec();
  }

  /** Ném vòng số `thrown` với lực `pw`: tự tính kết quả (cùng seed với server) để vẽ ngay, gửi lực + góc lên server. */
  function throwRing(pw: number) {
    if (!active || ended || seed === null || thrown >= RT.RINGS) return;
    const { p, j } = tossOutcome(seed, thrown, pw, aim);
    h.send("toss", { power: pw, aim });
    lastShot = { aim, power: pw, ...p, result: j.kind };
    const from: V3 = [HAND[0], HAND[1], HAND[2] + 0.1];
    const segs: Seg[] = [];
    const flyDur = 0.55 + p.d * 0.07, arc = 0.9 + p.d * 0.1;
    let tilt: [number, number] = [0, 0];
    if (j.kind === "hit") {
      const b = BOTTLES[j.bottle], y = RT.STEP_Y[b.row];
      const topP: V3 = [-b.lat, y + RT.BOTTLE_H + 0.03, b.d];
      segs.push({ from, to: topP, arc, dur: flyDur });
      segs.push({ from: topP, to: [-b.lat, y + RT.BOTTLE_BODY_H + 0.03, b.d], arc: 0, dur: 0.16 });
    } else if (j.kind === "rim") {
      const b = BOTTLES[j.bottle], y = RT.STEP_Y[b.row];
      let dx = -p.lat + b.lat, dz = p.d - b.d;
      const n = Math.hypot(dx, dz) || 1;
      dx /= n; dz /= n;
      const rimP: V3 = [-b.lat + dx * 0.12, y + RT.BOTTLE_H + 0.02, b.d + dz * 0.12];
      const off = { d: b.d + dz * 0.42, lat: b.lat - dx * 0.42 };
      segs.push({ from, to: rimP, arc, dur: flyDur });
      segs.push({ from: rimP, to: [-off.lat, restY(off) + RING_TUBE, off.d], arc: 0.18, dur: 0.32 });
      tilt = [(Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3];
    } else {
      segs.push({ from, to: [-p.lat, restY(p) + RING_TUBE, p.d], arc, dur: flyDur });
      tilt = [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12];
    }
    flying.push({ segs, seg: 0, t: 0, spin: Math.random() * 6, tilt, result: j, told: false });
    thrown++;
    playWhoosh();
    renderHud();
  }

  function tell(r: Ring) {
    r.told = true;
    const j = r.result;
    if (j.kind === "hit") {
      score += j.points; hits++;
      playRingHit(j.points);
      showPop(`🎯 Trúng! +${j.points}`, "hit");
    } else if (j.kind === "rim") {
      playRingRim();
      showPop("Suýt nữa! Chạm miệng chai", "rim");
    } else {
      playRingDrop();
      showPop("Trượt rồi", "miss");
    }
    renderHud();
  }

  let personalRecord = false;
  function renderResult() {
    const marketTop = serverDone?.top && score > 0;
    const line = marketTop ? "🏆 Kỷ lục mới của cả chợ! Tên bạn đã lên đầu bảng"
      : personalRecord && score > 0 ? "⭐ Kỷ lục mới của bạn!"
      : board.top ? `Kỷ lục chợ: ${esc(board.top.name)} · ${board.top.score} điểm` : `Kỷ lục của bạn: ${best} điểm`;
    result.innerHTML = `<div class="rt-res-title">${verdict(hits)}</div>
      <div class="rt-res-score"><b>${score}</b> điểm · trúng ${hits}/${RT.RINGS} vòng</div>
      <div class="rt-res-best">${line}</div>
      <div class="rt-res-act"><button type="button" class="rt-again">Chơi lại</button><button type="button" class="rt-quit">Thôi</button></div>`;
    result.querySelector<HTMLButtonElement>(".rt-again")!.onclick = () => start();
    result.querySelector<HTMLButtonElement>(".rt-quit")!.onclick = () => stop();
  }
  function finish() {
    ended = true;
    seed = null; // lượt đã xong: chơi lại phải xin seed mới
    personalRecord = score > best;
    if (personalRecord) { best = score; localStorage.setItem(BEST_KEY, String(best)); }
    renderResult();
    result.classList.remove("hidden");
    power.classList.add("hidden");
    h.note(`🎯 Ném vòng: ${score} điểm (trúng ${hits}/${RT.RINGS} vòng)`);
    if (hits >= 3) h.cheer();
    renderHud();
  }

  // ---------- Nhập liệu ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  /** Ngắm theo độ cao miệng chai hàng giữa: chỉ chuột / ngón tay vào miệng chai nào thì vòng bay về phía chai đó. */
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(RT.STEP_Y[1] + RT.BOTTLE_H));
  function aimAt(clientX: number, clientY: number) {
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, h.camera);
    const hit = ray.ray.intersectPlane(aimPlane, tmp);
    if (!hit) return;
    const l = laneObj.worldToLocal(hit);
    if (l.z > 1) aim = clampAim(Math.atan2(-l.x, l.z));
  }
  const canCharge = () => active && !ended && seed !== null && thrown < RT.RINGS && !busy();
  function beginCharge() { if (canCharge() && !charging) { charging = true; chargeT = 0; } }
  function release() {
    if (!charging) return;
    charging = false;
    throwRing(powerAt(chargeT));
  }
  let downId = -1;
  h.canvas.addEventListener("pointerdown", (e) => {
    if (!active || (e.pointerType === "mouse" && e.button !== 0)) return;
    downId = e.pointerId;
    try { h.canvas.setPointerCapture(e.pointerId); } catch { /* ngón tay đã nhấc ra */ }
    aimAt(e.clientX, e.clientY);
    beginCharge();
  });
  h.canvas.addEventListener("pointermove", (e) => {
    if (!active) return;
    if (e.pointerType === "mouse" || e.pointerId === downId) aimAt(e.clientX, e.clientY);
  });
  h.canvas.addEventListener("pointerup", (e) => {
    if (e.pointerId !== downId) return;
    downId = -1;
    release();
  });
  h.canvas.addEventListener("pointercancel", (e) => { if (e.pointerId === downId) { downId = -1; charging = false; } });
  addEventListener("keyup", (e) => {
    if (e.code === "Space" && active) release();
    aimKeys.delete(e.key.toLowerCase());
  });
  addEventListener("blur", () => { charging = false; aimKeys.clear(); });
  btn.addEventListener("click", start);
  boardBtn.addEventListener("click", () => openBoard());
  exit.addEventListener("click", stop);

  function keydown(e: KeyboardEvent): boolean {
    if (!active) return false;
    const k = e.key.toLowerCase();
    if (k === "escape") { stop(); return true; }
    if (e.code === "Space") { e.preventDefault(); if (!e.repeat) beginCharge(); return true; }
    if (k === "enter" && ended) { start(); return true; }
    if (["a", "d", "arrowleft", "arrowright"].includes(k)) { e.preventDefault(); aimKeys.add(k); return true; }
    return false;
  }

  // ---------- Bảng điểm: chạm để xem to ----------
  const boardRay = new THREE.Raycaster();
  function boardAt(clientX: number, clientY: number): boolean {
    if (!group.visible) return false;
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    boardRay.setFromCamera(ndc, h.camera);
    return boardRay.intersectObject(boardMesh, false).length > 0;
  }
  function entryRow(e: TossEntry, cls = "") {
    return hEl("li", { class: cls },
      hEl("span", { class: "rtb-when" }, whenText(e.at)),
      hEl("span", { class: "rtb-name" }, e.name),
      hEl("b", { class: "rtb-score" }, `${e.score} điểm`),
      hEl("span", { class: "rtb-hits" }, `${e.hits}/5`));
  }
  function openBoard() {
    const m = openModal("🎯 Bảng điểm ném vòng");
    const draw = () => {
      m.body.replaceChildren(
        hEl("div", { class: "rtb-top" },
          hEl("div", { class: "rtb-top-label" }, "👑 Kỷ lục"),
          board.top
            ? hEl("div", { class: "rtb-top-row" }, hEl("span", { class: "rtb-name" }, board.top.name), hEl("b", {}, `${board.top.score} điểm`),
              hEl("span", { class: "rtb-hits" }, `trúng ${board.top.hits}/5 · ${whenText(board.top.at)}`))
            : hEl("div", { class: "rtb-top-row" }, "Chưa có ai — bạn là người đầu tiên!")),
        hEl("h3", { class: "rtb-h" }, "10 lượt gần nhất"),
        board.recent.length
          ? hEl("ol", { class: "rtb-list" }, ...board.recent.map((e) => entryRow(e)))
          : hEl("p", { class: "muted" }, "Chưa có lượt nào."),
        hEl("p", { class: "rtb-note muted" }, "Mỗi lượt 5 vòng. Vòng lọt cổ chai hàng gần 1 điểm, giữa 2, xa 3 (tối đa 15). Bằng điểm thì người đạt trước giữ kỷ lục."),
      );
    };
    draw();
    const t = setInterval(draw, 5000); // bảng đổi khi có người chơi xong
    m.onClose(() => clearInterval(t));
  }

  // ---------- Mỗi khung hình ----------
  function update(dt: number) {
    const p = h.pos();
    // Ẩn cả gian khi camera ở xa (đã mờ trong sương).
    const cp = h.camera.position;
    group.visible = active || Math.hypot(cp.x - RING_BOOTH.x, cp.z - RING_BOOTH.z) < HIDE_FAR;
    if (asking && performance.now() - asking > 4000) asking = 0; // server không trả lời: cho bấm lại

    // Đang tự đi tới làn.
    if (pending) {
      if (h.arrived() === pending) { h.clearArrived(); if (h.canPlay()) begin(); else stop(); }
      else if (h.target() !== pending) stop();
    }
    const open = h.enabled();
    if ((active || pending || asking) && !open) { stop(); h.note("Gian ném vòng vừa tạm đóng"); }
    if (active && (!p || !h.canPlay() || Math.hypot(p.x - spot().x, p.z - spot().z) > LEAVE)) stop();
    if (open !== shownOpen) {
      shownOpen = open;
      btn.disabled = !open;
      btn.classList.toggle("closed", !open);
      btn.textContent = open ? "🎯 Ném vòng (E)" : "🔒 Ném vòng tạm đóng";
    }

    let nearNow = false;
    if (!active && !pending && !asking && p && h.canPlay()) {
      for (let i = 0; i < TOSS_LANES && !nearNow; i++) { const s = laneSpot(i); nearNow = Math.hypot(p.x - s.x, p.z - s.z) <= TOSS_NEAR; }
    }
    if (nearNow !== near) { near = nearNow; actions.classList.toggle("hidden", !near); }
    if (!group.visible) return;

    if (active) {
      h.face(RING_BOOTH.yaw);
      if (aimKeys.size) {
        const dir = (aimKeys.has("d") || aimKeys.has("arrowright") ? 1 : 0) - (aimKeys.has("a") || aimKeys.has("arrowleft") ? 1 : 0);
        aim = clampAim(aim + dir * 0.3 * dt);
      }
      if (charging) chargeT += dt;
      fill.style.height = `${(charging ? powerAt(chargeT) : 0) * 100}%`;
    }

    // Vòng đang bay / đang nằm yên.
    for (let i = 0; i < flying.length; i++) {
      const r = flying[i];
      if (r.seg < r.segs.length) {
        r.t += dt;
        let s = r.segs[r.seg];
        while (r.seg < r.segs.length && r.t >= s.dur) {
          r.t -= s.dur;
          if (r.seg === 0 && !r.told) tell(r);
          r.seg++;
          s = r.segs[r.seg];
        }
      }
      if (r.seg >= r.segs.length) {
        const last = r.segs[r.segs.length - 1];
        setRing(i, last.to, r.tilt[0], r.tilt[1], r.spin);
      } else {
        const s = r.segs[r.seg];
        const k = r.t / s.dur;
        if (r.seg === 0) r.spin += dt * 9;
        const wob = r.seg === 0 ? Math.sin(k * Math.PI) * 0.35 : 0;
        setRing(i, flightPoint(s.from, s.to, k, s.arc), wob, wob * 0.4, r.spin);
      }
    }
    // Vòng đang cầm trên tay (lùi về sau theo lực khi đang giữ).
    const inHand = ringsInHand() && !busy();
    if (inHand) {
      const pull = charging ? powerAt(chargeT) * 0.18 : 0;
      setRing(thrown, [HAND[0], HAND[1] + pull * 0.4, HAND[2] - pull], 0.9, 0, 0);
    }
    rings.count = Math.min(RT.RINGS, flying.length + (inHand ? 1 : 0));
    rings.instanceMatrix.needsUpdate = true;

    if (active && !ended && thrown >= RT.RINGS && flying.every((r) => r.seg >= r.segs.length)) {
      endTimer += dt;
      if (endTimer > 0.6) finish();
    }
    if (popTimer > 0) {
      popTimer -= dt;
      pop.classList.toggle("hidden", popTimer <= 0);
    }
  }

  function updateCamera(dt: number) {
    const target = laneObj.localToWorld(camPos.set(0.65, 2.7, -1.2));
    const look = laneObj.localToWorld(tmp.set(0, 0.9, 4.4));
    const k = camInit ? 1 - Math.exp(-5 * dt) : 0.08;
    h.camera.position.lerp(target, k);
    if (!camInit) { camLook.copy(h.camera.position).add(h.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5)); camInit = true; }
    camLook.lerp(look, k);
    h.camera.lookAt(camLook);
  }

  return {
    group,
    get lastShot() { return lastShot; },
    get active() { return active; },
    get lane() { return lane; },
    get near() { return near; },
    start, stop, update, updateCamera, keydown, onLane, onDenied, onResult, setBoard, boardAt, openBoard,
  };
}
