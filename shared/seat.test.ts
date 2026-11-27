import { describe, expect, it } from "vitest";
import { BOUNDS, STALL_OFFSET_X } from "./config.ts";
import {
  SEAT_INSET, SIT_RANGE, SIT_RANGE_SERVER, STALL_DEPTH, counterFrontMid, nearCounter, seatPosition, seatYawForX, standPosition,
} from "./seat.ts";

describe("shared/seat", () => {
  it("mép trước quầy: giữa sạp theo z, cách tâm sạp nửa chiều sâu về phía lối đi", () => {
    expect(counterFrontMid(3)).toEqual({ x: expect.closeTo(7.0), z: expect.closeTo(6.5) }); // B02
    expect(counterFrontMid(0)).toEqual({ x: expect.closeTo(-7.0), z: 0 }); // A01
  });

  it("ghế nằm giữa mặt sau quầy và mặt trước kệ, quay mặt ra lối đi", () => {
    const counterBack = STALL_OFFSET_X - STALL_DEPTH / 2 + 0.95;
    const shelfFront = STALL_OFFSET_X + STALL_DEPTH / 2 - 0.6;
    for (const slot of [0, 1, 6, 7]) {
      const s = seatPosition(slot);
      expect(Math.abs(s.x)).toBeGreaterThan(counterBack + 0.3); // còn chỗ cho đầu gối
      expect(Math.abs(s.x)).toBeLessThan(shelfFront - 0.2); // còn chỗ cho lưng
      expect(Math.abs(s.x)).toBeCloseTo(STALL_OFFSET_X + SEAT_INSET);
    }
    expect(seatPosition(0).yaw).toBeCloseTo(Math.PI / 2); // bên trái → nhìn về +x
    expect(seatPosition(1).yaw).toBeCloseTo(-Math.PI / 2); // bên phải → nhìn về −x
    expect(seatYawForX(-8.75)).toBeCloseTo(Math.PI / 2);
    expect(seatYawForX(8.75)).toBeCloseTo(-Math.PI / 2);
  });

  it("chỗ đứng dậy: mép lối đi trước sạp, luôn nằm trong BOUNDS", () => {
    expect(standPosition(0, BOUNDS)).toEqual({ x: BOUNDS.minX, z: 0 });
    expect(standPosition(3, BOUNDS)).toEqual({ x: BOUNDS.maxX, z: 6.5 });
    const far = standPosition(2 * 40, BOUNDS); // ô ngoài số hàng của BOUNDS
    expect(far.z).toBe(BOUNDS.maxZ);
  });

  it("nearCounter theo khoảng cách tới mép trước quầy", () => {
    expect(nearCounter(1, BOUNDS.maxX, 0, SIT_RANGE)).toBe(true); // mép lối đi: cách 0.8 m
    expect(nearCounter(1, BOUNDS.maxX, 3.1, SIT_RANGE)).toBe(false);
    expect(nearCounter(1, BOUNDS.maxX, 3.1, SIT_RANGE_SERVER)).toBe(true); // server dễ hơn 0.5 m cho lệch mạng
    expect(nearCounter(1, -6, 0, SIT_RANGE_SERVER)).toBe(false); // bên kia lối đi
  });
});
