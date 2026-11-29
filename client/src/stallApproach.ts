import { clamp } from "../../shared/config.ts";
import { STALL_W, counterX, stallFront, type SlotLike } from "./counterLayout.ts";

/**
 * Xem / mua hàng phải đứng trước đúng sạp đó: bấm bảng menu hoặc món hàng của sạp khác (sạp bên cạnh, sạp bên kia lối
 * đi) thì nhân vật tự đi tới trước quầy sạp đó, tới nơi mới mở popup (main.ts). Hàm thuần để test được.
 */

/** Bấm được bảng menu / món hàng của sạp cách người chơi tới chừng này (m): xa hơn 8 m cũ vì bấm sạp xa sẽ tự đi tới. */
export const PICK_FAR = 24;
/** "Đang ở sạp": cách đường giữa quầy theo x ≤ chừng này (≈ nửa lối đi phía sạp đó, kể cả trong sạp sau quầy)… */
export const AT_STALL_REACH = 4.5;
/** …và theo z nằm trong bề ngang sạp, nới thêm chừng này mỗi bên. */
const AT_STALL_Z_PAD = 0.3;
/** Chỗ đứng khi tự đi tới: trước mép trước sạp chừng này (m), không sát các đầu sạp hơn END_PAD. */
const STAND_OUT = 0.9;
const END_PAD = 0.6;

/** Người chơi ở (px, pz) có đang đứng trước (hoặc trong) sạp ở ô `s` không. */
export function atStall(s: SlotLike, px: number, pz: number): boolean {
  return Math.abs(px - counterX(s)) <= AT_STALL_REACH && Math.abs(pz - s.z) <= STALL_W / 2 + AT_STALL_Z_PAD;
}

/** Chỗ đứng trước quầy sạp `s`, đối diện vị trí z của món vừa bấm (giữ trong bề ngang sạp). */
export function approachPoint(s: SlotLike, z: number): { x: number; z: number } {
  return { x: stallFront(s) - s.side * STAND_OUT, z: clamp(z, s.z - STALL_W / 2 + END_PAD, s.z + STALL_W / 2 - END_PAD) };
}
