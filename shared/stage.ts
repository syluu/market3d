import { ALTAR_NOOK, DONATION_NOOK, ENTRANCE_PATH, TAROT_NOOK, boundsForRows, clamp, marketEndZ, type Bounds } from "./config.ts";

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

/** Các hình chữ nhật đi được, theo thứ tự: lối đi chợ, sân trước, dải trái, dải phải, bậc, sàn, lối qua cổng, chỗ trước bàn thờ, chỗ trước hòm công đức, trước lều Tarot. */
export function walkRects(rows: number): Bounds[] {
  const L = stageLayout(rows);
  const P = STAGE_PLAZA_HALF_W, S = STAGE_STEPS_HALF_W, G = STAGE_RAIL_GAP;
  return [
    boundsForRows(rows),
    { minX: -P, maxX: P, minZ: L.z0, maxZ: L.stepsZ },
    { minX: -P, maxX: -S - G, minZ: L.stepsZ, maxZ: L.frontZ - G },
    { minX: S + G, maxX: P, minZ: L.stepsZ, maxZ: L.frontZ - G },
    { minX: -S, maxX: S, minZ: L.stepsZ, maxZ: L.frontZ },
    { minX: -STAGE_DECK_HALF_W + DECK_MARGIN, maxX: STAGE_DECK_HALF_W - DECK_MARGIN, minZ: L.frontZ, maxZ: L.screenZ - DECK_MARGIN },
    // Đầu chợ: lối qua cổng ra ngoài, chỗ đứng / quỳ trước bàn thờ Thần Tài, chỗ đứng trước hòm công đức, trước lều Tarot.
    ENTRANCE_PATH,
    ALTAR_NOOK,
    DONATION_NOOK,
    TAROT_NOOK,
  ];
}

const inside = (b: Bounds, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;

/** Điểm gần (x, z) nhất trong hợp các hình (chính nó nếu đã ở trong). Trả object mới. */
export function clampWalk(rects: readonly Bounds[], x: number, z: number): { x: number; z: number } {
  let bx = x, bz = z, bd = Infinity;
  for (const r of rects) {
    if (inside(r, x, z)) return { x, z };
    const cx = clamp(x, r.minX, r.maxX), cz = clamp(z, r.minZ, r.maxZ);
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < bd) { bd = d; bx = cx; bz = cz; }
  }
  return { x: bx, z: bz };
}

/** Khoảng cách từ (x, z) tới vùng đi (0 nếu ở trong). */
export function walkDistance(rects: readonly Bounds[], x: number, z: number): number {
  const c = clampWalk(rects, x, z);
  return Math.hypot(c.x - x, c.z - z);
}

/** Bước lấy mẫu khi kiểm tra đoạn đi (m) — nhỏ hơn nhiều so với khe STAGE_RAIL_GAP. */
const SEGMENT_STEP = 0.1;
/**
 * Dung sai khi kiểm tra đoạn đi: hai vị trí liên tiếp client gửi (10 Hz, ≤ ~0.75 m) nối thẳng có thể cắt ngang góc
 * vùng đi (vd. góc giữa lối đi và sân trước) vài cm–15 cm; vẫn nhỏ hơn nửa khe STAGE_RAIL_GAP nên không vượt được khe.
 */
export const SEGMENT_TOLERANCE = 0.15;

/**
 * Đi thẳng từ (fx, fz) tới (tx, tz): trả về điểm xa nhất đi được mà không băng qua chỗ không đi được (khe giữa mặt đất
 * và sàn sân khấu, ô sạp…). Điểm đến ngoài vùng đi thì kẹp vào trước. Điểm xuất phát ngoài vùng đi (vừa đổi số hàng,
 * vừa đứng dậy khỏi ghế) thì chỉ kẹp điểm đến. Server dùng cho mọi `move` (sau khi đã giới hạn tốc độ).
 */
export function walkSegment(
  rects: readonly Bounds[], fx: number, fz: number, tx: number, tz: number, tol = SEGMENT_TOLERANCE,
): { x: number; z: number } {
  const to = clampWalk(rects, tx, tz);
  if (walkDistance(rects, fx, fz) > tol) return to;
  const len = Math.hypot(to.x - fx, to.z - fz);
  const n = Math.ceil(len / SEGMENT_STEP);
  let lx = fx, lz = fz;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = fx + (to.x - fx) * t, z = fz + (to.z - fz) * t;
    if (walkDistance(rects, x, z) > tol) return clampWalk(rects, lx, lz);
    lx = x; lz = z;
  }
  return to;
}

/** Hình bao của cả vùng đi (để kiểm tra nhanh / vẽ). */
export function walkExtent(rects: readonly Bounds[]): Bounds {
  return rects.reduce((a, r) => ({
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
