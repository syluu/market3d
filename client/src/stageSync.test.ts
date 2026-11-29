import { describe, expect, it } from "vitest";
import {
  BEATS_PER_SECTION, MUSIC_FAR, MUSIC_NEAR, RESYNC_SECONDS, STAGE_BPM, beatAt, musicPosition, musicVolume, newBeatState,
  resyncTarget, slideIndex,
} from "./stageSync.ts";

describe("slideIndex", () => {
  it("chạy vòng theo giờ server: mọi máy cùng giờ → cùng slide", () => {
    expect(slideIndex(0, 3, 8)).toBe(0);
    expect(slideIndex(7999, 3, 8)).toBe(0);
    expect(slideIndex(8000, 3, 8)).toBe(1);
    expect(slideIndex(16_000, 3, 8)).toBe(2);
    expect(slideIndex(24_000, 3, 8)).toBe(0);
    const t = Date.UTC(2026, 10, 29, 12, 0, 0);
    expect(slideIndex(t, 5, 10)).toBe(slideIndex(t + 999, 5, 10));
  });
  it("không có slide / thời gian sai → -1; một slide → luôn 0", () => {
    expect(slideIndex(1234, 0, 8)).toBe(-1);
    expect(slideIndex(1234, 3, 0)).toBe(-1);
    expect(slideIndex(9_999_999, 1, 8)).toBe(0);
  });
});

describe("beatAt", () => {
  const beatMs = 60_000 / STAGE_BPM;
  it("nhịp và pha theo thời gian từ lúc bật; kick mạnh đầu nhịp, tắt dần", () => {
    const s = newBeatState();
    beatAt(0, s);
    expect(s.beat).toBe(0);
    expect(s.kick).toBeCloseTo(1);
    beatAt(beatMs * 2.5, s);
    expect(s.beat).toBe(2);
    expect(s.phase).toBeCloseTo(0.5);
    expect(s.kick).toBeLessThan(0.1);
    expect(s.hat).toBeGreaterThan(0.9);
    beatAt(beatMs * 5.01, s); // nhịp 5: không phải đầu ô nhịp → nhẹ hơn
    expect(s.kick).toBeLessThan(0.75);
  });
  it("cùng thời điểm → cùng trạng thái (đồng bộ giữa các máy), không cấp phát object mới", () => {
    const a = newBeatState(), b = newBeatState();
    expect(beatAt(123_456, a)).toBe(a);
    beatAt(123_456, b);
    expect(a).toEqual(b);
  });
  it("đổi kiểu hiệu ứng theo đoạn 16 nhịp; đoạn thứ 4 mỗi chu kỳ là drop (energy = 1)", () => {
    const s = newBeatState();
    beatAt(beatMs * (BEATS_PER_SECTION * 3 + 1), s);
    expect(s.section).toBe(3);
    expect(s.energy).toBe(1);
    beatAt(beatMs * 1, s);
    expect(s.section).toBe(0);
    expect(s.energy).toBeGreaterThanOrEqual(0.6);
    expect(s.energy).toBeLessThan(0.86);
    const patterns = new Set<number>();
    for (let k = 0; k < 40; k++) { beatAt(beatMs * BEATS_PER_SECTION * k, s); patterns.add(s.pattern); expect(s.palette).toBeLessThan(6); }
    expect(patterns.size).toBeGreaterThan(2);
  });
  it("thời gian âm (đồng hồ lệch) → như lúc bắt đầu", () => {
    expect(beatAt(-5000, newBeatState()).beat).toBe(0);
  });
});

describe("musicVolume", () => {
  it("to nhất gần sân khấu, giảm dần, không nghe quá 60 m; nhân âm lượng admin", () => {
    expect(musicVolume(0, 0.8)).toBe(0.8);
    expect(musicVolume(MUSIC_NEAR, 1)).toBe(1);
    const mid = musicVolume((MUSIC_NEAR + MUSIC_FAR) / 2, 1);
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(0.5);
    expect(musicVolume(MUSIC_FAR, 1)).toBe(0);
    expect(musicVolume(200, 1)).toBe(0);
    expect(musicVolume(30, 1)).toBeGreaterThan(musicVolume(40, 1));
    expect(musicVolume(0, 2)).toBe(1);
    expect(musicVolume(0, -1)).toBe(0);
  });
});

describe("musicPosition / resyncTarget", () => {
  const start = 1_000_000;
  it("vị trí chung = (giờ server − lúc bật) mod độ dài bài", () => {
    expect(musicPosition(start + 30_000, start, 200)).toBeCloseTo(30);
    expect(musicPosition(start + 230_000, start, 200)).toBeCloseTo(30);
    expect(musicPosition(start - 5000, start, 200)).toBe(0);
    expect(musicPosition(start + 1000, start, NaN)).toBeNull();
    expect(musicPosition(start + 1000, start, Infinity)).toBeNull(); // luồng trực tiếp: không tua
  });
  it("chỉ tua khi lệch > 1.5 s; lệch tính vòng ở cuối/đầu bài", () => {
    expect(resyncTarget(30.4, 30, 200)).toBeNull();
    expect(resyncTarget(30 + RESYNC_SECONDS + 0.1, 30, 200)).toBe(30);
    expect(resyncTarget(10, 30, 200)).toBe(30);
    expect(resyncTarget(199.5, 0.3, 200)).toBeNull(); // vừa lặp lại: lệch thật 0.8 s
    expect(resyncTarget(5, null, 200)).toBeNull();
  });
});
