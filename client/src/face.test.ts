import { describe, expect, it } from "vitest";
import { POSE_BAR, POSE_DANCE, POSE_HIPHOP, POSE_LIE, POSE_SIT, POSE_STAND } from "../../shared/config.ts";
import { EMOTE_CHEER, EMOTE_LAUGH, EMOTE_WAVE, EMOTE_WOW } from "../../shared/emotes.ts";
import { BLINK_CLOSED, blinkScale, faceFor } from "./face.ts";

describe("nét mặt chibi", () => {
  it("đổi theo động tác: cười / hoan hô → ^ ^, ngạc nhiên → O, nhảy múa → mắt sao, nằm → ngủ", () => {
    expect(faceFor(POSE_STAND, 0)).toBe("normal");
    expect(faceFor(POSE_STAND, EMOTE_WAVE)).toBe("normal");
    expect(faceFor(POSE_STAND, EMOTE_LAUGH)).toBe("happy");
    expect(faceFor(POSE_SIT, EMOTE_CHEER)).toBe("happy");
    expect(faceFor(POSE_STAND, EMOTE_WOW)).toBe("wow");
    expect(faceFor(POSE_DANCE, 0)).toBe("star");
    expect(faceFor(POSE_HIPHOP, 0)).toBe("star");
    expect(faceFor(POSE_BAR, 0)).toBe("star");
    expect(faceFor(POSE_LIE, 0)).toBe("sleep");
  });

  it("chớp mắt ngắn, vài giây một lần, mỗi người lệch pha", () => {
    const sample = (seed: number) => Array.from({ length: 1000 }, (_, i) => blinkScale(i * 0.01, seed));
    for (const seed of [1, 2, 3, 7]) {
      const s = sample(seed); // 10 giây
      const closed = s.filter((v) => v < 1).length * 0.01;
      expect(closed).toBeGreaterThan(BLINK_CLOSED); // có chớp
      expect(closed).toBeLessThan(1); // phần lớn thời gian mở mắt
    }
    expect(sample(1)).not.toEqual(sample(2));
  });
});
