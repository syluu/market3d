import { describe, expect, it } from "vitest";
import { PERSON_GAP, avoidPeople } from "./crowd.ts";

const dist = (x: number, z: number, o: { x: number; z: number }) => Math.hypot(x - o.x, z - o.z);

describe("crowd: avoidPeople", () => {
  it("không có ai gần: giữ nguyên bước", () => {
    expect(avoidPeople(0, 0, 0.1, 0.05, [{ x: 5, z: 5 }])).toEqual({ dx: 0.1, dz: 0.05 });
  });

  it("đi thẳng vào người khác: dừng ở mép, không xuyên qua", () => {
    const o = { x: 0, z: 1 };
    let x = 0, z = 0;
    for (let i = 0; i < 100; i++) {
      const s = avoidPeople(x, z, 0, 0.07, [o]);
      x += s.dx; z += s.dz;
      expect(dist(x, z, o)).toBeGreaterThanOrEqual(PERSON_GAP - 1e-9);
    }
    expect(z).toBeCloseTo(1 - PERSON_GAP);
  });

  it("đi chéo vào người khác: trượt quanh họ rồi đi tiếp", () => {
    const o = { x: 0.1, z: 1 };
    let x = 0, z = 0;
    for (let i = 0; i < 60; i++) {
      const s = avoidPeople(x, z, 0, 0.07, [o]);
      x += s.dx; z += s.dz;
      expect(dist(x, z, o)).toBeGreaterThanOrEqual(PERSON_GAP - 1e-9);
    }
    expect(z).toBeGreaterThan(2); // đã vượt qua người kia
  });

  it("đang chồng lên người khác: đi ra xa được, đi sâu vào thì không", () => {
    const o = { x: 0.2, z: 0 };
    const away = avoidPeople(0, 0, -0.05, 0, [o]);
    expect(away.dx).toBeCloseTo(-0.05);
    const into = avoidPeople(0, 0, 0.05, 0, [o]);
    expect(dist(into.dx, into.dz, o)).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });

  it("chen giữa hai người đứng sát nhau: không lấn vào ai", () => {
    const a = { x: -0.35, z: 1 }, b = { x: 0.35, z: 1 };
    let x = 0, z = 0;
    for (let i = 0; i < 40; i++) {
      const s = avoidPeople(x, z, 0, 0.07, [a, b]);
      x += s.dx; z += s.dz;
    }
    expect(dist(x, z, a)).toBeGreaterThanOrEqual(PERSON_GAP - 0.02);
    expect(dist(x, z, b)).toBeGreaterThanOrEqual(PERSON_GAP - 0.02);
  });
});
