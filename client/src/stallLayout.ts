import { STALL_OFFSET_X } from "../../shared/config.ts";
import { SIT_DROP } from "../../shared/seat.ts";
import { COUNTER_TOP_Y, STALL_D, STALL_W, stallFront, type SlotLike } from "./counterLayout.ts";

/**
 * Hình học khung sạp (mái, diềm, biển tên, dây đèn, lồng đèn) và camera đi theo. Hàm thuần (không three) để test được:
 * scene.ts dựng theo đúng các số này, test kiểm tra không vật nào che chữ trên biển tên.
 * Toạ độ: sạp bên trái (A) side = −1, bên phải (B) side = 1; lối đi ở giữa (x = 0).
 */

/** Mái: tâm y = 3.3, dài STALL_D + 0.8 theo x, rộng STALL_W + 0.5, nghiêng 0.2 rad (thấp ở phía lối đi). */
export const AWNING_Y = 3.3;
export const AWNING_TILT = 0.2;
export const AWNING_LEN = STALL_D + 0.8;
export const AWNING_WIDTH = STALL_W + 0.5;
const ROOF_HALF = AWNING_LEN / 2;
/** Độ cao mép trước mái (≈ 2.90) và mép sau mái (≈ 3.70). */
export const ROOF_FRONT_Y = AWNING_Y - ROOF_HALF * Math.sin(AWNING_TILT);
export const ROOF_BACK_Y = AWNING_Y + ROOF_HALF * Math.sin(AWNING_TILT);
/** Khoảng cách theo x từ tâm sạp tới mép mái (≈ 1.96). */
export const ROOF_REACH = ROOF_HALF * Math.cos(AWNING_TILT);

/** Diềm mái: tấm 0.3 m treo ngay dưới mép trước mái. */
export const FLAP_H = 0.3;
export const FLAP_Y = ROOF_FRONT_Y - FLAP_H / 2;
export const flapX = (s: SlotLike) => s.x - s.side * ROOF_REACH;

/**
 * Biển tên dựng TRÊN mép trước mái (kiểu bảng hiệu gắn trên mái hiên), hơi nhô ra phía lối đi so với diềm.
 * Trước đây biển treo dưới mép mái (1.9–3.0 m) và diềm + dây đèn nằm trước nửa trên của biển, che mất tên sạp.
 * Giờ mép dưới biển cao hơn mọi thứ ở phía lối đi (diềm, dây đèn, lồng đèn), nên không gì che được chữ.
 */
export const SIGN_W = 4.2;
export const SIGN_H = 0.9;
export const SIGN_BOTTOM = ROOF_FRONT_Y + 0.03;
export const SIGN_Y = SIGN_BOTTOM + SIGN_H / 2;
export const SIGN_TOP = SIGN_BOTTOM + SIGN_H;
/** Mặt chữ: trước mặt diềm 3.5 cm (diềm dày 5 cm). */
export const signX = (s: SlotLike) => flapX(s) - s.side * 0.06;
/** Tấm nền tối sau mặt chữ: dày 4 cm, viền 10 cm quanh chữ. */
export const SIGN_BOARD = { w: SIGN_W + 0.2, h: SIGN_H + 0.1, d: 0.04 };
export const signBoardX = (s: SlotLike) => signX(s) + s.side * (SIGN_BOARD.d / 2 + 0.005);

/** Dây đèn võng theo diềm: 9 bóng, giữa võng xuống 0.18 m. */
export const BULB_R = 0.06;
export function bulbPositions(s: SlotLike): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    out.push([flapX(s) - s.side * 0.05, FLAP_Y - 0.2 - Math.sin((i / 8) * Math.PI) * 0.18, s.z - STALL_W / 2 + (i / 8) * STALL_W]);
  }
  return out;
}

/** Hai lồng đèn treo trong sạp, sau cột trước. */
export const LANTERN_R = 0.22;
export function lanternPositions(s: SlotLike): [number, number, number][] {
  return [-1.2, 1.2].map((dz) => [stallFront(s) + s.side * 0.4, 2.3, s.z + dz]);
}

/**
 * Camera đi theo sau lưng người chơi (main.ts): lùi 7.5 m, cao 4.4 m, nhìn vào điểm 3 m trước mặt.
 * Người bán ngồi trong sạp cũng dùng camera này (kéo để xoay như khi đứng).
 */
export const FOLLOW_CAM = { back: 7.5, height: 4.4 };

/**
 * Hướng camera mặc định khi vừa ngồi vào sạp ở x: sau lưng người ngồi, nhìn cùng hướng với họ (ra lối đi).
 * Sạp không có vách sau và mái cao dần về phía sau, nên từ đó vẫn thấy người ngồi và cả lối đi.
 * Quy ước như main.ts: hướng nhìn = (sin yaw, cos yaw).
 */
export const seatedCamYaw = (x: number) => (x < 0 ? Math.PI / 2 : -Math.PI / 2);

/** Nhãn tên dạng sprite (labels.ts): cao 0.42 m; tâm nhãn người đứng ở 2.25 m. */
export const LABEL_H = 0.42;
export const LABEL_Y = 2.25;
/**
 * Nhãn người bán ngồi trong sạp (người thật hoặc người ngồi tĩnh): ngay trên đầu người ngồi.
 * Nhìn từ camera đi theo, nhãn này luôn hiện DƯỚI mép dưới biển tên (test trong stallLayout.test.ts),
 * nên dù vẽ đè (không depth test, để diềm và dây đèn không che nhãn) cũng không che chữ trên biển.
 */
export const SEATED_LABEL_Y = LABEL_Y - SIT_DROP;
/** Bảng "Chủ sạp đang dạo chợ" trên ghế trống. */
export const AWAY_SIGN_Y = 1.5;

/**
 * Độ cao (m) mà điểm (x, y) — nhìn từ camera (cx, cy) — hiện ra trên mặt phẳng biển tên x = sx.
 * Đúng trong 3D (tham số tia chỉ phụ thuộc x). Nhỏ hơn SIGN_BOTTOM nghĩa là điểm đó hiện dưới mép dưới biển.
 */
export function heightOnSignPlane(cx: number, cy: number, x: number, y: number, sx: number): number {
  return cy + ((y - cy) * (sx - cx)) / (x - cx);
}

/** Mặt chữ biển tên của dãy bên `side` (mọi ô cùng bên có cùng x). */
export const signXAt = (side: -1 | 1) => signX({ x: side * STALL_OFFSET_X, z: 0, side });
/** Khoảng hở tối thiểu giữa đỉnh nhãn và mép dưới biển, nhìn từ camera. */
export const SIGN_LABEL_GAP = 0.05;
/** Nhãn không xuống thấp hơn mặt quầy. */
export const LABEL_MIN_Y = COUNTER_TOP_Y + LABEL_H / 2;

/**
 * Độ cao tâm nhãn của người ngồi trong sạp (ở x) để nhìn từ camera (cx, cy) nhãn nằm dưới mép dưới biển tên:
 * thường là `base`; camera đứng gần và cao (nhìn chếch xuống biển) thì hạ nhãn xuống; nếu phải hạ dưới mặt quầy
 * (lúc đó người ngồi cũng bị biển che hết) thì trả null = ẩn nhãn. Không bao giờ để nhãn đè lên chữ trên biển.
 */
export function labelYUnderSign(base: number, cx: number, cy: number, x: number): number | null {
  const side = x < 0 ? -1 : 1;
  const sx = signXAt(side);
  if (side * (cx - sx) >= 0 || side * (x - sx) <= 0) return base; // camera sau mặt biển, hoặc nhãn ở trước biển
  const maxTop = cy + ((SIGN_BOTTOM - SIGN_LABEL_GAP - cy) * (x - cx)) / (sx - cx);
  const y = Math.min(base, maxTop - LABEL_H / 2);
  return y >= LABEL_MIN_Y ? y : null;
}
