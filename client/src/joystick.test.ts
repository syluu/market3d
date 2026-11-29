import { describe, expect, it } from "vitest";
import { stickValue } from "./joystick.ts";

describe("joystick: stickValue", () => {
  it("giữa tâm và trong vùng chết: đứng yên", () => {
    expect(stickValue(0, 0)).toEqual({ x: 0, y: 0 });
    expect(stickValue(3, 2, 44, 0.12)).toEqual({ x: 0, y: 0 });
  });
  it("kéo tới mép hoặc ra ngoài: độ lớn 1, giữ hướng", () => {
    const v = stickValue(0, -44, 44, 0.12);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(-1);
    const far = stickValue(300, 0, 44, 0.12);
    expect(far.x).toBeCloseTo(1);
    const diag = stickValue(100, 100, 44, 0.12);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1);
  });
  it("kéo nửa chừng: đi chậm hơn, tăng dần theo độ kéo", () => {
    const a = Math.hypot(...Object.values(stickValue(15, 0, 44, 0.12)) as [number, number]);
    const b = Math.hypot(...Object.values(stickValue(30, 0, 44, 0.12)) as [number, number]);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(1);
  });
});
