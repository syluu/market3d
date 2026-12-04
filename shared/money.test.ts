import { describe, expect, it } from "vitest";
import { formatVnd } from "./money.ts";
import { formatVnd as sellerVnd } from "./seller.ts";
import { formatVnd as ordersVnd } from "./orders.ts";
import { formatVnd as notifyVnd } from "./notify.ts";

describe("formatVnd", () => {
  it("số theo vi-VN + dấu cách + đ", () => {
    expect(formatVnd(50000)).toBe("50.000 đ");
    expect(formatVnd(1234567)).toBe("1.234.567 đ");
    expect(formatVnd(0)).toBe("0 đ");
  });
  it("các tên cũ dùng chung một cách viết", () => {
    for (const f of [sellerVnd, ordersVnd, notifyVnd]) expect(f(25000)).toBe("25.000 đ");
  });
});
