import { POSE_BAR, POSE_GROUND, POSE_HIPHOP, POSE_KNEEL, POSE_LIE, POSE_SIT, isDancePose } from "../../shared/config.ts";
import {
  DANCE_BAR_BEATS, EMOTE_BECKON, EMOTE_BOW, EMOTE_CHEER, EMOTE_CLAP, EMOTE_JUMP, EMOTE_LAUGH, EMOTE_NOPE, EMOTE_RAISE,
  EMOTE_PRAY, EMOTE_WAVE, EMOTE_WOW, emoteById,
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
 *  - headYaw / spin > 0: quay về phía +x (phía tay trái của nhân vật, k = 0).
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
  /** Gập thêm khuỷu tay (rad, chỉ nhân vật có khuỷu — chibi): chắp tay trước ngực. */
  bend: number;
  /** Bóng dưới chân thu nhỏ khi nhảy lên cao. */
  shadow: number;
  /** Co giãn cả người theo trục đứng (1 = bình thường): bước đi nảy nhẹ — chạm đất thì bẹt, bật lên thì vươn cao (squash & stretch). */
  squash: number;
}

export function newBodyPose(): BodyPose {
  return {
    lie: false, y: 0, pitch: 0, roll: 0, head: 0, headYaw: 0, spin: 0, shadow: 1, bend: 0, squash: 1,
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
/** Quỳ gối: đùi gần thẳng đứng, ống chân nằm ra sau → hông hạ để đầu gối chạm đất. */
export const KNEEL_DROP = 0.23;
/** Quỳ gối: mỗi chừng này giây lạy một lạy (theo giờ server, ai quỳ cũng lạy cùng lúc). */
export const KNEEL_BOW_PERIOD = 6;
const JUMP_HEIGHT = 0.55;
/** Biên độ co giãn khi đi (tỉ lệ chiều cao). */
export const WALK_SQUASH = 0.05;
/**
 * Tay giơ quá đầu dang ra ngoài ít nhất chừng này (rad): đầu chibi to (bán kính 0.36 m, vai cách giữa 0.28 m) nên tay
 * giơ gần thẳng đứng thì bàn tay nằm trong đầu.
 */
export const RAISE_OUT = 0.5;

const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const mix = (a: number, b: number, w: number) => a + (b - a) * w;
const SGN = [1, -1] as const;

/** 0 → 1 trong `fin` giây đầu, giữ 1, rồi về 0 trong `fout` giây cuối của động tác dài `dur`. */
export function envelope(t: number, dur: number, fin = 0.2, fout = 0.3): number {
  return smooth(t / fin) * smooth((dur - t) / fout);
}

/** Nhãn tên / bong bóng chat hạ xuống chừng này (m) theo tư thế (ghế người bán có cách riêng trong main.ts). */
export function labelDrop(pose: number): number {
  return pose === POSE_GROUND ? GROUND_DROP : pose === POSE_LIE ? 1.4 : pose === POSE_KNEEL ? KNEEL_DROP : 0;
}

/** Chắp tay trước ngực (hai bàn tay chạm nhau ngang ngực), trộn với tư thế tay hiện tại theo `w`. */
function joinHands(o: BodyPose, w: number) {
  for (let k = 0; k < 2; k++) {
    o.arm[k].x = mix(o.arm[k].x, -1.1, w);
    o.arm[k].y = mix(o.arm[k].y, -SGN[k] * 0.78, w);
    o.arm[k].z = mix(o.arm[k].z, 0, w);
  }
  o.bend = 0.45 * w;
}

/** Một lạy: 0 → 1 (cúi sâu nhất) → 0 trong `len` giây, êm ở hai đầu. */
const bowCurve = (t: number, len: number) => (t <= 0 || t >= len ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / len));

/**
 * Ghi tư thế vào `o`.
 * @param emote id động tác ngắn đang diễn (0 = không có), `t` = số giây đã diễn.
 * @param walk 0..1 mức đang đi, `phase` = pha vung tay chân khi đi.
 * @param beat nhịp chung của cả chợ (số phách, có phần lẻ), dùng cho các điệu nhảy.
 * @param clock giờ server (giây), dùng cho nhịp lạy khi quỳ gối.
 */
export function bodyPose(o: BodyPose, pose: number, emote: number, t: number, walk: number, phase: number, beat = 0, clock = 0): BodyPose {
  o.lie = false; o.y = 0; o.pitch = 0; o.roll = 0; o.head = 0; o.headYaw = 0; o.spin = 0; o.shadow = 1; o.bend = 0; o.squash = 1;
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
  if (isDancePose(pose)) { dance(o, beat, pose); return o; }
  if (pose === POSE_KNEEL) {
    // Quỳ gối: đùi hơi đổ ra trước, ống chân nằm ra sau, lưng thẳng, cúi đầu, chắp tay; mỗi KNEEL_BOW_PERIOD giây lạy một lạy.
    o.y = -KNEEL_DROP;
    for (let k = 0; k < 2; k++) { o.leg[k].x = -0.15; o.leg[k].knee = Math.PI / 2 + 0.35; } // ống chân hơi chếch lên: mũi giày chạm đất
    joinHands(o, 1);
    const b = bowCurve(((clock % KNEEL_BOW_PERIOD) + KNEEL_BOW_PERIOD) % KNEEL_BOW_PERIOD, 2.2);
    o.pitch = 0.95 * b;
    o.head = 0.18 + 0.2 * b;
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
  // Chạm đất (|sin| = 0) thì bẹt xuống, giữa bước (nảy cao nhất) thì vươn lên.
  o.squash = 1 - WALK_SQUASH * walk * Math.cos(2 * phase);
  for (let k = 0; k < 2; k++) { o.leg[k].x = swing * SGN[k]; o.arm[k].x = -swing * SGN[k] * 0.9; }

  const e = emoteById(emote);
  if (!e || e.pose !== undefined) return o;
  const w = envelope(t, e.dur);
  const R = o.arm[1];
  switch (emote) {
    // Tay giơ lên chếch ra ngoài (≥ RAISE_OUT) để bàn tay không lẫn vào cái đầu to.
    case EMOTE_RAISE:
      R.x = mix(R.x, -2.95, w); R.z = RAISE_OUT * w;
      break;
    case EMOTE_WAVE:
      R.x = mix(R.x, -2.55, w); R.z = w * (RAISE_OUT + 0.1 + 0.28 * Math.sin(t * 13));
      break;
    case EMOTE_CHEER:
      for (let k = 0; k < 2; k++) { o.arm[k].x = mix(o.arm[k].x, -2.75, w); o.arm[k].z = -SGN[k] * RAISE_OUT * w; }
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
    case EMOTE_WOW: {
      // Ngạc nhiên: giật nảy người (vươn cao), ngả ra sau, hai tay áp lên má.
      const pop = t < 0.3 ? Math.sin((t / 0.3) * Math.PI) : 0;
      o.y += 0.08 * pop;
      o.squash = 1 + 0.08 * pop;
      o.pitch = -0.12 * w;
      o.head = -0.15 * w;
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = mix(o.arm[k].x, -1.75, w);
        o.arm[k].y = -SGN[k] * 0.35 * w;
        o.arm[k].z = -SGN[k] * 0.35 * w;
      }
      o.bend = 0.6 * w;
      break;
    }
    case EMOTE_PRAY: {
      // Chắp tay trước ngực rồi lạy ba lạy.
      joinHands(o, w);
      const START = 0.35, LEN = (e.dur - START - 0.25) / 3;
      const s = t - START;
      const b = s > 0 && s < 3 * LEN ? bowCurve(s % LEN, LEN) : 0;
      o.pitch = 0.6 * b * w;
      o.head = (0.12 + 0.2 * b) * w;
      break;
    }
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

/**
 * Bài nhảy 8 nhịp, tính theo nhịp chung `beat` (số phách kể từ mốc giờ server, có phần lẻ) nên mọi người
 * đang nhảy đều cùng phách và cùng đổi động tác. Mỗi điệu có 4 đoạn × 2 phách:
 *   Nhảy múa: lắc hông · vỗ tay · đấm tay lên trời so le · dang tay xoay một vòng.
 *   Hip hop:  nhún gối gật đầu (groove) · đấm tay ra trước so le · đá chân so le · dừng hình ngồi thấp chỉ tay.
 *   Nhảy bar: một tay đấm lên trời theo phách · hai tay giơ cao lắc qua lại · lắc đầu quẩy · uốn người tay chỉ trời.
 * Cuối mỗi đoạn chuyển mềm sang đoạn sau (DANCE_BLEND phách). Mỗi phách nhún gối một lần.
 */
export const DANCE_SECTIONS = 4;
const SECTION_BEATS = DANCE_BAR_BEATS / DANCE_SECTIONS;
const DANCE_BLEND = 0.4;
const _a = newBodyPose();
const _b = newBodyPose();

/** Một đoạn của bài nhảy: `sec` 0..3, `b` = số phách đã vào đoạn (0..2), `beat` = nhịp chung. */
type DanceSection = (o: BodyPose, sec: number, b: number, beat: number) => void;

/** @param style POSE_DANCE / POSE_HIPHOP / POSE_BAR */
export function dance(o: BodyPose, beat: number, style = 0) {
  const section: DanceSection = style === POSE_HIPHOP ? hiphopSection : style === POSE_BAR ? barSection : danceSection;
  const inBar = ((beat % DANCE_BAR_BEATS) + DANCE_BAR_BEATS) % DANCE_BAR_BEATS;
  const sec = Math.floor(inBar / SECTION_BEATS);
  const b = inBar - sec * SECTION_BEATS; // 0..SECTION_BEATS
  section(_a, sec, b, beat);
  const w = smooth((b - (SECTION_BEATS - DANCE_BLEND)) / DANCE_BLEND);
  if (w > 0) {
    section(_b, (sec + 1) % DANCE_SECTIONS, 0, beat);
    blendPose(o, _a, _b, w);
  } else blendPose(o, _a, _a, 0);
  o.spin = _a.spin; // xoay hết vòng (2π) trùng hướng ban đầu: không trộn để khỏi quay ngược
}

/** Phần lẻ của nhịp (0 đúng phách → 1). */
const fracOf = (beat: number) => beat - Math.floor(beat);

/**
 * Cú "đánh" đúng phách: 1 ngay trên phách, tắt dần trong phách, rồi lên lại êm ở 15% cuối phách
 * (liền mạch, không giật). `period` = 2: chỉ đánh ở phách chẵn (lệch `shift` phách: so le hai tay / hai chân).
 */
export function hit(beat: number, period = 1, shift = 0): number {
  const q = (((beat - shift) % period) + period) % period;
  const DECAY = 0.85;
  if (q < DECAY) return (1 - q / DECAY) ** 2;
  if (q < period - (1 - DECAY)) return 0;
  return smooth((q - (period - (1 - DECAY))) / (1 - DECAY));
}

/** Tư thế nền mỗi đoạn: đứng thẳng, khuỵu gối đúng phách (`dip` = độ khuỵu). Trả về độ nảy (0 đúng phách → 1 giữa phách). */
function danceBase(o: BodyPose, beat: number, dip = 1): number {
  o.lie = false; o.pitch = 0; o.roll = 0; o.head = 0; o.headYaw = 0; o.spin = 0; o.shadow = 1; o.bend = 0; o.squash = 1;
  const bounce = Math.sin(Math.PI * fracOf(beat)); // 0 đúng phách → 1 giữa phách
  o.y = 0.05 * bounce;
  for (let k = 0; k < 2; k++) {
    o.leg[k].x = -0.18 * dip * (1 - bounce);
    o.leg[k].knee = 0.35 * dip * (1 - bounce); // khuỵu gối đúng phách
    o.arm[k].x = o.arm[k].y = o.arm[k].z = 0;
  }
  return bounce;
}

function danceSection(o: BodyPose, sec: number, b: number, beat: number) {
  const frac = fracOf(beat);
  const bounce = danceBase(o, beat);
  const ph = Math.PI * b; // nửa chu kỳ mỗi phách
  switch (sec) {
    case 0: // lắc hông: hông nghiêng trái/phải mỗi phách, tay dang theo
      o.roll = 0.2 * Math.sin(ph);
      o.head = 0.08 * Math.sin(2 * ph);
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = -0.45;
        o.arm[k].z = SGN[k] * (0.45 + 0.25 * SGN[k] * Math.sin(ph));
      }
      break;
    case 1: // vỗ tay đúng phách, gật đầu
      o.head = 0.15 * (1 - bounce);
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = -1.35;
        o.arm[k].y = -SGN[k] * (0.62 + 0.17 * Math.cos(2 * Math.PI * frac));
      }
      break;
    case 2: // đấm tay lên trời, tay trái phách đầu, tay phải phách sau
      o.head = -0.15;
      for (let k = 0; k < 2; k++) {
        const up = k === Math.floor(b) % 2 ? Math.sin(Math.PI * frac) : 0;
        o.arm[k].x = -1.9 - 1.0 * up;
        o.arm[k].z = -SGN[k] * RAISE_OUT;
      }
      break;
    default: // dang tay xoay một vòng trong 2 phách
      o.spin = 2 * Math.PI * smooth(b / SECTION_BEATS);
      for (let k = 0; k < 2; k++) { o.arm[k].z = SGN[k] * 1.35; o.arm[k].x = -0.2; }
      break;
  }
}

/** Hip hop: đứng tấn thấp, nhún gối sâu và gật đầu mạnh đúng phách. */
function hiphopSection(o: BodyPose, sec: number, b: number, beat: number) {
  const bounce = danceBase(o, beat, 1.7);
  o.y = 0.03 * bounce - 0.025 * (1 - bounce); // gối khuỵu sâu → hông hạ theo
  const down = 1 - bounce;
  switch (sec) {
    case 0: { // groove: người đổ tới trước và gật đầu đúng phách, khuỷu tay co đung đưa thấp trước bụng
      const sway = Math.sin(Math.PI * b);
      o.pitch = 0.16 * down;
      o.head = 0.28 * down - 0.06;
      o.headYaw = 0.12 * sway;
      o.bend = 0.6;
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = -0.7 - 0.25 * SGN[k] * sway;
        o.arm[k].z = SGN[k] * 0.25;
      }
      break;
    }
    case 1: // đấm tay ra trước so le (tay trái phách chẵn, tay phải phách lẻ), đầu nhìn theo tay
      o.pitch = 0.08;
      o.head = 0.1 * down;
      o.bend = 0.35;
      for (let k = 0; k < 2; k++) {
        const p = hit(beat, 2, k);
        o.arm[k].x = -1.0 - 0.6 * p;
        o.arm[k].y = -SGN[k] * (0.55 - 0.4 * p); // tay chờ thủ trước ngực, đấm thì duỗi thẳng ra trước
        o.headYaw += SGN[k] * 0.28 * p;
      }
      break;
    case 2: // đá chân so le ra trước đúng phách, tay cùng bên đấm theo (đá + đấm), người nghiêng theo
      o.head = 0.12 * down;
      o.bend = 0.3;
      for (let k = 0; k < 2; k++) {
        const p = hit(beat, 2, k);
        o.leg[k].x = mix(o.leg[k].x, -0.75, p);
        o.leg[k].knee = mix(o.leg[k].knee, 0.15, p);
        o.arm[k].x = -0.5 - 0.9 * p;
        o.arm[k].z = SGN[k] * 0.2;
        o.roll += SGN[k] * 0.1 * p;
      }
      break;
    default: { // dừng hình (freeze): sụp xuống ngồi thấp, tay trái chỉ chéo lên trời, tay phải khoanh trước ngực
      const d = smooth(b / 0.45);
      o.y = mix(o.y, -0.09, d);
      o.pitch = 0.22 * d;
      o.head = -0.15 * d + (b >= 1 ? 0.1 * hit(beat) : 0); // phách sau: gật nhẹ một cái
      o.headYaw = 0.4 * d;
      o.bend = 0.7 * d;
      for (let k = 0; k < 2; k++) {
        o.leg[k].x = mix(o.leg[k].x, -0.7, d);
        o.leg[k].knee = mix(o.leg[k].knee, 1.2, d);
      }
      o.arm[0].x = -2.6 * d; o.arm[0].z = -(RAISE_OUT + 0.1) * d;
      o.arm[1].x = -1.3 * d; o.arm[1].y = 0.7 * d;
      break;
    }
  }
}

/** Nhảy bar ("quẩy"): nhún theo phách, tay giơ cao, lắc đầu. */
function barSection(o: BodyPose, sec: number, b: number, beat: number) {
  const bounce = danceBase(o, beat);
  const p = hit(beat);
  switch (sec) {
    case 0: // tay phải đấm lên trời mỗi phách, tay trái chống hông, ngửa mặt
      o.head = -0.12 + 0.15 * p;
      o.bend = 0.5;
      o.arm[1].x = -2.15 - 0.6 * p; o.arm[1].z = RAISE_OUT;
      o.arm[0].x = 0.15; o.arm[0].z = 0.6;
      o.roll = -0.06;
      break;
    case 1: { // hai tay giơ cao lắc qua lại theo phách, người lắc theo
      const sway = Math.sin(Math.PI * b);
      o.roll = 0.14 * sway;
      o.head = -0.18;
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = -2.55;
        o.arm[k].z = -SGN[k] * (RAISE_OUT + 0.2) + 0.2 * sway; // luôn dang ra ngoài ≥ RAISE_OUT: bàn tay không lẫn vào đầu
      }
      break;
    }
    case 2: // lắc đầu quẩy: gật mạnh đúng phách, người cúi theo, hai tay co bơm lên xuống trước người
      o.pitch = 0.14 * p;
      o.head = 0.38 * p - 0.12;
      o.bend = 0.6;
      for (let k = 0; k < 2; k++) {
        o.arm[k].x = -0.55 - 0.35 * p;
        o.arm[k].z = SGN[k] * 0.3;
      }
      break;
    default: { // uốn người thành vòng tròn (2 phách một vòng), tay phải chỉ trời, tay trái quét ngang trước mặt
      const th = Math.PI * b;
      o.roll = 0.15 * Math.sin(th);
      o.pitch = 0.1 * Math.cos(th) - 0.02;
      o.headYaw = 0.22 * Math.sin(th);
      o.head = -0.1;
      o.arm[1].x = -2.6; o.arm[1].z = RAISE_OUT + 0.1;
      o.arm[0].x = -1.25; o.arm[0].y = -0.45 * Math.sin(th); o.arm[0].z = 0.1;
      o.y += 0.02 * bounce;
      break;
    }
  }
}

/** o = mix(a, b, w) cho mọi khớp (trừ lie). */
function blendPose(o: BodyPose, a: BodyPose, b: BodyPose, w: number) {
  o.lie = false;
  o.y = mix(a.y, b.y, w); o.pitch = mix(a.pitch, b.pitch, w); o.roll = mix(a.roll, b.roll, w);
  o.head = mix(a.head, b.head, w); o.headYaw = mix(a.headYaw, b.headYaw, w); o.spin = mix(a.spin, b.spin, w);
  o.shadow = mix(a.shadow, b.shadow, w); o.bend = mix(a.bend, b.bend, w); o.squash = mix(a.squash, b.squash, w);
  for (let k = 0; k < 2; k++) {
    o.arm[k].x = mix(a.arm[k].x, b.arm[k].x, w); o.arm[k].y = mix(a.arm[k].y, b.arm[k].y, w); o.arm[k].z = mix(a.arm[k].z, b.arm[k].z, w);
    o.leg[k].x = mix(a.leg[k].x, b.leg[k].x, w); o.leg[k].knee = mix(a.leg[k].knee, b.leg[k].knee, w);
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
    o.arm[k].z = -SGN[k] * RAISE_OUT * tuck;
  }
}
