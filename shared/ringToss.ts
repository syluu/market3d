/**
 * Trò ném vòng cổ chai (client/src/ringToss.ts vẽ gian + nhập liệu; server/MarketRoom.ts giữ làn, tính điểm; server/ringToss.ts
 * lưu bảng điểm). Phần tính toán thuần dùng chung cho client và server, có test.
 *
 * Toạ độ trong khung của MỘT làn: `d` = khoảng cách tới trước mặt người ném (m, theo hướng ném), `lat` = lệch sang phải (m).
 * Bàn chai 3 bậc × 3 chai: hàng gần (1 điểm), giữa (2), xa (3). Giữ để lấy lực (thanh lực chạy lên xuống), chỉ vào chai để
 * ngắm, thả ra để ném. Vòng rơi cách cổ chai ≤ HIT_R thì lọt cổ chai; ≤ RIM_R thì chạm miệng chai bật ra ("suýt nữa").
 *
 * Điểm do server tính: client gửi lực + góc ngắm, server cộng độ rung tay lấy từ seed của lượt (wobbleFor) → client tính
 * cùng hàm nên vẽ ngay được, không phải chờ server; server không nhận điểm do client tự báo.
 */

export const RT = {
  /** Khoảng cách tới các hàng chai (gần → xa). */
  ROWS: [3.9, 4.4, 4.9] as const,
  /** Lệch ngang của các cột chai (trái → phải). */
  COLS: [-0.45, 0, 0.45] as const,
  /** Mặt bậc bàn của từng hàng (m). */
  STEP_Y: [0.7, 0.85, 1.0] as const,
  /** Điểm của từng hàng. */
  POINTS: [1, 2, 3] as const,
  BOTTLE_H: 0.34,
  /** Thân chai (vòng lọt cổ chai thì nằm trên vai chai, cao chừng này trên mặt bậc). */
  BOTTLE_BODY_H: 0.22,
  /** Vòng lọt cổ chai: tâm vòng cách cổ chai ≤ HIT_R. */
  HIT_R: 0.12,
  /** Chạm miệng chai bật ra. */
  RIM_R: 0.21,
  /** Lực 0 → 1 ứng với khoảng ném D_MIN → D_MAX. */
  D_MIN: 3.3,
  D_MAX: 5.6,
  /** Góc ngắm tối đa mỗi bên (rad, ≈ 8°). */
  AIM_MAX: 0.14,
  /** Thanh lực đi 0 → 1 → 0 trong chừng này giây. */
  POWER_PERIOD: 2.0,
  /** Mỗi lượt chơi. */
  RINGS: 5,
  /** Rung tay: lệch ngẫu nhiên tối đa (m) mỗi chiều. */
  WOBBLE: 0.04,
  /** Bàn chai (để vòng trượt nằm lại trên bàn): mép gần / xa theo d, nửa bề ngang. */
  TABLE_D0: 3.6,
  TABLE_D1: 5.15,
  TABLE_HALF_W: 0.75,
} as const;

export const BOTTLES = RT.ROWS.flatMap((d, row) => RT.COLS.map((lat) => ({ row, d, lat })));

/** Thanh lực: tam giác 0 → 1 → 0, chu kỳ POWER_PERIOD, bắt đầu từ 0 lúc bắt đầu giữ. */
export function powerAt(heldSec: number): number {
  const half = RT.POWER_PERIOD / 2;
  const p = (Math.max(0, heldSec) % RT.POWER_PERIOD) / half;
  return p > 1 ? 2 - p : p;
}

/** Lực cần để vòng rơi đúng khoảng cách `dist` (vạch trên thanh lực cho từng hàng chai). */
export const powerFor = (dist: number) => (dist - RT.D_MIN) / (RT.D_MAX - RT.D_MIN);

export const clampAim = (a: number) => Math.max(-RT.AIM_MAX, Math.min(RT.AIM_MAX, a));

/** Điểm vòng rơi (trước khi xét chai) theo lực, góc ngắm và rung tay (wobble mỗi chiều −1..1). */
export function landing(power: number, aim: number, wobble: readonly [number, number] = [0, 0]): { d: number; lat: number } {
  const dist = RT.D_MIN + Math.max(0, Math.min(1, power)) * (RT.D_MAX - RT.D_MIN);
  const a = clampAim(aim);
  return { d: dist * Math.cos(a) + wobble[0] * RT.WOBBLE, lat: dist * Math.sin(a) + wobble[1] * RT.WOBBLE };
}

export type Judge =
  | { kind: "hit"; bottle: number; points: number }
  | { kind: "rim"; bottle: number }
  | { kind: "miss" };

/** Trúng chai nào (gần nhất), chạm miệng chai, hay trượt. */
export function judge(p: { d: number; lat: number }): Judge {
  let best = -1, bestD = Infinity;
  BOTTLES.forEach((b, i) => {
    const dd = Math.hypot(p.d - b.d, p.lat - b.lat);
    if (dd < bestD) { bestD = dd; best = i; }
  });
  if (bestD <= RT.HIT_R) return { kind: "hit", bottle: best, points: RT.POINTS[BOTTLES[best].row] };
  if (bestD <= RT.RIM_R) return { kind: "rim", bottle: best };
  return { kind: "miss" };
}

/** Độ cao mặt chỗ vòng trượt rơi xuống: bậc bàn gần nhất nếu trong bàn, không thì mặt cỏ. */
export function restY(p: { d: number; lat: number }): number {
  if (p.d < RT.TABLE_D0 || p.d > RT.TABLE_D1 || Math.abs(p.lat) > RT.TABLE_HALF_W) return 0;
  let row = 0;
  for (let i = 1; i < RT.ROWS.length; i++) if (Math.abs(p.d - RT.ROWS[i]) < Math.abs(p.d - RT.ROWS[row])) row = i;
  return RT.STEP_Y[row];
}

/** Lời khen cuối lượt theo số vòng trúng. */
export function verdict(hits: number): string {
  if (hits >= 5) return "Thần ném vòng! Không trượt phát nào 🏆";
  if (hits >= 3) return "Quá đỉnh! 🎉";
  if (hits === 2) return "Tay nghề khá đấy! 👏";
  if (hits === 1) return "Có quà rồi nhé! 🙂";
  return "Hụt hết rồi, thử lại nào! 💪";
}

/** Vị trí vòng đang bay (tham số t 0..1): nội suy thẳng + parabol cao `arc` m. */
export function flightPoint(
  from: readonly [number, number, number], to: readonly [number, number, number], t: number, arc: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    from[0] + (to[0] - from[0]) * k,
    from[1] + (to[1] - from[1]) * k + 4 * arc * k * (1 - k),
    from[2] + (to[2] - from[2]) * k,
  ];
}

// ---------- Gian 3 làn ở lối vào ----------

/** Số làn ném (mỗi làn một bàn 9 chai, một người). */
export const TOSS_LANES = 3;
/** Khoảng cách giữa hai làn (m). */
export const TOSS_LANE_GAP = 1.75;
/**
 * Giữa gian: chỗ đứng của làn giữa (sát mép phải lối qua cổng, x ≤ ENTRANCE_PATH.maxX), ném theo hướng +x. Làn 0 gần đầu chợ
 * nhất (z lớn nhất), làn 2 gần cổng. Lều Tarot ở z ≈ −5 nên gian kéo về phía cổng.
 */
export const RING_BOOTH = { x: 4.75, z: -10.75, yaw: Math.PI / 2 };
/** Lệch của làn `i` theo trục x cục bộ của gian (+x cục bộ = bên trái người ném = −z thế giới). */
export const laneLocalX = (i: number) => (i - 1) * TOSS_LANE_GAP;
/** Chỗ đứng ném của làn `i` (toạ độ thế giới). */
export const laneSpot = (i: number) => ({ x: RING_BOOTH.x, z: RING_BOOTH.z - laneLocalX(i) });
/** Bấm "Ném vòng" khi đứng cách chỗ ném gần nhất ≤ chừng này (m); server cho thêm 1 m. */
export const TOSS_NEAR = 3.2;
/** Server chỉ nhận cú ném khi người ném đứng cách chỗ của làn ≤ chừng này (m). */
export const TOSS_ARRIVE = 0.6;
/** Giữ làn cho người vừa bấm, đang đi tới (ms). Quá hạn mà không đứng ở làn thì làn trống lại. */
export const TOSS_RESERVE_MS = 15_000;
/** Hai cú ném cách nhau ít nhất (ms): vòng trước bay xong mới ném vòng sau. */
export const TOSS_MIN_GAP_MS = 500;
/** Điểm tối đa một lượt. */
export const TOSS_MAX_SCORE = RT.RINGS * RT.POINTS[RT.POINTS.length - 1];

/** Làn trống gần `z` nhất (−1 nếu hết làn). */
export function pickLane(taken: ReadonlySet<number>, z: number): number {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < TOSS_LANES; i++) {
    if (taken.has(i)) continue;
    const d = Math.abs(laneSpot(i).z - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Độ rung tay của vòng thứ `i` trong lượt có `seed` (mỗi chiều −1..1). Cùng seed → client và server ra cùng số. */
export function wobbleFor(seed: number, i: number): [number, number] {
  let a = (seed ^ Math.imul(i + 1, 0x9e3779b9)) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return [next() * 2 - 1, next() * 2 - 1];
}

/** Một cú ném: điểm rơi + kết quả (client vẽ, server tính điểm, cùng một hàm). */
export function tossOutcome(seed: number, i: number, power: number, aim: number): { p: { d: number; lat: number }; j: Judge } {
  const p = landing(power, aim, wobbleFor(seed, i));
  return { p, j: judge(p) };
}

/** Lực / góc ngắm hợp lệ (client gửi lên). */
export const validToss = (power: unknown, aim: unknown): boolean =>
  typeof power === "number" && typeof aim === "number" && Number.isFinite(power) && Number.isFinite(aim) && power >= 0 && power <= 1 &&
  Math.abs(aim) <= RT.AIM_MAX + 1e-9;

// ---------- Tin nhắn ----------

/** Server → client: giữ làn cho bạn, seed của lượt mới. */
export interface TossLaneMsg { lane: number; seed: number }
/** Server → client: kết quả cú ném thứ `i` (để đối chiếu), tổng điểm; `done` ở vòng cuối, `top` = vừa lập kỷ lục của chợ. */
export interface TossResMsg { i: number; kind: Judge["kind"]; points: number; score: number; done: boolean; top: boolean }

// ---------- Bảng điểm ----------

/** Số lượt gần nhất hiện trên bảng. */
export const TOSS_RECENT = 10;
export interface TossEntry { name: string; score: number; hits: number; at: string }
/** Bảng điểm: người có điểm cao nhất (ghim trên đầu; bằng điểm thì ai đạt trước) + TOSS_RECENT lượt gần nhất (mới trước). */
export interface TossBoard { top: TossEntry | null; recent: TossEntry[] }
export const EMPTY_TOSS_BOARD: TossBoard = { top: null, recent: [] };

/** Thêm một lượt vừa chơi vào bảng (không sửa bảng cũ). Trả về bảng mới và có lập kỷ lục mới không. */
export function addToBoard(b: TossBoard, e: TossEntry): { board: TossBoard; top: boolean } {
  const top = !b.top || e.score > b.top.score;
  return { board: { top: top ? e : b.top, recent: [e, ...b.recent].slice(0, TOSS_RECENT) }, top };
}
