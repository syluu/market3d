import {
  ALTAR_NOOK, ALTAR_X, ALTAR_Z, DONATION_GATE, DONATION_NOOK, ENTRANCE_PATH, GATE_Z, OUTSIDE_GATE_Z, PAVED_HALF_W, STALL_OFFSET_X,
  TAROT_NOOK, TAROT_TENT, clamp, marketEndZ, streetLength, type Bounds,
} from "./config.ts";
import { STALL_DEPTH, STALL_WIDTH } from "./seat.ts";
import { RING_BOOTH, TOSS_LANES, laneLocalX } from "./ringToss.ts";
import { SHOOT_BACK_Z, SHOOT_BOOTH, SHOOT_COUNTER_Z, SHOOT_HALF_W } from "./shootingGallery.ts";

/**
 * Sân khấu lớn ở cuối chợ (trong stageZone, quay mặt về phía cổng = z âm). Hàm thuần dùng chung cho server
 * (vùng đi) và client (dựng sân khấu, độ cao mặt đất khi đứng trên sân khấu, camera).
 *
 *   z0 = marketEndZ ─ sân trước (khán giả, 16 m) ─ bậc lên (2.4 m) ─ F = mép trước sân khấu ─ sàn (10.5 m) ─ màn hình ─ vách sau
 *
 * Vùng đi = hợp các hình chữ nhật (lối đi giữa chợ, sân trước, hai dải trước sân khấu, bậc, sàn). Các hình nối nhau
 * đúng chỗ đi được (lối đi ↔ sân trước ↔ bậc ↔ sàn); bậc và sàn cách hai dải trước sân khấu RAIL_GAP (lan can / mép sân
 * khấu), nên không thể bước thẳng từ mặt đất lên sàn cao 1.3 m — phải đi bậc. Kẹp vị trí = điểm gần nhất trong hợp các hình.
 */

/** Chiều sâu sân trước cho khán giả, tính từ cuối chợ tới chân bậc… */
export const STAGE_AUDIENCE_DEPTH = 13.6;
/** …bậc lên (5 bậc) sâu chừng này, nên mép trước sàn ở z0 + 16. */
export const STAGE_STEPS_DEPTH = 2.4;
export const STAGE_STEPS_HALF_W = 3;
export const STAGE_DECK_Y = 1.3;
export const STAGE_DECK_HALF_W = 11;
export const STAGE_DECK_DEPTH = 10.5;
/** Khe giữa bậc/sàn và mặt đất bên cạnh (lan can bậc, mép sàn có đèn chân): không đi qua được. */
export const STAGE_RAIL_GAP = 0.4;
/** Nửa bề ngang sân trước (cây hai bên chợ ở |x| ≥ 14, dừng ở cuối chợ). */
export const STAGE_PLAZA_HALF_W = 15;
/** Người đứng trên sàn cách mép sàn / màn hình chừng này. */
const DECK_MARGIN = 0.5;

export interface StageLayout {
  /** Cuối chợ = mép trước sân trước. */
  z0: number;
  /** Chân bậc. */
  stepsZ: number;
  /** Mép trước sàn sân khấu. */
  frontZ: number;
  /** Mép sau sàn (màn hình dựng ngay sau). */
  backZ: number;
  /** Mặt màn hình (quay về z âm). */
  screenZ: number;
  deckY: number;
  /** Điểm "tâm âm thanh" (giữa mép trước sàn): tính âm lượng theo khoảng cách. */
  center: { x: number; z: number };
}

export function stageLayout(rows: number): StageLayout {
  const z0 = marketEndZ(rows);
  const stepsZ = z0 + STAGE_AUDIENCE_DEPTH;
  const frontZ = stepsZ + STAGE_STEPS_DEPTH;
  const backZ = frontZ + STAGE_DECK_DEPTH;
  return { z0, stepsZ, frontZ, backZ, screenZ: backZ - 0.7, deckY: STAGE_DECK_Y, center: { x: 0, z: frontZ } };
}

/**
 * Hòm công đức cạnh sân khấu: ngay ngoài mép phải sân trước (ngoài vùng đi, không ai đi xuyên qua), sát góc trước sân
 * khấu, mặt hơi chếch về phía khán giả. yaw = góc xoay quanh trục đứng (mặt trước local +z).
 */
export function donationStageSpot(rows: number): { x: number; z: number; yaw: number } {
  const L = stageLayout(rows);
  return { x: STAGE_PLAZA_HALF_W + 0.95, z: L.frontZ - 1.6, yaw: Math.atan2(-1, -0.55) };
}

/**
 * Vùng đi = (hợp các hình chữ nhật `areas`) trừ (các khối `blocks`). areas: nền lát cả chợ (ngoài cổng → cuối chợ, tới mép
 * thảm cỏ), sân trước, dải trái, dải phải, bậc, sàn, rồi các chỗ đứng cũ (lối qua cổng, trước bàn thờ, hòm công đức, lều
 * Tarot — đã nằm trong nền lát, giữ để các chỗ gọi theo tên vẫn đúng). blocks: chỗ có vật, không đi xuyên.
 * Thứ tự areas cố định (levelAt dùng chỉ số 4 = bậc, 5 = sàn).
 */
export interface Walk { areas: Bounds[]; blocks: Bounds[] }

export function walkRects(rows: number): Bounds[] {
  const L = stageLayout(rows);
  const P = STAGE_PLAZA_HALF_W, S = STAGE_STEPS_HALF_W, G = STAGE_RAIL_GAP;
  return [
    { minX: -PAVED_HALF_W, maxX: PAVED_HALF_W, minZ: OUTSIDE_GATE_Z, maxZ: marketEndZ(rows) },
    { minX: -P, maxX: P, minZ: L.z0, maxZ: L.stepsZ },
    { minX: -P, maxX: -S - G, minZ: L.stepsZ, maxZ: L.frontZ - G },
    { minX: S + G, maxX: P, minZ: L.stepsZ, maxZ: L.frontZ - G },
    { minX: -S, maxX: S, minZ: L.stepsZ, maxZ: L.frontZ },
    { minX: -STAGE_DECK_HALF_W + DECK_MARGIN, maxX: STAGE_DECK_HALF_W - DECK_MARGIN, minZ: L.frontZ, maxZ: L.screenZ - DECK_MARGIN },
    ENTRANCE_PATH,
    ALTAR_NOOK,
    DONATION_NOOK,
    TAROT_NOOK,
  ];
}

/** Khoảng chừa quanh vật (m): nhân vật không chạm sát vật. */
const PAD = 0.3;
const box = (x0: number, x1: number, z0: number, z1: number): Bounds =>
  ({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });

/**
 * Chỗ có vật trên nền lát (không đi xuyên). Kích thước lấy theo các file dựng hình tương ứng ở client:
 *  - hai dãy sạp (scene.ts): mặt trước sạp |x| = STALL_OFFSET_X − STALL_DEPTH/2, có chậu cây và bảng MENU nhô ra lối đi;
 *    chặn liền từ sạp đầu tới sạp cuối, ra tới mép cỏ (khe giữa hai sạp chỉ ~1 m, sau lưng sạp là cỏ);
 *  - chân cổng + đồ trang trí hai bên cổng theo chủ đề (gate.ts: cột ±7.3, bồn cây / cây thông / hộp quà tới |x| ≈ 11.7);
 *  - bàn thờ (altar.ts), hòm công đức đầu chợ (donationBox.ts), gian ném vòng (ringToss.ts), gian bắn bia
 *    (shootingGallery.ts), lều Tarot (tarotTent.ts).
 */
export function walkBlocks(rows: number): Bounds[] {
  const front = STALL_OFFSET_X - STALL_DEPTH / 2 - 0.7; // chậu cây trước sạp ở ~0.45 m, bảng MENU ~0.15 m
  const z0 = -STALL_WIDTH / 2 - PAD, z1 = streetLength(rows) + STALL_WIDTH / 2 + PAD;
  const W = laneLocalX(TOSS_LANES - 1) + 0.95 + PAD; // nửa bề ngang gian ném vòng (theo trục z thế giới)
  const tent = 1.85 + PAD; // bán kính mái lều Tarot
  return [
    box(-front, -PAVED_HALF_W - 1, z0, z1),
    box(front, PAVED_HALF_W + 1, z0, z1),
    // Cổng: chân cột (mặt trong ±6.35) và đồ trang trí hai bên.
    box(-6.35 + 0.05, -PAVED_HALF_W - 1, GATE_Z - 2.6, GATE_Z + 2.2),
    box(6.35 - 0.05, PAVED_HALF_W + 1, GATE_Z - 2.6, GATE_Z + 2.2),
    // Bàn thờ: bệ 2 m (theo x) × 3.6 m (theo z), lưng về phía cỏ.
    box(ALTAR_X + 1 + 0.1, -PAVED_HALF_W - 1, ALTAR_Z - 1.8 - PAD + 0.2, ALTAR_Z + 1.8 + PAD - 0.2),
    // Hòm công đức đầu chợ: bục 1.2 × 1.6 m.
    box(DONATION_GATE.x - 0.6 - 0.1, DONATION_GATE.x + 0.6 + PAD, DONATION_GATE.z - 0.8 - PAD, DONATION_GATE.z + 0.8 + PAD),
    // Gian ném vòng: từ vạch ném (chừa chỗ đứng) tới vách sau, phủ cả khoảng vòng bay.
    box(RING_BOOTH.x + 0.35, PAVED_HALF_W + 1, RING_BOOTH.z - W, RING_BOOTH.z + W),
    // Gian bắn bia (bên trái lối đi, quầy quay ra lối đi): từ mặt quầy tới vách sau.
    box(SHOOT_BOOTH.x - SHOOT_COUNTER_Z + PAD, SHOOT_BOOTH.x - SHOOT_BACK_Z - 0.3 - PAD, SHOOT_BOOTH.z - SHOOT_HALF_W - PAD, SHOOT_BOOTH.z + SHOOT_HALF_W + PAD),
    // Lều Tarot.
    box(TAROT_TENT.x - tent + 0.2, TAROT_TENT.x + tent, TAROT_TENT.z - tent, TAROT_TENT.z + tent),
  ];
}

export function walkArea(rows: number): Walk {
  return { areas: walkRects(rows), blocks: walkBlocks(rows) };
}

const inside = (b: Bounds, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
/** Trong khối (không tính mép): mép khối là chỗ đứng được. */
const inBlock = (b: Bounds, x: number, z: number) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;

/** (x, z) đi được: trong một area và không trong khối nào. */
export function walkable(w: Walk, x: number, z: number): boolean {
  return w.areas.some((r) => inside(r, x, z)) && !w.blocks.some((b) => inBlock(b, x, z));
}

/** Các điểm trên mép khối gần (x, z) nhất (bốn phía). */
function blockEdges(b: Bounds, x: number, z: number, out: { x: number; z: number }[]) {
  const cx = clamp(x, b.minX, b.maxX), cz = clamp(z, b.minZ, b.maxZ);
  out.push({ x: b.minX, z: cz }, { x: b.maxX, z: cz }, { x: cx, z: b.minZ }, { x: cx, z: b.maxZ });
}

/** Điểm đi được gần (x, z) nhất (chính nó nếu đã đi được). Trả object mới. */
export function clampWalk(w: Walk, x: number, z: number): { x: number; z: number } {
  if (walkable(w, x, z)) return { x, z };
  const cand: { x: number; z: number }[] = [];
  for (const r of w.areas) cand.push({ x: clamp(x, r.minX, r.maxX), z: clamp(z, r.minZ, r.maxZ) });
  // Điểm (hoặc điểm kẹp vào area) rơi vào khối → đẩy ra mép khối.
  const seeds = [{ x, z }, ...cand];
  for (const p of seeds) for (const b of w.blocks) if (inBlock(b, p.x, p.z)) blockEdges(b, p.x, p.z, cand);
  let best: { x: number; z: number } | null = null, bd = Infinity;
  for (const c of cand) {
    if (!walkable(w, c.x, c.z)) continue;
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best ? { x: best.x, z: best.z } : { ...cand[0] };
}

/** Khoảng cách từ (x, z) tới vùng đi (0 nếu ở trong). */
export function walkDistance(w: Walk, x: number, z: number): number {
  const c = clampWalk(w, x, z);
  return Math.hypot(c.x - x, c.z - z);
}

/** Bước lấy mẫu khi kiểm tra đoạn đi (m) — nhỏ hơn nhiều so với khe STAGE_RAIL_GAP. */
const SEGMENT_STEP = 0.1;
/**
 * Dung sai khi kiểm tra đoạn đi: hai vị trí liên tiếp client gửi (10 Hz, ≤ ~0.75 m) nối thẳng có thể cắt ngang góc
 * vùng đi (vd. góc giữa lối đi và sân trước, góc một khối) vài cm–15 cm; vẫn nhỏ hơn nửa khe STAGE_RAIL_GAP nên không
 * vượt được khe, và khối nào cũng dày hơn nhiều nên không đi xuyên được.
 */
export const SEGMENT_TOLERANCE = 0.15;

/**
 * Đi thẳng từ (fx, fz) tới (tx, tz): trả về điểm xa nhất đi được mà không băng qua chỗ không đi được (khe giữa mặt đất
 * và sàn sân khấu, sạp, chân cổng…). Điểm đến ngoài vùng đi thì kẹp vào trước. Điểm xuất phát ngoài vùng đi (vừa đổi số
 * hàng, vừa đứng dậy khỏi ghế) thì chỉ kẹp điểm đến. Server dùng cho mọi `move` (sau khi đã giới hạn tốc độ).
 */
export function walkSegment(
  w: Walk, fx: number, fz: number, tx: number, tz: number, tol = SEGMENT_TOLERANCE,
): { x: number; z: number } {
  const to = clampWalk(w, tx, tz);
  if (walkDistance(w, fx, fz) > tol) return to;
  const len = Math.hypot(to.x - fx, to.z - fz);
  const n = Math.ceil(len / SEGMENT_STEP);
  let lx = fx, lz = fz;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = fx + (to.x - fx) * t, z = fz + (to.z - fz) * t;
    if (walkDistance(w, x, z) > tol) return clampWalk(w, lx, lz);
    lx = x; lz = z;
  }
  return to;
}

/** t ∈ (0, 1) đầu tiên đoạn (fx,fz)→(tx,tz) đi vào trong khối b (không tính chạm mép); null nếu không cắt. */
function segmentEnters(b: Bounds, fx: number, fz: number, tx: number, tz: number): number | null {
  const e = 1e-6;
  let t0 = 0, t1 = 1;
  const dx = tx - fx, dz = tz - fz;
  for (const [p, q] of [[-dx, fx - (b.minX + e)], [dx, b.maxX - e - fx], [-dz, fz - (b.minZ + e)], [dz, b.maxZ - e - fz]] as const) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return t0 < t1 ? t0 : null;
}

/** Cách góc khối khi đi vòng (m). */
const DETOUR_MARGIN = 0.35;

/**
 * Đi bằng chạm/nhấp: đường thẳng tới đích cắt một khối (sạp, bàn thờ, lều…) thì đi thẳng sẽ đứng kẹt ở mặt khối. Trả về
 * điểm nên đi tới ngay bây giờ: góc khối (lùi ra DETOUR_MARGIN) cho tổng đường ngắn nhất, rồi tới đích. Không cắt khối
 * nào thì là đích. Client gọi mỗi khung hình (sau nextWaypoint), nên đi vòng nhiều khối liên tiếp cũng được.
 */
export function detour(w: Walk, fx: number, fz: number, tx: number, tz: number): { x: number; z: number } {
  let hit: Bounds | null = null, ht = Infinity;
  for (const b of w.blocks) {
    const t = segmentEnters(b, fx, fz, tx, tz);
    if (t !== null && t < ht) { ht = t; hit = b; }
  }
  if (!hit) return { x: tx, z: tz };
  const m = DETOUR_MARGIN;
  const corners = [
    { x: hit.minX - m, z: hit.minZ - m }, { x: hit.maxX + m, z: hit.minZ - m },
    { x: hit.minX - m, z: hit.maxZ + m }, { x: hit.maxX + m, z: hit.maxZ + m },
  ].filter((c) => walkable(w, c.x, c.z));
  const clear = (ax: number, az: number, bx: number, bz: number) => segmentEnters(hit!, ax, az, bx, bz) === null;
  // Quãng còn lại từ góc c tới đích: thẳng nếu không cắt khối, không thì qua thêm một góc nữa (đích ở chéo sau khối).
  const rest = (c: { x: number; z: number }) => {
    if (clear(c.x, c.z, tx, tz)) return Math.hypot(tx - c.x, tz - c.z);
    let r = Infinity;
    for (const c2 of corners) {
      if (c2 === c || !clear(c.x, c.z, c2.x, c2.z) || !clear(c2.x, c2.z, tx, tz)) continue;
      r = Math.min(r, Math.hypot(c2.x - c.x, c2.z - c.z) + Math.hypot(tx - c2.x, tz - c2.z));
    }
    return r;
  };
  let best: { x: number; z: number } | null = null, bc = Infinity;
  for (const c of corners) {
    // Đang đứng ở góc này rồi → đi tiếp sang góc khác / tới đích, không quay lại.
    if (Math.hypot(c.x - fx, c.z - fz) < 0.1 || !clear(fx, fz, c.x, c.z)) continue;
    const cost = Math.hypot(c.x - fx, c.z - fz) + rest(c);
    if (cost < bc) { bc = cost; best = c; }
  }
  return best ?? { x: tx, z: tz };
}

/** Hình bao của cả vùng đi (để kiểm tra nhanh / vẽ). */
export function walkExtent(w: Walk): Bounds {
  return w.areas.reduce((a, r) => ({
    minX: Math.min(a.minX, r.minX), maxX: Math.max(a.maxX, r.maxX), minZ: Math.min(a.minZ, r.minZ), maxZ: Math.max(a.maxZ, r.maxZ),
  }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
}

/**
 * Độ cao mặt đất ở (x, z): trên sàn = deckY, trên bậc tăng dần theo z (dốc đều, nhìn như bước lên), còn lại 0.
 * Chỉ client dùng (vẽ nhân vật, camera, nhãn); server vẫn 2D.
 */
export function groundHeight(L: StageLayout, x: number, z: number): number {
  if (z < L.stepsZ || z > L.backZ) return 0;
  const ax = Math.abs(x);
  if (z >= L.frontZ) return ax <= STAGE_DECK_HALF_W ? L.deckY : 0;
  if (ax > STAGE_STEPS_HALF_W + 0.05) return 0;
  return (L.deckY * (z - L.stepsZ)) / STAGE_STEPS_DEPTH;
}

type Level = "ground" | "steps" | "deck";
function levelAt(rects: readonly Bounds[], L: StageLayout, x: number, z: number): Level {
  if (inside(rects[5], x, z) && z >= L.frontZ) return "deck";
  if (inside(rects[4], x, z) && z > L.stepsZ + 0.01) return "steps";
  return "ground";
}

/**
 * Đi bằng chạm/nhấp: đích ở trên sân khấu mà mình đang ở mặt đất (hoặc ngược lại) thì đi thẳng sẽ kẹt ở lan can.
 * Trả về điểm nên đi tới ngay bây giờ: chân bậc → lên bậc → mép sàn → đích (và ngược lại). Cùng tầng thì là đích luôn.
 * Client gọi mỗi khung hình với đích cuối (moveTarget); rows là số hàng hiện tại.
 */
export function nextWaypoint(rows: number, fx: number, fz: number, tx: number, tz: number): { x: number; z: number } {
  const rects = walkRects(rows), L = stageLayout(rows);
  const from = levelAt(rects, L, fx, fz), to = levelAt(rects, L, tx, tz);
  const sx = (x: number) => clamp(x, -STAGE_STEPS_HALF_W + 0.5, STAGE_STEPS_HALF_W - 0.5);
  if (from === to && from !== "steps") return { x: tx, z: tz };
  if (from === "ground") {
    const foot = { x: sx(tx), z: L.stepsZ - 0.2 };
    return Math.hypot(fx - foot.x, fz - foot.z) < 0.3 ? { x: foot.x, z: L.stepsZ + 0.4 } : foot;
  }
  if (from === "steps") {
    if (to === "deck") return fz >= L.frontZ - 0.05 ? { x: tx, z: tz } : { x: sx(fx), z: L.frontZ + 0.3 };
    if (to === "ground") return fz <= L.stepsZ + 0.05 ? { x: tx, z: tz } : { x: sx(fx), z: L.stepsZ - 0.3 };
    return { x: tx, z: tz };
  }
  // Trên sàn → xuống: tới đầu bậc rồi bước xuống bậc.
  const top = { x: sx(fx), z: L.frontZ + 0.15 };
  return Math.hypot(fx - top.x, fz - top.z) < 0.3 ? { x: top.x, z: L.frontZ - 0.4 } : top;
}

/**
 * Camera đi theo người đứng trên sân khấu, quay mặt ra khán giả: camera lùi ra sau sẽ chui qua màn hình / vách sau
 * (chỉ thấy mặt sau tối đen). Trả về hệ số t ∈ (0, 1] để kéo camera lại gần: vị trí = tâm + (camera − tâm) · t.
 */
export function stageCameraClip(L: StageLayout, px: number, pz: number, cx: number, cz: number): number {
  const limit = L.screenZ - 0.5;
  if (cz <= limit || pz >= limit || Math.abs(cx) > STAGE_DECK_HALF_W + 2) return 1;
  return Math.max(0.05, (limit - pz) / (cz - pz));
}
