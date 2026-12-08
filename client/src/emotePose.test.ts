import { describe, expect, it } from "vitest";
import { POSE_BAR, POSE_DANCE, POSE_GROUND, POSE_HIPHOP, POSE_KNEEL, POSE_LIE, POSE_SIT, POSE_STAND } from "../../shared/config.ts";
import {
  DANCE_BAR_BEATS, EMOTES, EMOTE_BECKON, EMOTE_BOW, EMOTE_CLAP, EMOTE_DANCE, EMOTE_JUMP, EMOTE_LAUGH, EMOTE_NOPE, EMOTE_PRAY, EMOTE_RAISE,
} from "../../shared/emotes.ts";
import { GROUND_DROP, KNEEL_BOW_PERIOD, KNEEL_DROP, RAISE_OUT, bodyPose, envelope, hit, labelDrop, newBodyPose, type BodyPose } from "./emotePose.ts";

const pose = (p: number, emote = 0, t = 0) => bodyPose(newBodyPose(), p, emote, t, 0, 0);

describe("emotePose", () => {
  it("envelope: 0 ở hai đầu, 1 ở giữa, luôn trong [0, 1]", () => {
    expect(envelope(0, 2)).toBe(0);
    expect(envelope(2, 2)).toBe(0);
    expect(envelope(1, 2)).toBe(1);
    for (let t = -0.5; t < 3; t += 0.05) { const v = envelope(t, 2); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });

  it("đứng yên, không động tác: mọi khớp về 0", () => {
    const o = pose(POSE_STAND);
    expect([o.y, o.pitch, o.head, ...o.arm.flatMap((a) => [a.x, a.y, a.z]), ...o.leg.flatMap((l) => [l.x, l.knee])].every((v) => v === 0)).toBe(true);
  });

  it("ngồi ghế giữ nguyên như trước: đùi ngang, ống chân thẳng đứng", () => {
    const o = pose(POSE_SIT);
    expect(o.leg[0].x).toBeCloseTo(-Math.PI / 2);
    expect(o.leg[0].knee).toBeCloseTo(Math.PI / 2);
  });

  it("giơ tay: giữa động tác tay phải gần thẳng đứng, tay trái buông; hết giờ thì về 0", () => {
    const dur = EMOTES.find((e) => e.id === EMOTE_RAISE)!.dur;
    const mid = pose(POSE_STAND, EMOTE_RAISE, dur / 2);
    expect(mid.arm[1].x).toBeLessThan(-2.8);
    expect(mid.arm[0].x).toBeCloseTo(0);
    expect(pose(POSE_STAND, EMOTE_RAISE, dur).arm[1].x).toBeCloseTo(0);
  });

  it("vỗ tay đối xứng; cúi chào có thân cúi", () => {
    const c = pose(POSE_STAND, EMOTE_CLAP, 1);
    expect(c.arm[0].y).toBeCloseTo(-c.arm[1].y);
    expect(pose(POSE_STAND, EMOTE_BOW, 1).pitch).toBeGreaterThan(0.5);
  });

  it("nhảy: lên cao nhất ~0.55 m giữa không trung, tiếp đất về 0", () => {
    let top = 0;
    for (let t = 0; t <= 0.9; t += 0.01) top = Math.max(top, pose(POSE_STAND, EMOTE_JUMP, t).y);
    expect(top).toBeCloseTo(0.55, 2);
    expect(pose(POSE_STAND, EMOTE_JUMP, 0.9).y).toBeCloseTo(0);
  });

  it("động tác ngắn không áp lên tư thế ngồi bệt / nằm; nhãn hạ xuống theo tư thế", () => {
    expect(pose(POSE_GROUND, EMOTE_RAISE, 1).y).toBe(-GROUND_DROP);
    expect(pose(POSE_LIE).lie).toBe(true);
    expect(labelDrop(POSE_STAND)).toBe(0);
    expect(labelDrop(POSE_LIE)).toBeGreaterThan(labelDrop(POSE_GROUND));
  });

  it("nhảy múa theo nhịp chung: cùng phách thì mọi người cùng một dáng, không phụ thuộc lúc bấm", () => {
    const dance = (beat: number, emoteT: number) => bodyPose(newBodyPose(), POSE_DANCE, 0, emoteT, 0, 0, beat);
    expect(dance(12345.3, 0)).toEqual(dance(12345.3, 3.7));
    // lặp lại sau mỗi bài 8 nhịp
    const a = dance(3.3, 0), b = dance(3.3 + DANCE_BAR_BEATS * 5, 0);
    expect(b.arm[0].x).toBeCloseTo(a.arm[0].x);
    expect(b.roll).toBeCloseTo(a.roll);
  });

  it("bài nhảy: vỗ tay chạm nhau đúng phách (nhịp 2–3), xoay một vòng ở nhịp 6–7", () => {
    const dance = (beat: number) => bodyPose(newBodyPose(), POSE_DANCE, 0, 0, 0, 0, beat);
    expect(dance(3).arm[0].y).toBeCloseTo(-0.79, 2); // đúng phách: tay khép vào nhất
    expect(dance(3.5).arm[0].y).toBeGreaterThan(-0.5);
    expect(dance(6).spin).toBe(0);
    expect(dance(7).spin).toBeCloseTo(Math.PI, 1);
    expect(dance(7.95).spin).toBeGreaterThan(6);
    expect(dance(8).spin).toBe(0);
  });

  it("cười ngả ra sau; thôi khỏi lắc đầu", () => {
    expect(pose(POSE_STAND, EMOTE_LAUGH, 1).pitch).toBeLessThan(0);
    const yaws = [0.9, 1, 1.1, 1.2].map((t) => pose(POSE_STAND, EMOTE_NOPE, t).headYaw);
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(0.3);
  });

  it("mời khách khi ngồi ghế: chân vẫn ngồi, tay chìa ra trước và vẫy", () => {
    const a = pose(POSE_SIT, EMOTE_BECKON, 1.0), b = pose(POSE_SIT, EMOTE_BECKON, 1.17);
    expect(a.leg[0].knee).toBeCloseTo(Math.PI / 2);
    expect(a.arm[0].x).toBeLessThan(-1.1);
    expect(Math.abs(a.arm[0].x - b.arm[0].x)).toBeGreaterThan(0.2);
    // động tác khác không áp lên người ngồi ghế
    expect(pose(POSE_SIT, EMOTE_DANCE, 1).spin).toBe(0);
  });

  it("chắp tay lạy: hai tay đối xứng khép vào trước ngực, lạy ba lạy rồi đứng thẳng", () => {
    const dur = EMOTES.find((e) => e.id === EMOTE_PRAY)!.dur;
    const o = pose(POSE_STAND, EMOTE_PRAY, 0.4);
    expect(o.arm[0].y).toBeCloseTo(-o.arm[1].y);
    expect(o.arm[0].y).toBeLessThan(-0.5);
    expect(o.bend).toBeGreaterThan(0.3);
    let bows = 0, down = false;
    for (let t = 0; t <= dur; t += 0.01) {
      const p = pose(POSE_STAND, EMOTE_PRAY, t).pitch;
      if (!down && p > 0.4) { bows++; down = true; } else if (down && p < 0.1) down = false;
    }
    expect(bows).toBe(3);
    expect(pose(POSE_STAND, EMOTE_PRAY, dur).pitch).toBeCloseTo(0);
  });

  it("quỳ gối: hạ người, ống chân nằm ra sau, chắp tay; lạy theo giờ server, ai quỳ cũng lạy cùng lúc", () => {
    const kneel = (clock: number) => bodyPose(newBodyPose(), POSE_KNEEL, 0, 0, 0, 0, 0, clock);
    const o = kneel(KNEEL_BOW_PERIOD - 0.5);
    expect(o.y).toBe(-KNEEL_DROP);
    expect(o.leg[0].knee).toBeGreaterThan(Math.PI / 2);
    expect(o.arm[0].y).toBeCloseTo(-o.arm[1].y);
    expect(o.pitch).toBe(0);
    expect(kneel(1.1).pitch).toBeGreaterThan(0.9); // giữa lạy: cúi sâu
    expect(kneel(1.1 + KNEEL_BOW_PERIOD * 3).pitch).toBeCloseTo(kneel(1.1).pitch);
    expect(labelDrop(POSE_KNEEL)).toBe(KNEEL_DROP);
    // động tác ngắn không áp lên người đang quỳ
    expect(bodyPose(newBodyPose(), POSE_KNEEL, EMOTE_RAISE, 1, 0, 0, 0, 3).arm[1].x).toBeCloseTo(-1.1);
  });

  describe("hip hop và nhảy bar", () => {
    const at = (style: number, beat: number) => bodyPose(newBodyPose(), style, 0, 0, 0, 0, beat);
    /** Các khớp (trừ spin: xoay hết vòng 2π về 0 là cùng hướng). */
    const joints = (o: BodyPose) => [
      o.y, o.pitch, o.roll, o.head, o.headYaw, o.bend, o.squash,
      ...o.arm.flatMap((a) => [a.x, a.y, a.z]), ...o.leg.flatMap((l) => [l.x, l.knee]),
    ];

    it("theo nhịp chung: cùng phách thì cùng dáng, lặp lại sau mỗi bài 8 nhịp, ba điệu khác nhau", () => {
      for (const style of [POSE_HIPHOP, POSE_BAR]) {
        expect(bodyPose(newBodyPose(), style, 0, 0, 0, 0, 123.4)).toEqual(bodyPose(newBodyPose(), style, 0, 5, 0, 0, 123.4));
        const a = joints(at(style, 2.6)), b = joints(at(style, 2.6 + DANCE_BAR_BEATS * 7));
        a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 6));
      }
      for (const beat of [0.5, 2.5, 4.5, 6.5]) {
        expect(joints(at(POSE_HIPHOP, beat))).not.toEqual(joints(at(POSE_DANCE, beat)));
        expect(joints(at(POSE_BAR, beat))).not.toEqual(joints(at(POSE_HIPHOP, beat)));
      }
    });

    it("chuyển động liền mạch: không khớp nào giật giữa hai khung hình (60 fps, 120 BPM)", () => {
      const STEP = 0.033; // phách mỗi khung hình
      for (const style of [POSE_DANCE, POSE_HIPHOP, POSE_BAR]) {
        let prev = joints(at(style, 0));
        for (let beat = STEP; beat < 2 * DANCE_BAR_BEATS; beat += STEP) {
          const cur = joints(at(style, beat));
          const jump = Math.max(...cur.map((v, i) => Math.abs(v - prev[i])));
          expect(jump, `điệu ${style}, nhịp ${beat.toFixed(3)}`).toBeLessThan(0.36);
          prev = cur;
        }
      }
    });

    it("cú đánh đúng phách: 1 trên phách, tắt trong phách, lên lại êm; so le hai bên khi chu kỳ 2", () => {
      expect(hit(3)).toBe(1);
      expect(hit(3.5)).toBeLessThan(0.3);
      expect(hit(3.84)).toBeLessThan(0.01);
      expect(hit(3.999)).toBeGreaterThan(0.99);
      expect(hit(4, 2, 0)).toBe(1);
      expect(hit(4, 2, 1)).toBe(0);
      expect(hit(5, 2, 1)).toBe(1);
    });

    it("hip hop: đấm tay ra trước so le (nhịp 2–3), dừng hình ngồi thấp chỉ tay lên trời (nhịp 6–7)", () => {
      const p2 = at(POSE_HIPHOP, 2), p3 = at(POSE_HIPHOP, 3);
      expect(p2.arm[0].x).toBeCloseTo(-1.6); // phách 2: tay trái duỗi ra trước
      expect(p2.arm[1].x).toBeGreaterThan(-1.1);
      expect(p3.arm[1].x).toBeCloseTo(-1.6); // phách 3: tay phải
      expect(p2.headYaw).toBeGreaterThan(0);
      expect(p3.headYaw).toBeLessThan(0);
      const f = at(POSE_HIPHOP, 6.8);
      expect(f.y).toBeLessThan(-0.08);
      expect(f.leg[0].knee).toBeGreaterThan(1);
      expect(f.arm[0].x).toBeLessThan(-2.5);
      expect(f.arm[0].z).toBeLessThanOrEqual(-RAISE_OUT);
    });

    it("nhảy bar: tay phải đấm lên trời đúng phách, tay giơ cao luôn dang ra ngoài đầu, lắc đầu quẩy (nhịp 4–5)", () => {
      expect(at(POSE_BAR, 1).arm[1].x).toBeLessThan(-2.7);
      expect(at(POSE_BAR, 1.5).arm[1].x).toBeGreaterThan(-2.4);
      for (let beat = 2; beat < 3.55; beat += 0.05) { // trước lúc chuyển đoạn (hạ tay)
        const o = at(POSE_BAR, beat);
        expect(o.arm[0].z).toBeLessThanOrEqual(-RAISE_OUT + 1e-9);
        expect(o.arm[1].z).toBeGreaterThanOrEqual(RAISE_OUT - 1e-9);
      }
      expect(at(POSE_BAR, 4).head).toBeGreaterThan(0.2);
      expect(at(POSE_BAR, 4.5).head).toBeLessThan(0);
    });
  });
});
