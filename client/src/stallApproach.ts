import { STREET_HALF_WIDTH, clamp } from "../../shared/config.ts";
import { STALL_W, counterX, type SlotLike } from "./counterLayout.ts";

/**
 * Xem / mua hàng: bấm bảng menu hoặc món hàng của một sạp thì nhân vật đi ra chỗ xem hàng trước sạp đó — sát vạch xanh
 * bên lối đi, đối diện món vừa bấm — bước cuối hướng vào sạp (nên ai nhìn cũng thấy đứng quay mặt vào sạp), tới nơi mới
 * mở popup (main.ts). Chưa có va chạm giữa nhân vật, nên chỗ đứng tránh người khác đang đứng: đứng cạnh (dọc quầy) rồi
 * đứng sau (lùi ra giữa lối đi) người trước. Hàm thuần để test được.
 */

/** Bấm được bảng menu / món hàng của sạp cách người chơi tới chừng này (m): bấm sạp xa thì tự đi tới. */
export const PICK_FAR = 24;
/** "Đang ở sạp": cách đường giữa quầy theo x ≤ chừng này (kể cả trong sạp sau quầy)… */
export const AT_STALL_REACH = 4.5;
/** …và theo z nằm trong bề ngang sạp, nới thêm chừng này mỗi bên. */
const AT_STALL_Z_PAD = 0.3;

/** Hàng đứng đầu tiên: ngay trong vạch xanh (|x| = STREET_HALF_WIDTH) phía lối đi. */
export const VIEW_X = STREET_HALF_WIDTH - 0.2;
/** Đứng sau: mỗi hàng lùi ra giữa lối đi chừng này; đứng cạnh: cách nhau chừng này dọc quầy. */
export const VIEW_ROW_GAP = 0.8;
export const VIEW_SIDE_GAP = 0.8;
/** Có người khác trong bán kính này quanh một chỗ đứng → chỗ đó đã có người. */
export const OCCUPIED_R = 0.6;
/** Bước cuối dài chừng này, hướng thẳng vào sạp (để hướng mặt suy ra từ chuyển động là quay vào sạp). */
export const FINAL_STEP = 0.7;
const ROWS = 3;
/** Chỗ đứng không ra quá hai đầu sạp hơn END_PAD. */
const END_PAD = 0.5;

export interface XZ { x: number; z: number }

/** Người chơi ở (px, pz) có đang đứng trước (hoặc trong) sạp ở ô `s` không (người bán ngồi sau quầy cũng tính). */
export function atStall(s: SlotLike, px: number, pz: number): boolean {
  return Math.abs(px - counterX(s)) <= AT_STALL_REACH && Math.abs(pz - s.z) <= STALL_W / 2 + AT_STALL_Z_PAD;
}

/**
 * Các chỗ đứng xem hàng của sạp `s` cho món ở vị trí z, theo thứ tự ưu tiên: hàng đầu (sát vạch xanh) đối diện món,
 * rồi đứng cạnh (±0.8, ±1.6 m dọc quầy), rồi các hàng sau (lùi ra lối đi), mỗi hàng cũng vậy.
 */
export function viewSpots(s: SlotLike, z: number): XZ[] {
  const lo = s.z - STALL_W / 2 + END_PAD, hi = s.z + STALL_W / 2 - END_PAD;
  const z0 = clamp(z, lo, hi);
  const out: XZ[] = [];
  for (let r = 0; r < ROWS; r++) {
    const x = s.side * (VIEW_X - r * VIEW_ROW_GAP);
    for (const k of [0, 1, -1, 2, -2]) {
      const zz = z0 + k * VIEW_SIDE_GAP;
      if (zz < lo - 1e-6 || zz > hi + 1e-6) continue;
      if (!out.some((p) => p.x === x && Math.abs(p.z - zz) < 1e-6)) out.push({ x, z: zz });
    }
  }
  return out;
}

/** Chỗ đứng trống đầu tiên (không ai trong OCCUPIED_R); tất cả đã có người thì chỗ đầu tiên. */
export function chooseViewSpot(s: SlotLike, z: number, others: readonly XZ[]): XZ {
  const spots = viewSpots(s, z);
  return spots.find((p) => !others.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < OCCUPIED_R)) ?? spots[0];
}

/** Điểm đi tới trước khi bước cuối: lùi FINAL_STEP ra phía lối đi so với chỗ đứng. */
export const preSpot = (s: SlotLike, spot: XZ): XZ => ({ x: spot.x - s.side * FINAL_STEP, z: spot.z });

/** Hướng mặt (yaw = atan2(dx, dz), như avatars.ts) quay vào sạp ở bên `side`. */
export const faceStallYaw = (s: SlotLike) => (s.side > 0 ? Math.PI / 2 : -Math.PI / 2);
