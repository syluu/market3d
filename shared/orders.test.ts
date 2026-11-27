import { describe, expect, it } from "vitest";
import { addDays, bankName, formatVnd, vnToday } from "./orders.ts";

describe("ngày giờ Việt Nam", () => {
  it("vnToday theo UTC+7", () => {
    expect(vnToday(new Date("2026-11-27T16:59:00Z"))).toBe("2026-11-27");
    expect(vnToday(new Date("2026-11-27T17:00:00Z"))).toBe("2026-11-28");
  });
  it("addDays qua tháng, qua năm", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("hiển thị", () => {
  it("formatVnd, bankName", () => {
    expect(formatVnd(1234567)).toBe("1.234.567 đ");
    expect(bankName("970436")).toBe("Vietcombank");
    expect(bankName("000000")).toBe("000000");
  });
});
