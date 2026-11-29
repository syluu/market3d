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
 * Hướng camera mặc định khi vừa ngồi vào sạp ở x: camera ở lối đi, nhìn vào người ngồi (thấy mình, quầy và biển tên
 * như trước). Kéo để xoay ra sau lưng nhìn qua vai ra lối đi. Quy ước như main.ts: hướng nhìn = (sin yaw, cos yaw).
 */
export const seatedCamYaw = (x: number) => (x < 0 ? -Math.PI / 2 : Math.PI / 2);

/**
 * Dải mái của một dãy sạp (mọi ô liền nhau, khe giữa hai mái chỉ 0.6 m nên coi như liền): theo khoảng cách tới
 * lối đi |x| từ ngay trước mặt biển tên tới mép sau mái. Mái thấp ở phía lối đi, cao dần về phía sau.
 */
const ROOF_STRIP_IN = STALL_OFFSET_X - ROOF_REACH - 0.11; // ≈ trước mặt biển tên (biển dựng trên mép trước mái)
const ROOF_STRIP_OUT = STALL_OFFSET_X + ROOF_REACH + 0.05;
const roofYAt = (u: number) => ROOF_FRONT_Y + ((u - (STALL_OFFSET_X - ROOF_REACH)) / (2 * ROOF_REACH)) * (ROOF_BACK_Y - ROOF_FRONT_Y);
/** Điểm xoay của camera đi theo khi kiểm tra va chạm mái: ngang đầu nhân vật. */
export const CAM_PIVOT_Y = 1.7;
/** Đoạn từ đầu nhân vật tới camera coi là chạm mái khi cách mặt dưới mái ít hơn chừng này (m). */
export const CAM_ROOF_MARGIN = 0.05;
/** Chạm mái thì camera lùi lại chừng này (m) về phía nhân vật, để nằm hẳn dưới mái. */
export const CAM_ROOF_BACKOFF = 0.35;

/**
 * Camera đi theo không được ở trên mái sạp (từ trên nhìn xuống chỉ thấy mái). Như "cần camera" có va chạm: nếu vị trí
 * camera mong muốn c ở trên dải mái, đi từ điểm xoay p (đầu nhân vật) tới c và dừng ngay trước chỗ chạm mặt dưới mái. Thường gặp khi người bán ngồi trong sạp xoay camera sang ngang (camera rơi vào sạp bên
 * cạnh) hoặc đứng sát mép lối đi quay chéo ra ngoài. Nhìn thẳng vào sạp hay ra sau lưng thì không đổi gì.
 */
export function clipCameraToRoofs(px: number, py: number, pz: number, cx: number, cy: number, cz: number): { x: number; y: number; z: number } {
  // Chỉ khi chính vị trí camera nằm trên dải mái (nhìn từ trên xuống mái). Camera ở lối đi hay sau dãy sạp thì giữ nguyên,
  // kể cả khi mái che một phần người ngồi (nhãn và chat vẫn vẽ đè lên nên vẫn thấy).
  const uc = Math.abs(cx);
  if (uc < ROOF_STRIP_IN || uc > ROOF_STRIP_OUT || cy < roofYAt(uc) - CAM_ROOF_MARGIN) return { x: cx, y: cy, z: cz };
  let tHit = 1;
  for (const side of [-1, 1]) {
    const u0 = side * px, du = side * cx - u0; // khoảng cách tới lối đi phía dãy này, theo t
    let ta = 0, tb = 1;
    if (Math.abs(du) < 1e-9) {
      if (u0 < ROOF_STRIP_IN || u0 > ROOF_STRIP_OUT) continue;
    } else {
      const t1 = (ROOF_STRIP_IN - u0) / du, t2 = (ROOF_STRIP_OUT - u0) / du;
      ta = Math.max(0, Math.min(t1, t2)); tb = Math.min(1, Math.max(t1, t2));
      if (ta >= tb) continue;
    }
    // f(t) = độ cao trên đoạn − (mặt dưới mái − khoảng hở): tuyến tính theo t trong dải mái
    const f = (t: number) => py + (cy - py) * t - (roofYAt(u0 + du * t) - CAM_ROOF_MARGIN);
    const fa = f(ta), fb = f(tb);
    // Chỉ khi đoạn đi từ dưới mái lên trên mái (xuyên qua mái). Vào dải mái khi đã ở trên mái (camera trên lối đi,
    // cao hơn mép mái, nhìn về phía nhân vật) thì mái nằm sau lưng camera, không che gì.
    if (fa < 0 && fb >= 0) tHit = Math.min(tHit, ta + ((tb - ta) * -fa) / (fb - fa));
  }
  if (tHit >= 1) return { x: cx, y: cy, z: cz };
  const len = Math.hypot(cx - px, cy - py, cz - pz);
  const t = Math.max(0, tHit - CAM_ROOF_BACKOFF / Math.max(len, 1e-6));
  return { x: px + (cx - px) * t, y: py + (cy - py) * t, z: pz + (cz - pz) * t };
}

/** Nhãn tên dạng sprite (labels.ts): cao 0.42 m; tâm nhãn người đứng ở 2.25 m. */
export const LABEL_H = 0.42;
export const LABEL_Y = 2.25;
/**
 * Nhãn người bán ngồi trong sạp (người thật hoặc người ngồi tĩnh): ngay trên đầu người ngồi.
 * Nhãn này và bong bóng chat của người ngồi luôn vẽ đè lên sạp (không depth test), nên không bao giờ bị
 * quầy, diềm, dây đèn hay biển tên che; seatedLabelY chọn độ cao để nhãn không che chữ trên biển tên.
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

/** Không nâng nhãn cao hơn chừng này để tránh biển (camera gần sát mặt biển): khi đó chấp nhận đè lên biển. */
export const LABEL_MAX_Y = SIGN_TOP + 1.0;

/**
 * Độ cao tâm nhãn của người ngồi trong sạp (ở x), nhìn từ camera (cx, cy). Nhãn luôn hiện (không bao giờ ẩn):
 *  1. thường là `base` (ngay trên đầu người ngồi), nếu nhìn từ camera nó nằm trọn dưới mép dưới biển tên hoặc trên mép trên;
 *  2. camera đứng gần và cao (nhìn chếch xuống biển) thì hạ nhãn xuống dưới mép dưới biển, nhưng không thấp hơn mặt quầy;
 *  3. phải hạ thấp hơn mặt quầy (người ngồi cũng bị biển che hết) thì nâng nhãn lên TRÊN mép trên biển;
 *  4. phải nâng cao quá LABEL_MAX_Y (camera sát mặt biển, hiếm) thì giữ `base`, chấp nhận đè lên biển.
 * Cả 2 và 3 đều giữ tên sạp đọc được.
 */
export function seatedLabelY(base: number, cx: number, cy: number, x: number): number {
  const side = x < 0 ? -1 : 1;
  const sx = signXAt(side);
  if (side * (cx - sx) >= 0 || side * (x - sx) <= 0) return base; // camera sau mặt biển, hoặc nhãn ở trước biển
  const k = (x - cx) / (sx - cx); // điểm cao h trên mặt biển ↔ cao cy + (h − cy)·k ở x
  const maxTop = cy + (SIGN_BOTTOM - SIGN_LABEL_GAP - cy) * k;
  const below = maxTop - LABEL_H / 2; // cao nhất mà vẫn nằm dưới mép dưới biển
  const above = cy + (SIGN_TOP + SIGN_LABEL_GAP - cy) * k + LABEL_H / 2; // thấp nhất mà nằm trên mép trên biển
  if (below >= base || above <= base) return base; // ở base đã không đè lên biển
  if (below >= LABEL_MIN_Y) return below;
  return above <= LABEL_MAX_Y ? above : base;
}

/** Bong bóng chat (labels.ts): 3.4 × 0.64 m, đáy (mũi nhọn) cách đỉnh nhãn tên 0.12 m. */
export const BUBBLE_W = 3.4;
export const BUBBLE_H = 0.64;
export const BUBBLE_GAP = 0.12;
/** Tâm bong bóng chat ngay trên nhãn tên có tâm ở labelY (người đứng: 2.25 → 2.9 m). */
export const bubbleYAbove = (labelY: number) => labelY + LABEL_H / 2 + BUBBLE_GAP + BUBBLE_H / 2;
