import { describe, expect, it } from "vitest";
import { YT_START_GRACE_MS, ytStartVerdict, ytVolume } from "./stageYouTube.ts";
import { backendKind } from "./stageMusic.ts";
import { YT_STATE } from "./youtubeApi.ts";

describe("nhạc sân khấu YouTube: logic thuần", () => {
  it("chọn cách phát theo link", () => {
    expect(backendKind("https://youtu.be/dQw4w9WgXcQ?si=x")).toBe("youtube");
    expect(backendKind("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("youtube");
    expect(backendKind("https://cdn.example.com/bai.mp3")).toBe("audio");
    expect(backendKind("https://www.youtube.com/@kenh")).toBe("audio"); // server không cho lưu link này
  });
  it("sau playVideo(): đang phát có tiếng = được; phát mà bị tắt tiếng = bị chặn", () => {
    expect(ytStartVerdict(YT_STATE.PLAYING, 100, false)).toBe("playing");
    expect(ytStartVerdict(YT_STATE.PLAYING, 100, true)).toBe("blocked");
  });
  it("chưa phát: chờ tới hết thời gian ân hạn rồi mới coi là bị chặn; đang tải thì cứ chờ", () => {
    for (const s of [YT_STATE.UNSTARTED, YT_STATE.CUED, YT_STATE.PAUSED]) {
      expect(ytStartVerdict(s, YT_START_GRACE_MS - 1, false)).toBe("pending");
      expect(ytStartVerdict(s, YT_START_GRACE_MS, false)).toBe("blocked");
    }
    expect(ytStartVerdict(YT_STATE.BUFFERING, 60_000, false)).toBe("pending");
  });
  it("âm lượng trình phát 0–100 theo khoảng cách và âm lượng admin", () => {
    expect(ytVolume(5, 0.8)).toBe(80);
    expect(ytVolume(14, 1)).toBe(100);
    expect(ytVolume(37, 1)).toBe(25);
    expect(ytVolume(60, 1)).toBe(0);
    expect(ytVolume(200, 1)).toBe(0);
    expect(ytVolume(5, 2)).toBe(100);
    for (let d = 0; d < 70; d += 3) expect(Number.isInteger(ytVolume(d, 0.73))).toBe(true);
  });
});
