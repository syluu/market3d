import { describe, expect, it } from "vitest";
import { POSE_DANCE, POSE_GROUND, POSE_LIE, POSE_SIT, POSE_STAND } from "./config.ts";
import {
  EMOTES, EMOTE_BECKON, EMOTE_GROUND, EMOTE_KEYS, EMOTE_LIE, EMOTE_WAVE, REACTIONS, emoteById, emoteFromCommand, isRestPose, reactionById,
} from "./emotes.ts";

describe("emotes", () => {
  it("id theo thứ tự 1..n, mỗi động tác có một phím tắt", () => {
    expect(EMOTES.map((e) => e.id)).toEqual(EMOTES.map((_, i) => i + 1));
    expect(EMOTE_KEYS.length).toBe(EMOTES.length);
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
