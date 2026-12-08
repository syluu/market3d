import { POSE_BAR, POSE_GROUND, POSE_HIPHOP, POSE_KNEEL, POSE_LIE, POSE_SIT, POSE_STAND, isDancePose } from "../../shared/config.ts";
import {
  DANCE_BAR_BEATS, EMOTE_BECKON, EMOTE_BOW, EMOTE_CHEER, EMOTE_CLAP, EMOTE_JUMP, EMOTE_LAUGH, EMOTE_NOPE, EMOTE_RAISE,
  EMOTE_PRAY, EMOTE_WAVE, EMOTE_WOW, emoteById,
} from "../../shared/emotes.ts";
import { SIT_DROP } from "../../shared/seat.ts";
import type { IncenseStep } from "../../shared/incense.ts";

/**
 * Tư thế của nhân vật dưới dạng góc khớp, tính thuần (không dùng three.js) để test được.
 * avatars.ts đổi các góc này thành ma trận cho từng bộ phận.
 *
 * Quy ước (toạ độ local của nhân vật, mặt nhìn +z, chân ở y = 0):
 *  - arm[k] / leg[k]: k = 0 ở phía +x (tay/chân trái của nhân vật), k = 1 ở phía −x (tay phải). sgn = +1 / −1.
 *  - Tay: xoay quanh vai theo thứ tự rotY(y) · rotZ(z) · rotX(x). x < 0 đưa tay ra trước rồi lên trời
 *    (−π = thẳng lên). Tay buông xuôi: z = sgn·a dang ra ngoài; tay giơ lên: z = −sgn·a dang ra ngoài.
 *    y = −sgn·a đưa tay đang chìa ra trước vào giữa (vỗ tay).
 *  - Chân: rotZ(z) · rotX(x) quanh hông (x < 0 = đá ra trước; z = sgn·a dang chân ra ngoài, −sgn·a bắt chéo vào trong),
 *    knee > 0 gập ống chân ra sau.
 *  - pitch: thân trên cúi về trước quanh hông (âm = ngả ra sau); roll: nghiêng thân sang bên (lắc hông).
 *  - head: cúi đầu quanh cổ (âm = ngửa lên); headYaw: quay đầu sang bên (lắc đầu).
 *  - spin: cả người xoay thêm quanh trục đứng (xoay vòng khi nhảy múa).
 *  - headYaw / spin > 0: quay về phía +x (phía tay trái của nhân vật, k = 0).
 *  - lie: cả người xoay nằm ngửa (avatars.ts xử lý), y là độ nâng khỏi mặt đất.
 */
export interface Limb { x: number; y: number; z: number }
export interface Leg { x: number; z: number; knee: number }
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
    leg: [{ x: 0, z: 0, knee: 0 }, { x: 0, z: 0, knee: 0 }],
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

/**
 * Thắp hương (shared/incense.ts incenseStep): đi / đứng như thường, rồi trộn dần sang quỳ (như POSE_KNEEL), chắp tay,
 * với tay lên bàn thờ (lấy / cắm hương) và cúi vái theo các mức trong `s`.
 */
export function incensePose(o: BodyPose, s: IncenseStep, walk: number, phase: number): BodyPose {
  bodyPose(o, POSE_STAND, 0, 0, walk, phase);
  const k = s.kneel;
  if (k > 0) {
    o.y = mix(o.y, -KNEEL_DROP, k);
    for (let i = 0; i < 2; i++) { o.leg[i].x = mix(o.leg[i].x, -0.15, k); o.leg[i].knee = (Math.PI / 2 + 0.35) * k; }
  }
  if (s.join > 0) joinHands(o, s.join);
  if (s.reach > 0) {
    // Hai tay đưa ra trước, chếch lên tới mặt bàn thờ.
    for (let i = 0; i < 2; i++) {
      o.arm[i].x = mix(o.arm[i].x, -1.75, s.reach);
      o.arm[i].y = mix(o.arm[i].y, -SGN[i] * 0.3, s.reach);
      o.arm[i].z = mix(o.arm[i].z, 0, s.reach);
    }
    o.bend *= 1 - s.reach;
  }
  o.pitch = (k > 0.5 ? 0.95 : 0.75) * s.bow;
  o.head = 0.12 * Math.max(k, s.join) + 0.22 * s.bow - 0.15 * s.reach;
  return o;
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
    o.leg[k].x = o.leg[k].z = o.leg[k].knee = 0;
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
 * Bài nhảy tính theo nhịp chung `beat` (số phách kể từ mốc giờ server, có phần lẻ) nên mọi người đang nhảy
 * đều cùng phách và cùng đổi động tác. Mỗi đoạn 2 phách; hết bài thì lặp lại:
 *   Nhảy múa (4 đoạn): lắc hông · vỗ tay · đấm tay lên trời so le · dang tay xoay một vòng.
 *   Hip hop (8 đoạn, theo combo bước cơ bản của hip hop): Step bounce · Monastery · Bobby Brown · Sham Rock ·
 *     Steve Martin · Front bounce · James Brown · Criss cross.
 *   Nhảy bar (4 đoạn): một tay đấm lên trời theo phách · hai tay giơ cao lắc qua lại · lắc đầu quẩy · uốn người tay chỉ trời.
 * Cuối mỗi đoạn chuyển mềm sang đoạn sau (DANCE_BLEND phách). Mỗi phách nhún gối một lần.
 */
export const DANCE_SECTIONS = 4;
export const HIPHOP_SECTIONS = 8;
const SECTION_BEATS = DANCE_BAR_BEATS / DANCE_SECTIONS;
const DANCE_BLEND = 0.4;
const _a = newBodyPose();
const _b = newBodyPose();

/** Một đoạn của bài nhảy: `sec` = số thứ tự đoạn, `b` = số phách đã vào đoạn (0..2), `beat` = nhịp chung. */
type DanceSection = (o: BodyPose, sec: number, b: number, beat: number) => void;

const sectionsOf = (style: number) => (style === POSE_HIPHOP ? HIPHOP_SECTIONS : DANCE_SECTIONS);
/** Số phách của một lượt bài nhảy (hết lượt thì lặp lại). */
export const danceLoopBeats = (style: number) => sectionsOf(style) * SECTION_BEATS;

/** @param style POSE_DANCE / POSE_HIPHOP / POSE_BAR */
export function dance(o: BodyPose, beat: number, style = 0) {
  const section: DanceSection = style === POSE_HIPHOP ? hiphopSection : style === POSE_BAR ? barSection : danceSection;
  const n = sectionsOf(style), loop = n * SECTION_BEATS;
  const inBar = ((beat % loop) + loop) % loop;
  const sec = Math.floor(inBar / SECTION_BEATS);
  const b = inBar - sec * SECTION_BEATS; // 0..SECTION_BEATS
  section(_a, sec, b, beat);
  const w = smooth((b - (SECTION_BEATS - DANCE_BLEND)) / DANCE_BLEND);
  if (w > 0) {
    section(_b, (sec + 1) % n, 0, beat);
    blendPose(o, _a, _b, w);
    // Trộn hai dáng đã chạm đất có thể làm chân lún chút ít: nâng người lên cho bàn chân vừa chạm đất.
    if (style === POSE_HIPHOP) o.y = Math.max(o.y, legReach(o) - (THIGH + SHIN));
  } else blendPose(o, _a, _a, 0);
}

/** Góc về khoảng [−π, π]. */
const wrapPi = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Phần lẻ của nhịp (0 đúng phách → 1). */
const fracOf = (beat: number) => beat - Math.floor(beat);

/**
 * Cú "đánh" đúng phách: 1 ngay trên phách, tắt dần trong phách, rồi lên lại êm trong `rise` phách cuối chu kỳ
 * (liền mạch, không giật). `period` = 2: chỉ đánh ở phách chẵn (lệch `shift` phách: so le hai tay / hai chân).
 * Động tác biên độ lớn (nhấc gối cao) dùng `rise` dài hơn để lấy đà.
 */
export function hit(beat: number, period = 1, shift = 0, rise = 0.15): number {
  const q = (((beat - shift) % period) + period) % period;
  const DECAY = Math.min(0.85, period - rise);
  if (q < DECAY) return (1 - q / DECAY) ** 2;
  if (q < period - rise) return 0;
  return smooth((q - (period - rise)) / rise);
}

/** Tư thế nền mỗi đoạn: đứng thẳng, khuỵu gối đúng phách (`dip` = độ khuỵu). Trả về độ nảy (0 đúng phách → 1 giữa phách). */
function danceBase(o: BodyPose, beat: number, dip = 1): number {
  o.lie = false; o.pitch = 0; o.roll = 0; o.head = 0; o.headYaw = 0; o.spin = 0; o.shadow = 1; o.bend = 0; o.squash = 1;
  const bounce = Math.sin(Math.PI * fracOf(beat)); // 0 đúng phách → 1 giữa phách
  o.y = 0.05 * bounce;
  for (let k = 0; k < 2; k++) {
    o.leg[k].z = 0;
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

/** Đùi / ống chân (tới đế giày) của nhân vật chibi (m): tính độ hạ hông để bàn chân vẫn chạm đất khi khuỵu, dang chân. */
const THIGH = 0.24, SHIN = 0.32;
/**
 * Hạ hông sao cho bàn chân thấp nhất chạm đất (chân kia co lên được), cộng thêm `hop` (bật lên khỏi mặt đất).
 * Độ cao bàn chân dưới hông: cos(z)·(đùi·cos x + ống chân·cos(x + knee)).
 */
function plant(o: BodyPose, hop = 0) {
  o.y = legReach(o) - (THIGH + SHIN) + hop;
  o.shadow = 1 - 2.5 * hop;
}
/** Khoảng cách đứng từ hông xuống bàn chân thấp nhất. */
function legReach(o: BodyPose): number {
  let h = 0;
  for (const l of o.leg) h = Math.max(h, Math.cos(l.z) * (THIGH * Math.cos(l.x) + SHIN * Math.cos(l.x + l.knee)));
  return h;
}

/** Đổi bên liền mạch theo phách: +1 ở phách chẵn của đoạn (bên trái, k = 0), −1 ở phách lẻ, qua 0 giữa phách. */
const sideOf = (b: number) => Math.tanh(2.5 * Math.cos(Math.PI * b)) / Math.tanh(2.5);

/** Dang chân: `out` > 0 dang ra ngoài, < 0 bắt chéo vào trong (rad) — cùng một số cho hai chân. */
function stance(o: BodyPose, out: number, x: number, knee: number) {
  for (let k = 0; k < 2; k++) { o.leg[k].z = SGN[k] * out; o.leg[k].x = x; o.leg[k].knee = knee; }
}

/** Trộn tư thế `o` (động tác A) với `t` (động tác B) theo `w` — chuyển giữa hai dáng trong cùng một đoạn. */
const _t = newBodyPose();
function toward(o: BodyPose, t: BodyPose, w: number) {
  if (w > 0) blendPose(o, o, t, w);
}

/**
 * Hip hop: combo 8 bước cơ bản (mỗi bước 2 phách), dựng theo video bài "Hiphop step P1 — based choreo".
 * Người hơi đổ tới, gối luôn chùng, nhún xuống đúng phách (down beat) như dân hip hop.
 */
function hiphopSection(o: BodyPose, sec: number, b: number, beat: number) {
  const bounce = danceBase(o, beat);
  const down = 1 - bounce; // 1 đúng phách → 0 giữa phách
  const side = sideOf(b);
  let hop = 0;
  switch (sec) {
    case 0: // Step bounce: bước chân sang ngang so le (trái phách chẵn, phải phách lẻ), gối nảy, tay co đánh đung đưa
      o.pitch = 0.1 + 0.08 * down;
      o.head = 0.18 * down - 0.04;
      o.bend = 0.6;
      for (let k = 0; k < 2; k++) {
        const p = hit(beat, 2, k);
        o.leg[k].z = SGN[k] * (0.08 + 0.32 * p);
        o.leg[k].x = -0.25 * down;
        o.leg[k].knee = 0.5 * down;
        o.roll -= SGN[k] * 0.08 * p; // nghiêng theo chân bước
        o.arm[k].x = -0.55 - 0.3 * SGN[k] * side;
        o.arm[k].z = SGN[k] * 0.45;
      }
      break;
    case 1: { // Monastery: đúng phách bật xuống tấn rộng, gối mở, xoay người sang một bên, tay trước đấm xuống; giữa phách khép lại
      const deep = down * down * (3 - 2 * down);
      stance(o, 0.08 + 0.42 * deep, -0.55 * deep, 1.1 * deep);
      o.spin = 0.35 * side;
      o.roll = -0.1 * side * deep;
      o.pitch = 0.2 * deep;
      o.head = 0.12 * deep;
      o.headYaw = 0.2 * side;
      o.bend = 0.95;
      for (let k = 0; k < 2; k++) {
        const front = Math.max(0, SGN[k] * side); // tay phía đang xoay tới đấm xuống trước, tay kia kéo ra sau
        o.arm[k].x = 0.25 - 1.15 * front;
        o.arm[k].z = SGN[k] * 0.35;
      }
      break;
    }
    case 2: { // Bobby Brown: dang hai tay chữ T đứng tấn rộng (phách 1) → đổ người sang phải, tay phải với xuống, gối phải khuỵu (phách 2)
      stance(o, 0.4, -0.25 * down, 0.45 * down);
      o.head = -0.08;
      o.pitch = -0.04;
      o.bend = 0.1;
      for (let k = 0; k < 2; k++) { o.arm[k].x = -0.15; o.arm[k].z = SGN[k] * 1.45; }
      const t = _t;
      danceBase(t, beat);
      t.roll = 0.3; t.headYaw = -0.3; t.head = 0.12 + 0.08 * down; t.pitch = 0.12; t.bend = 0.5;
      t.leg[1].z = -0.55; t.leg[1].x = -0.35; t.leg[1].knee = 0.85 + 0.15 * down;
      t.leg[0].z = 0.3; t.leg[0].x = 0; t.leg[0].knee = 0.05;
      t.arm[1].x = -0.35; t.arm[1].z = -0.8;
      t.arm[0].x = -1.35; t.arm[0].y = -0.45; t.arm[0].z = 0.2;
      toward(o, t, smooth((b - 0.75) / 0.4));
      break;
    }
    case 3: // Sham Rock: nhấc gối cao so le đúng phách, khuỷu tay cùng bên gồng xuống chạm gối, nảy người lên
      o.bend = 1.15;
      o.head = 0.12 * down;
      for (let k = 0; k < 2; k++) {
        const p = hit(beat, 2, k, 0.4);
        o.leg[k].z = SGN[k] * 0.08;
        o.leg[k].x = -1.25 * p - 0.1 * down * (1 - p);
        o.leg[k].knee = 1.55 * p + 0.25 * down * (1 - p);
        o.arm[k].x = -1.55 + 0.75 * p;
        o.arm[k].z = SGN[k] * 0.95;
        o.pitch += 0.1 * p;
        o.roll -= SGN[k] * 0.06 * p;
        hop = Math.max(hop, 0.04 * p);
      }
      break;
    case 4: // Steve Martin: vặn người sang hai bên theo phách, chân phía trước đá thấp ra trước, tay đánh ngược chiều, đầu vẫn nhìn trước
      o.spin = 0.5 * side;
      o.headYaw = -0.35 * side;
      o.pitch = -0.08;
      o.bend = 0.4;
      for (let k = 0; k < 2; k++) {
        const p = hit(beat, 2, k, 0.4), q = hit(beat, 2, 1 - k, 0.4);
        o.leg[k].z = SGN[k] * 0.12;
        o.leg[k].x = -0.8 * p - 0.15 * down * (1 - p);
        o.leg[k].knee = 0.08 * p + 0.35 * down * (1 - p);
        o.arm[k].x = 0.35 * p - 0.95 * q;
        o.arm[k].z = SGN[k] * 0.3;
      }
      break;
    case 5: { // Front bounce: nhấc gối trái, hai nắm tay đấm xuống trước (phách 1) → tấn rộng thấp, hai tay cuộn trước ngực (phách 2)
      const p = hit(beat, 2, 0, 0.4);
      o.leg[0].z = 0.08; o.leg[0].x = -0.95 * p - 0.15 * down; o.leg[0].knee = 1.15 * p + 0.3 * down;
      o.leg[1].z = -0.08; o.leg[1].x = -0.2 * down; o.leg[1].knee = 0.4 * down;
      o.pitch = 0.08 + 0.16 * p;
      o.head = 0.15 * p;
      o.bend = 1.0;
      for (let k = 0; k < 2; k++) { o.arm[k].x = -0.45 - 0.45 * p; o.arm[k].z = SGN[k] * 0.25; }
      hop = 0.045 * p;
      const t = _t;
      danceBase(t, beat);
      stance(t, 0.48, -0.5 - 0.1 * down, 1.0 + 0.2 * down);
      t.pitch = 0.16; t.head = 0.1 * down; t.bend = 0.8;
      for (let k = 0; k < 2; k++) {
        const roll = Math.sin(4 * Math.PI * b + Math.PI * k); // hai tay cuộn tròn nối nhau trước ngực
        t.arm[k].x = -1.15 + 0.22 * roll;
        t.arm[k].y = -SGN[k] * (0.6 + 0.12 * roll);
      }
      toward(o, t, smooth((b - 0.7) / 0.4));
      plant(o, hop * (1 - smooth((b - 0.7) / 0.4)));
      return;
    }
    case 6: { // James Brown: dang tay, hất chân trái sang ngang lên cao (phách 1) → khép chân, giơ hai tay ngang vai rung vai (phách 2)
      o.leg[0].z = 0.95; o.leg[0].x = -0.2; o.leg[0].knee = 0.7;
      o.leg[1].z = -0.04; o.leg[1].x = -0.1 * down; o.leg[1].knee = 0.2 * down;
      o.roll = 0.16;
      o.head = -0.1;
      o.headYaw = 0.15;
      for (let k = 0; k < 2; k++) { o.arm[k].x = -0.2; o.arm[k].z = SGN[k] * 1.35; }
      const t = _t;
      danceBase(t, beat);
      stance(t, 0.03, -0.2 * down, 0.4 * down);
      t.roll = 0.06 * Math.sin(4 * Math.PI * b);
      t.headYaw = 0.1 * Math.sin(2 * Math.PI * b);
      t.head = -0.06; t.bend = 1.3;
      for (let k = 0; k < 2; k++) { t.arm[k].x = -1.3 - 0.1 * down; t.arm[k].z = SGN[k] * 0.75; }
      toward(o, t, smooth((b - 0.75) / 0.35));
      break;
    }
    default: { // Criss cross: bật dang chân đúng phách, nửa phách sau bật bắt chéo chân (đổi chân trước mỗi phách), tay mở / khoanh theo
      const f = fracOf(beat);
      const open = 0.5 + 0.5 * Math.cos(2 * Math.PI * f); // 1 đúng phách → 0 giữa phách
      const cross = 1 - open;
      const front = Math.floor(b) % 2; // chân bắt chéo phía trước
      for (let k = 0; k < 2; k++) {
        o.leg[k].z = SGN[k] * (0.45 * open - 0.2 * cross);
        o.leg[k].x = (k === front ? -0.2 : 0.14) * cross - 0.15 * open;
        o.leg[k].knee = 0.3 * open + 0.12;
        o.arm[k].x = -0.25 - 0.5 * cross;
        o.arm[k].y = -SGN[k] * 0.75 * cross;
        o.arm[k].z = SGN[k] * 0.75 * open;
      }
      o.bend = 0.3 + 0.4 * cross;
      o.head = 0.1 * open - 0.05;
      hop = 0.05 * Math.abs(Math.sin(2 * Math.PI * f));
      break;
    }
  }
  plant(o, hop);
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
  o.head = mix(a.head, b.head, w); o.headYaw = mix(a.headYaw, b.headYaw, w);
  o.spin = a.spin + wrapPi(b.spin - a.spin) * w; // xoay hết vòng (2π) trùng hướng 0: trộn theo đường ngắn, không quay ngược
  o.shadow = mix(a.shadow, b.shadow, w); o.bend = mix(a.bend, b.bend, w); o.squash = mix(a.squash, b.squash, w);
  for (let k = 0; k < 2; k++) {
    o.arm[k].x = mix(a.arm[k].x, b.arm[k].x, w); o.arm[k].y = mix(a.arm[k].y, b.arm[k].y, w); o.arm[k].z = mix(a.arm[k].z, b.arm[k].z, w);
    o.leg[k].x = mix(a.leg[k].x, b.leg[k].x, w); o.leg[k].z = mix(a.leg[k].z, b.leg[k].z, w);
    o.leg[k].knee = mix(a.leg[k].knee, b.leg[k].knee, w);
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
