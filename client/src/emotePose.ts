import { POSE_GROUND, POSE_LIE, POSE_SIT } from "../../shared/config.ts";
import {
  EMOTE_BECKON, EMOTE_BOW, EMOTE_CHEER, EMOTE_CLAP, EMOTE_DANCE, EMOTE_JUMP, EMOTE_LAUGH, EMOTE_NOPE, EMOTE_RAISE,
  EMOTE_WAVE, emoteById,
} from "../../shared/emotes.ts";
import { SIT_DROP } from "../../shared/seat.ts";

/**
 * Tư thế của nhân vật dưới dạng góc khớp, tính thuần (không dùng three.js) để test được.
 * avatars.ts đổi các góc này thành ma trận cho từng bộ phận.
 *
 * Quy ước (toạ độ local của nhân vật, mặt nhìn +z, chân ở y = 0):
 *  - arm[k] / leg[k]: k = 0 ở phía +x (tay/chân trái của nhân vật), k = 1 ở phía −x (tay phải). sgn = +1 / −1.
 *  - Tay: xoay quanh vai theo thứ tự rotY(y) · rotZ(z) · rotX(x). x < 0 đưa tay ra trước rồi lên trời
 *    (−π = thẳng lên). Tay buông xuôi: z = sgn·a dang ra ngoài; tay giơ lên: z = −sgn·a dang ra ngoài.
 *    y = −sgn·a đưa tay đang chìa ra trước vào giữa (vỗ tay).
 *  - Chân: rotX(x) quanh hông (x < 0 = đá ra trước), knee > 0 gập ống chân ra sau.
 *  - pitch: thân trên cúi về trước quanh hông (âm = ngả ra sau); roll: nghiêng thân sang bên (lắc hông).
 *  - head: cúi đầu quanh cổ (âm = ngửa lên); headYaw: quay đầu sang bên (lắc đầu).
 *  - spin: cả người xoay thêm quanh trục đứng (xoay vòng khi nhảy múa).
 *  - lie: cả người xoay nằm ngửa (avatars.ts xử lý), y là độ nâng khỏi mặt đất.
 */
export interface Limb { x: number; y: number; z: number }
export interface Leg { x: number; knee: number }
export interface BodyPose {
  lie: boolean;
  y: number;
  pitch: number;
  roll: number;
  head: number;
  headYaw: number;
  spin: number;
  arm: [Limb, Limb];
  leg: [Leg, Leg];
  /** Bóng dưới chân thu nhỏ khi nhảy lên cao. */
  shadow: number;
}

export function newBodyPose(): BodyPose {
  return {
    lie: false, y: 0, pitch: 0, roll: 0, head: 0, headYaw: 0, spin: 0, shadow: 1,
    arm: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }],
    leg: [{ x: 0, knee: 0 }, { x: 0, knee: 0 }],
  };
}

/** Tay đưa ra trước khi ngồi ghế (rad), như đặt lên quầy. */
export const SEATED_ARM = -0.6;
/** Ngồi bệt: hông hạ từ 0.7 xuống 0.12 (nửa bề dày đùi). */
export const GROUND_DROP = 0.58;
/** Nằm: lưng (nửa bề dày thân 0.16) chạm đất. */
export const LIE_LIFT = 0.17;
const JUMP_HEIGHT = 0.55;

const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const mix = (a: number, b: number, w: number) => a + (b - a) * w;
const SGN = [1, -1] as const;

/** 0 → 1 trong `fin` giây đầu, giữ 1, rồi về 0 trong `fout` giây cuối của động tác dài `dur`. */
export function envelope(t: number, dur: number, fin = 0.2, fout = 0.3): number {
  return smooth(t / fin) * smooth((dur - t) / fout);
}

/** Nhãn tên / bong bóng chat hạ xuống chừng này (m) theo tư thế (ghế người bán có cách riêng trong main.ts). */
export function labelDrop(pose: number): number {
  return pose === POSE_GROUND ? GROUND_DROP : pose === POSE_LIE ? 1.4 : 0;
}

/**
 * Ghi tư thế vào `o`.
 * @param emote id động tác ngắn đang diễn (0 = không có), `t` = số giây đã diễn.
 * @param walk 0..1 mức đang đi, `phase` = pha vung tay chân khi đi.
 */
export function bodyPose(o: BodyPose, pose: number, emote: number, t: number, walk: number, phase: number): BodyPose {
  o.lie = false; o.y = 0; o.pitch = 0; o.roll = 0; o.head = 0; o.headYaw = 0; o.spin = 0; o.shadow = 1;
  for (let k = 0; k < 2; k++) {
    o.arm[k].x = o.arm[k].y = o.arm[k].z = 0;
    o.leg[k].x = o.leg[k].knee = 0;
  }

  if (pose === POSE_SIT) {
    o.y = -SIT_DROP;
    for (let k = 0; k < 2; k++) { o.leg[k].x = -Math.PI / 2; o.leg[k].knee = Math.PI / 2; o.arm[k].x = SEATED_ARM; }
    if (emote === EMOTE_BECKON) beckon(o, t);
    return o;
  }
  if (pose === POSE_GROUND) {
    // Ngồi bệt: chân duỗi ra trước, hai tay chống ra sau.
    o.y = -GROUND_DROP;
    for (let k = 0; k < 2; k++) {
      o.leg[k].x = -Math.PI / 2 + 0.06; o.leg[k].knee = 0.15;
      o.arm[k].x = 0.45; o.arm[k].z = SGN[k] * 0.18;
    }
    return o;
  }
  if (pose === POSE_LIE) {
    // Nằm ngửa, tay dang nhẹ, hơi gối đầu.
    o.lie = true; o.y = LIE_LIFT; o.head = 0.45;
    for (let k = 0; k < 2; k++) o.arm[k].z = SGN[k] * 0.22;
    return o;
  }

  // Đứng / đi.
  const swing = Math.sin(phase) * 0.7 * walk;
  o.y = Math.abs(Math.sin(phase)) * 0.06 * walk;
  for (let k = 0; k < 2; k++) { o.leg[k].x = swing * SGN[k]; o.arm[k].x = -swing * SGN[k] * 0.9; }

  const e = emoteById(emote);
  if (!e || e.pose !== undefined) return o;
  const w = envelope(t, e.dur);
  const R = o.arm[1];
  switch (emote) {
    case EMOTE_RAISE:
      R.x = mix(R.x, -2.95, w); R.z = 0.12 * w;
      break;
    case EMOTE_WAVE:
      R.x = mix(R.x, -2.55, w); R.z = w * (0.25 + 0.35 * Math.sin(t * 13));
      break;
    case EMOTE_CHEER:
      for (let k = 0; k < 2; k++) { o.arm[k].x = mix(o.arm[k].x, -2.75, w); o.arm[k].z = -SGN[k] * 0.45 * w; }
      o.y += w * 0.1 * Math.abs(Math.sin(t * 9));
      break;
    case EMOTE_CLAP:
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = mix(o.arm[k].x, -1.35, w);
        o.arm[k].y = -SGN[k] * (0.6 + 0.17 * Math.cos(t * 16)) * w;
      }
      break;
    case EMOTE_JUMP: jump(o, t, e.dur); break;
    case EMOTE_BOW:
      o.pitch = 0.7 * w; o.head = 0.2 * w;
      break;
    case EMOTE_DANCE: dance(o, t, w); break;
    case EMOTE_LAUGH: {
      // Ôm bụng, ngả ra sau, ngửa mặt, người rung theo tiếng cười.
      const shake = Math.sin(t * 32);
      o.pitch = (-0.22 + 0.05 * shake) * w;
      o.head = -0.35 * w;
      o.y += 0.025 * Math.abs(shake) * w;
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = mix(o.arm[k].x, -0.55, w);
        o.arm[k].y = -SGN[k] * 0.75 * w;
      }
      break;
    }
    case EMOTE_NOPE:
      // Lắc đầu + tay phải giơ trước mặt xua qua xua lại.
      o.headYaw = 0.45 * Math.sin(t * 11) * w;
      R.x = mix(R.x, -1.9, w);
      R.y = (0.15 + 0.4 * Math.sin(t * 11 + 1)) * w;
      break;
    case EMOTE_BECKON: beckon(o, t); break;
  }
  return o;
}

/** Mời khách: hai tay chìa ra trước, vẫy về phía mình ("vào đây em ơi"), người hơi đổ về trước. */
function beckon(o: BodyPose, t: number) {
  const w = envelope(t, emoteById(EMOTE_BECKON)!.dur);
  const pull = 0.5 + 0.5 * Math.sin(t * 9);
  o.pitch += 0.12 * w;
  for (let k = 0; k < 2; k++) {
    o.arm[k].x = mix(o.arm[k].x, -1.15 - 0.75 * pull, w);
    o.arm[k].y = -SGN[k] * 0.25 * w;
  }
}

/** Nhảy múa: lắc hông theo nhịp, tay vung so le, nhún gối; giữa bài xoay một vòng. */
function dance(o: BodyPose, t: number, w: number) {
  const beat = t * 7;
  o.roll = 0.18 * Math.sin(beat) * w;
  o.y += 0.06 * Math.abs(Math.sin(beat)) * w;
  o.head = 0.12 * Math.sin(beat * 2) * w;
  o.spin = 2 * Math.PI * smooth((t - 1.6) / 0.9);
  for (let k = 0; k < 2; k++) {
    const s = Math.sin(beat + k * Math.PI);
    o.arm[k].x = mix(o.arm[k].x, -1.2 - 0.9 * (0.5 + 0.5 * s), w);
    o.arm[k].z = SGN[k] * 0.35 * w;
    o.leg[k].x = mix(o.leg[k].x, -0.25 * Math.max(0, s), w);
    o.leg[k].knee = 0.45 * Math.max(0, s) * w;
  }
}

/** Nhún xuống → bật lên (tay giơ, chân co) → tiếp đất nhún nhẹ. */
function jump(o: BodyPose, t: number, dur: number) {
  const T0 = 0.15, AIR = 0.5;
  let crouch = 0, tuck = 0;
  if (t < T0) crouch = Math.sin((Math.PI / 2) * (t / T0));
  else if (t < T0 + AIR) tuck = Math.sin(Math.PI * ((t - T0) / AIR));
  else crouch = Math.cos((Math.PI / 2) * Math.min(1, (t - T0 - AIR) / (dur - T0 - AIR)));
  o.y = JUMP_HEIGHT * tuck - 0.1 * crouch;
  o.shadow = 1 - 0.45 * tuck;
  for (let k = 0; k < 2; k++) {
    o.leg[k].x = -0.35 * (crouch + tuck);
    o.leg[k].knee = 0.7 * crouch + 0.6 * tuck;
    o.arm[k].x = 0.5 * crouch - 2.4 * tuck;
    o.arm[k].z = -SGN[k] * 0.35 * tuck;
  }
}
