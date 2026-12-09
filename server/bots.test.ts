import { describe, expect, it } from "vitest";
import { BOT_NAMES, botName, newBot, planRoute, stepBot, type BotWorld } from "./bots.ts";
import { MIN_ROWS, boundsForRows } from "../shared/config.ts";
import { walkDistance, walkRects } from "../shared/stage.ts";

/** rng có seed (LCG) để test lặp lại được. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };
}

const W: BotWorld = { bounds: boundsForRows(MIN_ROWS), walk: walkRects(MIN_ROWS), rows: MIN_ROWS, slots: [0, 3, 6] };

describe("botName", () => {
  it("chọn tên chưa dùng; hết tên thì User + số, không trùng", () => {
    const rng = seeded(1);
    const used = new Set<string>();
    for (let i = 0; i < 150; i++) {
      const n = botName(used, rng);
      expect(used.has(n)).toBe(false);
      used.add(n);
    }
    for (const n of BOT_NAMES) expect(used.has(n)).toBe(true);
    expect([...used].filter((n) => /^User \d+$/.test(n)).length).toBe(150 - BOT_NAMES.length);
  });
  it("danh sách tên không trùng nhau", () => {
    expect(new Set(BOT_NAMES).size).toBe(BOT_NAMES.length);
  });
});

describe("bot đi dạo", () => {
  it("mọi điểm dừng đều nằm trong vùng đi được", () => {
    const rng = seeded(7);
    for (let i = 0; i < 2000; i++) {
      for (const s of planRoute(W, rng, { x: 0, z: 100 })) expect(walkDistance(W.walk, s.x, s.z)).toBe(0);
    }
  });
  it("ghé sạp: bước cuối đi ngang về phía sạp và dừng ở mép lối đi", () => {
    const rng = seeded(3);
    let seen = 0;
    for (let i = 0; i < 500; i++) {
      const r = planRoute(W, rng);
      if (r.length !== 2 || r[1].z > W.bounds.maxZ || Math.abs(r[1].x) < 5) continue; // bỏ lộ trình xem sân khấu
      seen++;
      expect(r[1].z).toBe(r[0].z);
      expect(Math.sign(r[1].x)).toBe(Math.sign(r[0].x));
      expect(Math.abs(r[1].x)).toBeGreaterThan(Math.abs(r[0].x));
    }
    expect(seen).toBeGreaterThan(100);
  });
  it("chạy lâu không ra khỏi vùng đi, không kẹt một chỗ, có đứng lại xem", () => {
    const rng = seeded(42);
    const bots = Array.from({ length: 20 }, () => newBot(W, rng));
    const start = bots.map((b) => ({ x: b.x, z: b.z }));
    let waiting = 0;
    for (let t = 0; t < 1200; t++) { // 2 phút ở 10 Hz
      for (const b of bots) {
        stepBot(b, W, 0.1, rng);
        expect(walkDistance(W.walk, b.x, b.z)).toBeLessThan(1e-6);
        if (b.waitLeft > 0) waiting++;
      }
    }
    const moved = bots.filter((b, i) => Math.hypot(b.x - start[i].x, b.z - start[i].z) > 1).length;
    expect(moved).toBeGreaterThan(15);
    expect(waiting).toBeGreaterThan(1200 * 20 * 0.2);
  });
  it("bị chặn thì bỏ lộ trình, chọn lại", () => {
    const rng = seeded(5);
    const b = newBot(W, rng);
    b.waitLeft = 0;
    b.x = 5; b.z = 0;
    b.route = [{ x: 50, z: 0, wait: 0 }]; // ngoài vùng đi: đi tới mép rồi đứng im
    for (let i = 0; i < 40; i++) stepBot(b, W, 0.1, rng);
    expect(b.route.some((s) => s.x === 50)).toBe(false);
  });
});
