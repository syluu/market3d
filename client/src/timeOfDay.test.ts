import { describe, expect, it } from "vitest";
import { periodAt } from "./timeOfDay.ts";

const at = (h: number, m = 0) => periodAt(new Date(2026, 10, 29, h, m));

describe("periodAt", () => {
  it("trước 12h là trưa, 12h–16h là chiều, từ 16h là tối", () => {
    expect(at(0)).toBe("noon");
    expect(at(11, 59)).toBe("noon");
    expect(at(12)).toBe("afternoon");
    expect(at(15, 59)).toBe("afternoon");
    expect(at(16)).toBe("night");
    expect(at(23, 59)).toBe("night");
  });
});
