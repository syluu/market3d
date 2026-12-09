import type { CategoryId } from "../../shared/catalog.ts";
import { COUNTER_FRONT, COUNTER_MAX } from "../../shared/seller.ts";
import { STALL_DEPTH, STALL_WIDTH } from "../../shared/seat.ts";

/**
 * Bố cục đồ trên quầy và bảng menu của một sạp. Hàm thuần (không DOM, không three) để test được.
 * Toạ độ: sạp bên trái (A) có side = −1, bên phải (B) side = 1; lối đi ở giữa (x = 0).
 */

type V3 = [number, number, number];
export interface Placement { p: V3; r: V3; s: V3 }
export interface CounterPlacement extends Placement { productId: number; category: CategoryId; index: number }
export interface SlotLike { x: number; z: number; side: -1 | 1 }

/** Bề ngang sạp theo trục z và chiều sâu theo trục x (scene.ts dùng chung hai số này). */
export const STALL_W = STALL_WIDTH;
export const STALL_D = STALL_DEPTH;
/** Mặt trên tấm gỗ quầy (tops ở y = 1.03, dày 0.07). */
export const COUNTER_TOP_Y = 1.065;
/** Khoảng cách giữa hai vị trí bày hàng. 5 vị trí chiếm 3.8 m trên quầy dài 5.2 m. */
export const COUNTER_GAP = 0.95;
/**
 * Kệ sau lưng người bán (tủ gỗ scene.ts: tâm cách mép sau sạp 0.35 m, cao 1.6 m, sâu 0.5 m): món thứ COUNTER_FRONT + 1
 * trở đi bày trên mặt tủ, cùng khoảng cách COUNTER_GAP, căn giữa, quay ra lối đi (nhìn qua vai người bán).
 */
export const SHELF_TOP_Y = 1.6;
export const SHELF_INSET = 0.35;
/** Mô hình trong counterModels.ts dựng theo cỡ thật; phóng to để nhìn rõ từ camera (~7 m sau lưng). */
export const MODEL_SCALE = 1.5;

/** Mép trước sạp (phía lối đi). */
export const stallFront = (s: SlotLike) => s.x - s.side * (STALL_D / 2);
/** Đường giữa quầy theo trục x. */
export const counterX = (s: SlotLike) => stallFront(s) + s.side * 0.5;
/** Đường giữa kệ sau theo trục x. */
export const shelfX = (s: SlotLike) => s.x + s.side * (STALL_D / 2 - SHELF_INSET);
/** Góc xoay quanh trục Y để mặt trước (+z) của mô hình hoặc bảng quay ra lối đi. */
export const faceAisle = (s: SlotLike) => (-s.side * Math.PI) / 2;

/**
 * Vị trí các món bày, theo đúng thứ tự `counter` (sort_order), tối đa COUNTER_MAX món: COUNTER_FRONT món đầu trên quầy
 * trước, phần còn lại trên kệ sau lưng người bán. Mỗi hàng cách đều COUNTER_GAP, căn giữa theo số món của hàng đó.
 */
export function counterPlacements(
  s: SlotLike, counter: readonly { productId: number; category: CategoryId }[],
): CounterPlacement[] {
  const list = counter.slice(0, COUNTER_MAX);
  const nFront = Math.min(list.length, COUNTER_FRONT), nBack = list.length - nFront;
  return list.map((c, i) => {
    const back = i >= COUNTER_FRONT;
    const k = back ? i - COUNTER_FRONT : i, n = back ? nBack : nFront;
    return {
      productId: c.productId,
      category: c.category,
      index: i,
      p: [back ? shelfX(s) : counterX(s), back ? SHELF_TOP_Y : COUNTER_TOP_Y, s.z + (k - (n - 1) / 2) * COUNTER_GAP],
      r: [0, faceAisle(s), 0],
      s: [MODEL_SCALE, MODEL_SCALE, MODEL_SCALE],
    };
  });
}

/**
 * Bảng menu treo (menuBoard.ts, gốc ở mặt đất dưới tâm bảng) dưới mép mái, ở góc trước bên PHẢI sạp nhìn từ lối đi,
 * mặt quay ra lối đi. Đứng ở lối đi nhìn vào sạp bên phải (side = 1, nhìn về +x) thì bên phải là +z; sạp bên trái
 * (side = −1, nhìn về −x) thì bên phải là −z → z + side·(…). Treo cao hơn đầu người, chỉ lùi 15 cm ra trước cột sạp.
 */
export const MENU_BOARD_INSET = 0.6;
export function menuBoardPlacement(s: SlotLike): Placement {
  return {
    p: [stallFront(s) - s.side * 0.15, 0, s.z + s.side * (STALL_W / 2 - MENU_BOARD_INSET)],
    r: [0, faceAisle(s), 0],
    s: [1, 1, 1],
  };
}

/** Điểm đại diện của sạp khi lọc theo khoảng cách tới người chơi: giữa quầy. */
export const pickAnchor = (s: SlotLike) => ({ x: counterX(s), z: s.z });

/**
 * Từ bước 1 đến bước 3, mỗi ô bày 3–5 hộp giả và gọi rand() 1 + 4n lần (số món, rồi mỗi món: laptop?, z, góc, màu).
 * Bước 4 bỏ hộp giả nhưng vẫn gọi đủ số lần đó, để cây, chậu và đèn ở mọi ô giữ nguyên chỗ cũ.
 */
export function skipLegacyItemRand(rand: () => number): void {
  const n = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < 4 * n; i++) rand();
}
