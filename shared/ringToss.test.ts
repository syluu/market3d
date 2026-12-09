import { describe, expect, it } from "vitest";
import {
  BOTTLES, EMPTY_TOSS_BOARD, RT, TOSS_LANES, TOSS_MAX_SCORE, TOSS_RECENT, addToBoard, flightPoint, judge, landing, laneSpot, pickLane, powerAt,
  powerFor, restY, tossOutcome, validToss, verdict, wobbleFor,
} from "./ringToss.ts";
import { ENTRANCE_PATH } from "./config.ts";

describe("ném vòng", () => {
  it("thanh lực đi 0 → 1 → 0", () => {
    expect(powerAt(0)).toBe(0);
    expect(powerAt(RT.POWER_PERIOD / 4)).toBeCloseTo(0.5);
    expect(powerAt(RT.POWER_PERIOD / 2)).toBeCloseTo(1);
    expect(powerAt(RT.POWER_PERIOD * 0.75)).toBeCloseTo(0.5);
    expect(powerAt(RT.POWER_PERIOD)).toBeCloseTo(0);
  });

  it("vạch lực của từng hàng nằm giữa thanh, xa hơn thì lực lớn hơn", () => {
    const m = RT.ROWS.map(powerFor);
    expect(m[0]).toBeGreaterThan(0.1);
    expect(m[2]).toBeLessThan(0.9);
    expect(m[0]).toBeLessThan(m[1]);
    expect(landing(m[1], 0).d).toBeCloseTo(RT.ROWS[1]);
  });

  it("lực và góc ngắm ra điểm rơi; góc bị giới hạn", () => {
    expect(landing(0, 0)).toEqual({ d: RT.D_MIN, lat: 0 });
    expect(landing(1, 0).d).toBeCloseTo(RT.D_MAX);
    const r = landing(0.5, 1);
    expect(r.lat).toBeCloseTo((RT.D_MIN + RT.D_MAX) / 2 * Math.sin(RT.AIM_MAX));
    expect(landing(0.5, 0, [1, -1]).lat).toBeCloseTo(-RT.WOBBLE);
  });

  it("mọi chai đều ném trúng được (lực 0–1, góc trong giới hạn)", () => {
    for (const b of BOTTLES) {
      const aim = Math.atan2(b.lat, b.d);
      const dist = Math.hypot(b.d, b.lat);
      const power = (dist - RT.D_MIN) / (RT.D_MAX - RT.D_MIN);
      expect(power).toBeGreaterThan(0);
      expect(power).toBeLessThan(1);
      expect(Math.abs(aim)).toBeLessThan(RT.AIM_MAX);
      const j = judge(landing(power, aim));
      expect(j.kind).toBe("hit");
    }
  });

  it("trúng / chạm miệng / trượt và điểm theo hàng", () => {
    expect(judge({ d: RT.ROWS[0], lat: 0 })).toEqual({ kind: "hit", bottle: 1, points: 1 });
    expect(judge({ d: RT.ROWS[2] + 0.05, lat: RT.COLS[2] })).toEqual({ kind: "hit", bottle: 8, points: 3 });
    expect(judge({ d: RT.ROWS[1] + 0.15, lat: 0 })).toEqual({ kind: "rim", bottle: 4 });
    expect(judge({ d: 3.3, lat: 0 }).kind).toBe("miss");
  });

  it("vòng trượt nằm trên bậc bàn hoặc mặt cỏ", () => {
    expect(restY({ d: RT.ROWS[1] + 0.1, lat: 0.2 })).toBe(RT.STEP_Y[1]);
    expect(restY({ d: 3.4, lat: 0 })).toBe(0);
    expect(restY({ d: RT.ROWS[1], lat: 1.2 })).toBe(0);
  });

  it("vòng bay theo parabol, đúng điểm đầu / cuối", () => {
    expect(flightPoint([0, 1, 0], [4, 1, 0], 0, 1)).toEqual([0, 1, 0]);
    expect(flightPoint([0, 1, 0], [4, 1, 0], 1, 1)).toEqual([4, 1, 0]);
    expect(flightPoint([0, 1, 0], [4, 1, 0], 0.5, 1)).toEqual([2, 2, 0]);
  });

  it("lời khen", () => {
    expect(verdict(0)).toContain("thử lại");
    expect(verdict(5)).toContain("Thần");
  });
});

describe("ném vòng: làn, seed, bảng điểm", () => {
  it("3 làn đứng trong lối qua cổng, cách nhau, chừa chỗ cho lều Tarot (z ≈ −5)", () => {
    const zs = Array.from({ length: TOSS_LANES }, (_, i) => laneSpot(i));
    for (const s of zs) {
      expect(s.x).toBeLessThanOrEqual(ENTRANCE_PATH.maxX);
      expect(s.z).toBeLessThan(ENTRANCE_PATH.maxZ);
      expect(s.z + 1.0).toBeLessThan(-7); // mép gian (~1 m quanh làn ngoài) không lấn lều Tarot ở z ≈ −5 ± 1.5
    }
    expect(zs[0].z).toBeGreaterThan(zs[1].z);
    expect(zs[1].z - zs[2].z).toBeGreaterThan(1.5);
  });

  it("chọn làn trống gần nhất", () => {
    expect(pickLane(new Set(), laneSpot(2).z)).toBe(2);
    expect(pickLane(new Set([2]), laneSpot(2).z)).toBe(1);
    expect(pickLane(new Set([0, 1, 2]), 0)).toBe(-1);
  });

  it("độ rung tay theo seed: cùng seed cùng số, trong −1..1, khác vòng khác số", () => {
    expect(wobbleFor(12345, 0)).toEqual(wobbleFor(12345, 0));
    expect(wobbleFor(12345, 0)).not.toEqual(wobbleFor(12345, 1));
    expect(wobbleFor(12345, 0)).not.toEqual(wobbleFor(54321, 0));
    for (let i = 0; i < 200; i++) for (const v of wobbleFor(i * 7919, i % 5)) { expect(v).toBeGreaterThanOrEqual(-1); expect(v).toBeLessThanOrEqual(1); }
  });

  it("ngắm đúng chai, lực đúng vạch thì trúng với mọi seed (rung tay nhỏ hơn vùng trúng)", () => {
    for (let seed = 1; seed < 60; seed++) {
      const b = BOTTLES[seed % BOTTLES.length];
      const r = tossOutcome(seed, seed % 5, powerFor(Math.hypot(b.d, b.lat)), Math.atan2(b.lat, b.d));
      expect(r.j.kind).toBe("hit");
    }
  });

  it("kiểm tra lực / góc gửi lên", () => {
    expect(validToss(0.5, 0)).toBe(true);
    expect(validToss(1.2, 0)).toBe(false);
    expect(validToss(0.5, 1)).toBe(false);
    expect(validToss(NaN, 0)).toBe(false);
    expect(validToss("0.5", 0)).toBe(false);
  });

  it("bảng điểm: kỷ lục chỉ đổi khi cao hơn hẳn, giữ 10 lượt gần nhất", () => {
    const e = (name: string, score: number) => ({ name, score, hits: Math.min(5, score), at: "2026-12-09T10:00:00Z" });
    let r = addToBoard(EMPTY_TOSS_BOARD, e("An", 5));
    expect(r.top).toBe(true);
    r = addToBoard(r.board, e("Bình", 5));
    expect(r.top).toBe(false);
    expect(r.board.top?.name).toBe("An"); // bằng điểm: người đạt trước giữ kỷ lục
    r = addToBoard(r.board, e("Chi", 9));
    expect(r.top).toBe(true);
    let b = r.board;
    for (let i = 0; i < 15; i++) b = addToBoard(b, e("N" + i, 1)).board;
    expect(b.recent).toHaveLength(TOSS_RECENT);
    expect(b.recent[0].name).toBe("N14");
    expect(b.top?.name).toBe("Chi");
    expect(TOSS_MAX_SCORE).toBe(15);
  });
});
