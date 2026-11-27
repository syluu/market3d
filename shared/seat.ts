import { STALL_OFFSET_X, clamp, type Bounds } from "./config.ts";
import { slotPosition } from "./catalog.ts";

/**
 * Hình học ghế của người bán. Server và client dùng chung: server đặt vị trí ghế/chỗ đứng dậy,
 * client vẽ ghế, người ngồi và quyết định khi nào hiện nút "Ngồi vào sạp".
 */

/** Bề ngang sạp theo trục z và chiều sâu theo trục x (scene.ts và counterLayout.ts dùng chung). */
export const STALL_WIDTH = 5.4;
export const STALL_DEPTH = 3.2;
/** Ghế lùi về phía kệ so với tâm sạp, để đầu gối người ngồi không chạm quầy. */
export const SEAT_INSET = 0.15;
/** Client hiện nút "Ngồi vào sạp" khi cách mép trước quầy ≤ SIT_RANGE (m). */
export const SIT_RANGE = 3;
/** Server chấp nhận `sit` khi ≤ SIT_RANGE_SERVER: rộng hơn client cho vị trí lệch do mạng. */
export const SIT_RANGE_SERVER = 3.5;
/** Khi ngồi, cả thân hạ xuống chừng này (m): hông từ 0.7 xuống 0.55, vai vẫn cao hơn mặt quầy. */
export const SIT_DROP = 0.15;
/** Mặt ghế đẩu: ngay dưới đùi người ngồi (hông 0.55 − nửa bề dày đùi 0.1). */
export const SEAT_TOP = 0.45;

export interface SeatPos { x: number; z: number; yaw: number }

/** Góc quay mặt ra lối đi của người ngồi ở phía x (trái nhìn +x, phải nhìn −x). */
export const seatYawForX = (x: number) => (x < 0 ? Math.PI / 2 : -Math.PI / 2);

/** Điểm giữa mép trước quầy (phía lối đi) của ô `slot`. */
export function counterFrontMid(slot: number): { x: number; z: number } {
  const p = slotPosition(slot);
  return { x: p.side * (STALL_OFFSET_X - STALL_DEPTH / 2), z: p.z };
}

/** Ghế: giữa quầy và kệ sau, quay mặt ra lối đi. Nằm ngoài BOUNDS; chỉ server được đặt nhân vật vào đây. */
export function seatPosition(slot: number): SeatPos {
  const p = slotPosition(slot);
  return { x: p.side * (STALL_OFFSET_X + SEAT_INSET), z: p.z, yaw: seatYawForX(p.side) };
}

/** Chỗ đứng dậy: điểm gần ghế nhất bên trong BOUNDS (mép lối đi, cùng z với sạp). */
export function standPosition(slot: number, b: Bounds): { x: number; z: number } {
  const p = slotPosition(slot);
  return { x: p.side < 0 ? b.minX : b.maxX, z: clamp(p.z, b.minZ, b.maxZ) };
}

export function nearCounter(slot: number, x: number, z: number, range: number): boolean {
  const c = counterFrontMid(slot);
  return Math.hypot(x - c.x, z - c.z) <= range;
}
