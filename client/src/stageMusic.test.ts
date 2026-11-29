import { describe, expect, it } from "vitest";
import { AUDIO_FAR, AUDIO_NEAR, backendKind, reopenChipVisible } from "./stageMusic.ts";

describe("nút “Mở nhạc sân khấu” (sau khi thu gọn trình phát YouTube)", () => {
  const base = { youtube: true, muted: true, failed: false, dist: 10 };
  it("chỉ khi nhạc YouTube, đã thu gọn (= tắt tiếng), link không lỗi, trong tầm nghe", () => {
    expect(reopenChipVisible(false, base)).toBe(true);
    expect(reopenChipVisible(false, { ...base, youtube: false })).toBe(false); // MP3: đã có nút 🔊 / 🔇
    expect(reopenChipVisible(false, { ...base, muted: false })).toBe(false); // đang mở bảng
    expect(reopenChipVisible(true, { ...base, failed: true })).toBe(false);
  });
  it("cùng tầm với trình phát: hiện khi vào ≤ AUDIO_NEAR, giữ tới AUDIO_FAR", () => {
    const mid = (AUDIO_NEAR + AUDIO_FAR) / 2;
    expect(reopenChipVisible(false, { ...base, dist: mid })).toBe(false);
    expect(reopenChipVisible(true, { ...base, dist: mid })).toBe(true);
    expect(reopenChipVisible(true, { ...base, dist: AUDIO_FAR + 1 })).toBe(false);
  });
  it("bài trong thư viện (stage-audio/…) phát bằng <audio>, không có bảng", () => {
    expect(backendKind("stage-audio/0b7a3c1e-1234-4abc-8def-0123456789ab.mp3")).toBe("audio");
  });
});
