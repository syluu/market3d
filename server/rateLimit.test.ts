import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rateLimit.ts";

describe("RateLimiter", () => {
  it("cho qua tới giới hạn rồi chặn; mỗi người đếm riêng; sang phút mới thì mở lại", () => {
    let t = 0;
    const l = new RateLimiter(3, 60_000, () => t);
    expect([l.take("a"), l.take("a"), l.take("a"), l.take("a")]).toEqual([true, true, true, false]);
    expect(l.take("b")).toBe(true);
    t = 59_999;
    expect(l.take("a")).toBe(false);
    t = 60_000;
    expect(l.take("a")).toBe(true);
  });
});
