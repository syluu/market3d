import { expect, it } from "vitest";
import { SlowWatch, parseQuality } from "./quality.ts";

it("parseQuality: chỉ 'low' là Thấp, còn lại (chưa lưu, hỏng) là Cao", () => {
  expect(parseQuality("low")).toBe("low");
  expect(parseQuality("high")).toBe("high");
  expect(parseQuality(null)).toBe("high");
  expect(parseQuality("xyz")).toBe("high");
});

it("SlowWatch: báo một lần sau đủ số giây chậm liên tiếp; một giây mượt thì đếm lại", () => {
  const w = new SlowWatch(34, 3);
  expect(w.push(40)).toBe(false);
  expect(w.push(40)).toBe(false);
  expect(w.push(20)).toBe(false); // mượt lại → đếm lại
  expect(w.push(40)).toBe(false);
  expect(w.push(50)).toBe(false);
  expect(w.push(35)).toBe(true);
  expect(w.push(60)).toBe(false); // chỉ báo một lần
});

it("SlowWatch: đúng ngưỡng chưa tính là chậm", () => {
  const w = new SlowWatch(34, 1);
  expect(w.push(34)).toBe(false);
  expect(w.push(34.1)).toBe(true);
});
