import { POSE_LIE, isDancePose } from "../../shared/config.ts";
import { EMOTE_CHEER, EMOTE_LAUGH, EMOTE_WOW } from "../../shared/emotes.ts";

/**
 * Nét mặt nhân vật chibi theo động tác: bình thường (mắt theo kiểu đã chọn, có chớp mắt), cười tít ^ ^ (cười, hoan hô),
 * ngạc nhiên (miệng chữ O), mắt sao (đang nhảy, điệu nào cũng vậy), ngủ (nằm: mắt nhắm ‿ ‿).
 */
export type Face = "normal" | "happy" | "wow" | "star" | "sleep";

export function faceFor(pose: number, emote: number): Face {
  if (emote === EMOTE_LAUGH || emote === EMOTE_CHEER) return "happy";
  if (emote === EMOTE_WOW) return "wow";
  if (isDancePose(pose)) return "star";
  if (pose === POSE_LIE) return "sleep";
  return "normal";
}

/** Chu kỳ chớp mắt (giây) và thời gian nhắm. */
export const BLINK_PERIOD = 4;
export const BLINK_CLOSED = 0.13;

/**
 * Độ mở mắt (1 = mở, ~0.1 = nhắm) ở giây `t`. Mỗi người lệch pha theo `seed` để không cả chợ cùng chớp,
 * chu kỳ dao động 3.4–4.6 s; thỉnh thoảng chớp đôi.
 */
export function blinkScale(t: number, seed: number): number {
  const period = BLINK_PERIOD + ((seed * 0.37) % 1.2) - 0.6;
  const ph = (t + seed * 1.618) % period;
  const closed = (p: number) => p >= 0 && p < BLINK_CLOSED;
  if (closed(ph)) return 0.1;
  if (seed % 3 === 0 && closed(ph - 0.28)) return 0.1; // chớp đôi
  return 1;
}
