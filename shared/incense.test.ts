import { describe, expect, it } from "vitest";
import { ALTAR_NOOK, ALTAR_X, ALTAR_Z, MIN_ROWS } from "./config.ts";
import { INCENSE_CENTER, INCENSE_DUR, INCENSE_KNEEL_SPAN, INCENSE_PLANT_T, INCENSE_SLOTS, incenseStep, pickIncenseSlot } from "./incense.ts";
import { walkRects, walkSegment } from "./stage.ts";

describe("thắp hương: chỗ quỳ", () => {
  it("chỗ quỳ nằm trong chỗ trước bàn thờ, không trùng nhau, cách nhau đủ rộng", () => {
    for (const s of INCENSE_SLOTS) {
      expect(s.x).toBeGreaterThanOrEqual(ALTAR_NOOK.minX);
      expect(s.x).toBeLessThanOrEqual(ALTAR_NOOK.maxX);
      expect(s.z).toBeGreaterThanOrEqual(ALTAR_NOOK.minZ);
      expect(s.z).toBeLessThanOrEqual(ALTAR_NOOK.maxZ);
    }
    for (let i = 0; i < INCENSE_SLOTS.length; i++) for (let j = i + 1; j < INCENSE_SLOTS.length; j++) {
      const a = INCENSE_SLOTS[i], b = INCENSE_SLOTS[j];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(0.7);
    }
  });

  it("lấp chỗ theo hàng: giữa trước, rồi ngồi cạnh hai bên; hàng đầu đầy mới sang hàng sau; hết chỗ = −1", () => {
    const taken = new Set<number>();
    const order: number[] = [];
    for (let i = 0; i < INCENSE_SLOTS.length; i++) { const s = pickIncenseSlot(taken); order.push(s); taken.add(s); }
    expect(pickIncenseSlot(taken)).toBe(-1);
    const first = INCENSE_SLOTS[order[0]];
    expect(first.z).toBe(ALTAR_Z); // giữa chiếu
    // Người thứ hai ngồi ngay cạnh người thứ nhất, cùng hàng.
    const second = INCENSE_SLOTS[order[1]];
    expect(second.x).toBe(first.x);
    expect(Math.abs(second.z - first.z)).toBeCloseTo(0.75);
    // 5 người đầu cùng một hàng (gần bàn thờ nhất), 5 người sau ở hàng sau.
    const xs = order.map((i) => INCENSE_SLOTS[i].x);
    expect(new Set(xs.slice(0, 5)).size).toBe(1);
    expect(xs[5]).toBeGreaterThan(xs[0]);
    // Có người rời chỗ giữa → người mới vào đúng chỗ trống đó.
    taken.delete(order[2]);
    expect(pickIncenseSlot(taken)).toBe(order[2]);
  });

  it("đi được từ lối qua cổng vào chỗ quỳ (trước đây hở 1 m giữa lối đi và chỗ trước bàn thờ)", () => {
    const rects = walkRects(MIN_ROWS);
    for (const s of INCENSE_SLOTS) expect(walkSegment(rects, 0, ALTAR_Z, s.x, s.z)).toEqual({ x: s.x, z: s.z });
  });
});

describe("thắp hương: kịch bản", () => {
  const slot = INCENSE_SLOTS[1];
  it("bắt đầu và kết thúc đứng ở chỗ quỳ, không cầm hương", () => {
    for (const t of [0, INCENSE_DUR, INCENSE_DUR + 5]) {
      const s = incenseStep(t, slot.x, slot.z);
      expect([s.x, s.z, s.kneel, s.holding]).toEqual([slot.x, slot.z, 0, false]);
    }
  });

  it("bước lên lấy hương (sát bàn thờ hơn chỗ quỳ), rồi quỳ ở đúng chỗ, vái đúng 3 vái, cầm hương suốt lúc quỳ", () => {
    let minX = Infinity;
    for (let t = 0; t < 2; t += 0.05) minX = Math.min(minX, incenseStep(t, slot.x, slot.z).x);
    expect(minX).toBeLessThan(slot.x - 0.4);
    expect(minX).toBeGreaterThan(ALTAR_X + 1.2); // không đi xuyên bệ thờ
    let bows = 0, down = false;
    for (let t = INCENSE_KNEEL_SPAN.from; t < INCENSE_KNEEL_SPAN.to; t += 0.02) {
      const s = incenseStep(t, slot.x, slot.z);
      expect(s.kneel).toBe(1);
      expect(s.holding).toBe(true);
      expect([s.x, s.z]).toEqual([slot.x, slot.z]);
      if (s.bow > 0.9 && !down) { bows++; down = true; }
      if (s.bow < 0.1) down = false;
    }
    expect(bows).toBe(INCENSE_KNEEL_SPAN.bows);
    expect(bows).toBe(3);
  });

  it("đứng dậy rồi mới cắm hương: lúc cắm đứng sát bàn thờ, sau đó không còn cầm hương", () => {
    const before = incenseStep(INCENSE_PLANT_T - 0.01, slot.x, slot.z);
    const after = incenseStep(INCENSE_PLANT_T + 0.01, slot.x, slot.z);
    expect(before.kneel).toBe(0);
    expect(before.holding).toBe(true);
    expect(after.holding).toBe(false);
    expect(before.x).toBeLessThan(INCENSE_CENTER.x - 0.4);
    expect(before.reach).toBeGreaterThan(0.9);
  });

  it("hai người quỳ cạnh nhau: suốt kịch bản không bao giờ đứng chồng lên nhau", () => {
    const a = INCENSE_SLOTS[0], b = INCENSE_SLOTS[1];
    for (let t = 0; t < INCENSE_DUR; t += 0.05) {
      const sa = incenseStep(t, a.x, a.z), sb = incenseStep(t, b.x, b.z);
      expect(Math.hypot(sa.x - sb.x, sa.z - sb.z)).toBeGreaterThanOrEqual(0.7);
    }
  });

  it("luôn quay mặt về phía bàn thờ (−x)", () => {
    for (let t = 0; t < INCENSE_DUR; t += 0.25) {
      const s = incenseStep(t, slot.x, slot.z);
      expect(Math.sin(s.yaw)).toBeLessThan(-0.8);
    }
  });
});
