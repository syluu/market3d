import { describe, expect, it } from "vitest";
import { POSE_BAR, POSE_DANCE, POSE_GROUND, POSE_HIPHOP, POSE_KNEEL, POSE_LIE, POSE_SIT, POSE_STAND, isDancePose } from "./config.ts";
import {
  EMOTES, EMOTE_BAR, EMOTE_BECKON, EMOTE_GROUND, EMOTE_HIPHOP, EMOTE_KEYS, EMOTE_KNEEL, EMOTE_LIE, EMOTE_PRAY, EMOTE_WAVE, REACTIONS, emoteById, emoteFromCommand, isRestPose, reactionById,
} from "./emotes.ts";

describe("emotes", () => {
  it("id theo thứ tự 1..n; phím tắt không trùng, không nhiều hơn số động tác", () => {
    expect(EMOTES.map((e) => e.id)).toEqual(EMOTES.map((_, i) => i + 1));
    expect(EMOTE_KEYS.length).toBeLessThanOrEqual(EMOTES.length);
    expect(new Set(EMOTE_KEYS).size).toBe(EMOTE_KEYS.length);
  });

  it("lạy và quỳ gối: lệnh chat; quỳ là tư thế giữ", () => {
    expect(emoteFromCommand("/lạy")?.id).toBe(EMOTE_PRAY);
    expect(emoteFromCommand("/quỳ gối")?.id).toBe(EMOTE_KNEEL);
    expect(emoteById(EMOTE_KNEEL)?.pose).toBe(POSE_KNEEL);
    expect(isRestPose(POSE_KNEEL)).toBe(true);
  });

  it("hip hop và nhảy bar: lệnh chat, là tư thế nhảy giữ; phím tắt cũ không đổi", () => {
    expect(emoteFromCommand("/hiphop")?.id).toBe(EMOTE_HIPHOP);
    expect(emoteFromCommand("/hip hop")?.id).toBe(EMOTE_HIPHOP);
    expect(emoteFromCommand("/nhảy bar")?.id).toBe(EMOTE_BAR);
    expect(emoteFromCommand("/quẩy")?.id).toBe(EMOTE_BAR);
    expect(emoteById(EMOTE_HIPHOP)?.pose).toBe(POSE_HIPHOP);
    expect(emoteById(EMOTE_BAR)?.pose).toBe(POSE_BAR);
    expect([POSE_DANCE, POSE_HIPHOP, POSE_BAR].every((p) => isDancePose(p) && isRestPose(p))).toBe(true);
    expect([POSE_STAND, POSE_SIT, POSE_GROUND, POSE_LIE, POSE_KNEEL].some(isDancePose)).toBe(false);
    expect(EMOTES.slice(0, EMOTE_KEYS.length).some((e) => e.id === EMOTE_HIPHOP || e.id === EMOTE_BAR)).toBe(false);
  });

  it("chỉ mời khách làm được khi ngồi ghế; cảm xúc có id riêng", () => {
    expect(EMOTES.filter((e) => e.seated).map((e) => e.id)).toEqual([EMOTE_BECKON]);
    expect(emoteFromCommand("/mời khách")?.id).toBe(EMOTE_BECKON);
    expect(new Set(REACTIONS.map((r) => r.id)).size).toBe(REACTIONS.length);
    expect(reactionById(1)?.icon).toBe("❤️");
    expect(reactionById("1")).toBeUndefined();
  });

  it("lệnh chat: có dấu / không dấu / hoa thường / khoảng trắng đều nhận", () => {
    expect(emoteFromCommand("/vẫy")?.id).toBe(EMOTE_WAVE);
    expect(emoteFromCommand("  /VAY ")?.id).toBe(EMOTE_WAVE);
    expect(emoteFromCommand("/ngồi bệt")?.id).toBe(EMOTE_GROUND);
    expect(emoteFromCommand("/nằm")?.id).toBe(EMOTE_LIE);
    expect(emoteFromCommand("/đứng")).toBeUndefined();
    expect(emoteFromCommand("vẫy")).toBeNull();
  });

  it("không có hai động tác trùng lệnh", () => {
    const all = EMOTES.flatMap((e) => e.cmds);
    expect(new Set(all).size).toBe(all.length);
  });

  it("emoteById chỉ nhận số hợp lệ; tư thế giữ là ngồi bệt và nằm", () => {
    expect(emoteById(EMOTE_LIE)?.pose).toBe(POSE_LIE);
    expect(emoteById("2")).toBeUndefined();
    expect(emoteById(99)).toBeUndefined();
    expect([POSE_STAND, POSE_SIT, POSE_GROUND, POSE_LIE, POSE_DANCE].map(isRestPose)).toEqual([false, false, true, true, true]);
  });
});
