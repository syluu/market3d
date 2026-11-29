import { describe, expect, it } from "vitest";
import { POSE_GROUND, POSE_LIE, POSE_SIT, POSE_STAND } from "./config.ts";
import { EMOTES, EMOTE_GROUND, EMOTE_LIE, EMOTE_WAVE, emoteById, emoteFromCommand, isRestPose } from "./emotes.ts";

describe("emotes", () => {
  it("8 động tác, id 1–8 theo thứ tự (phím tắt = số thứ tự)", () => {
    expect(EMOTES.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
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
    expect([POSE_STAND, POSE_SIT, POSE_GROUND, POSE_LIE].map(isRestPose)).toEqual([false, false, true, true]);
  });
});
