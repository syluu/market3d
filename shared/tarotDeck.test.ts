import { describe, expect, it } from "vitest";
import { FAN_SIZE, PICK, POSITIONS, TAROT_DECK, TOPICS, dealFan, readingFor, shuffled } from "./tarotDeck.ts";

/** rng lặp lại được (LCG) cho test. */
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe("bộ bài Tarot", () => {
  it("đủ 22 lá Ẩn chính, số 0 → 21, không trùng, đủ lời giải mọi chủ đề", () => {
    expect(TAROT_DECK.map((c) => c.n)).toEqual(Array.from({ length: 22 }, (_, i) => i));
    expect(new Set(TAROT_DECK.map((c) => c.vi)).size).toBe(22);
    for (const c of TAROT_DECK) {
      for (const t of TOPICS) expect(c[t.id].length).toBeGreaterThan(10);
      expect(c.advice.length).toBeGreaterThan(5);
      expect(c.hue).toHaveLength(2);
    }
  });

  it("xáo bài giữ nguyên các lá, không sửa mảng gốc", () => {
    const before = TAROT_DECK.map((c) => c.n);
    const s = shuffled(TAROT_DECK, seeded(7));
    expect(s.map((c) => c.n).sort((a, b) => a - b)).toEqual(before);
    expect(TAROT_DECK.map((c) => c.n)).toEqual(before);
    expect(s.map((c) => c.n)).not.toEqual(before);
  });

  it("bày FAN_SIZE lá khác nhau; mỗi lần một khác", () => {
    const rng = seeded(42);
    const a = dealFan(rng), b = dealFan(rng);
    expect(a).toHaveLength(FAN_SIZE);
    expect(new Set(a.map((c) => c.n)).size).toBe(FAN_SIZE);
    expect(a.map((c) => c.n)).not.toEqual(b.map((c) => c.n));
  });

  it("lời giải: 3 vị trí theo thứ tự, câu theo chủ đề, lời dặn của lá Tương lai", () => {
    const cards = [TAROT_DECK[0], TAROT_DECK[19], TAROT_DECK[17]];
    const r = readingFor(cards, "love");
    expect(r.lines.map((l) => l.position)).toEqual(POSITIONS.map((p) => p.label));
    expect(r.lines[1].text).toBe(TAROT_DECK[19].love);
    expect(r.advice).toBe(TAROT_DECK[17].advice);
    expect(() => readingFor(cards.slice(0, PICK - 1), "general")).toThrow();
  });
});
