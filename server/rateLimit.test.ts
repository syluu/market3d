import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { RateLimiter, clientIp, proxyHops } from "./rateLimit.ts";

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

describe("clientIp / proxyHops", () => {
  const req = (xff: string | undefined, socket = "10.9.9.9") =>
    ({ headers: xff === undefined ? {} : { "x-forwarded-for": xff }, socket: { remoteAddress: socket } }) as unknown as Request;

  it("lấy phần tử thứ hops tính từ cuối X-Forwarded-For (proxy tự nối vào cuối, người gọi không giả được)", () => {
    expect(clientIp(req("1.1.1.1, 2.2.2.2"), 1)).toBe("2.2.2.2");
    expect(clientIp(req("giả, 1.1.1.1, 2.2.2.2"), 2)).toBe("1.1.1.1");
    expect(clientIp(req("1.1.1.1"), 2)).toBe("1.1.1.1"); // chuỗi ngắn hơn số proxy → phần tử đầu
    expect(clientIp(req(undefined), 1)).toBe("10.9.9.9"); // không qua proxy → địa chỉ socket
    expect(clientIp(req("1.1.1.1"), 0)).toBe("10.9.9.9"); // 0 = không tin header
  });

  it("TRUST_PROXY_HOPS: mặc định 1; sai / âm → 1; 0 được phép", () => {
    expect(proxyHops({})).toBe(1);
    expect(proxyHops({ TRUST_PROXY_HOPS: "" })).toBe(1);
    expect(proxyHops({ TRUST_PROXY_HOPS: "2" })).toBe(2);
    expect(proxyHops({ TRUST_PROXY_HOPS: "0" })).toBe(0);
    expect(proxyHops({ TRUST_PROXY_HOPS: "-1" })).toBe(1);
    expect(proxyHops({ TRUST_PROXY_HOPS: "abc" })).toBe(1);
  });
});
