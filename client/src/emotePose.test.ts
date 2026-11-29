import { describe, expect, it } from "vitest";
import { POSE_GROUND, POSE_LIE, POSE_SIT, POSE_STAND } from "../../shared/config.ts";
import { EMOTES, EMOTE_BOW, EMOTE_CLAP, EMOTE_JUMP, EMOTE_RAISE } from "../../shared/emotes.ts";
import { GROUND_DROP, bodyPose, envelope, labelDrop, newBodyPose } from "./emotePose.ts";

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
});
