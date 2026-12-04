import { describe, expect, it } from "vitest";
import { skippedMessage, takeFiles } from "./imageSlots.ts";

describe("takeFiles", () => {
  it("đủ chỗ → lấy hết, không bỏ", () => {
    expect(takeFiles(["a", "b"], 5)).toEqual({ take: ["a", "b"], skipped: 0 });
    expect(takeFiles([], 3)).toEqual({ take: [], skipped: 0 });
  });

  it("thiếu chỗ → lấy đúng số chỗ theo thứ tự đã chọn, đếm số bị bỏ", () => {
    expect(takeFiles(["a", "b", "c", "d"], 2)).toEqual({ take: ["a", "b"], skipped: 2 });
  });

  it("hết chỗ hoặc số chỗ âm (đang chờ upload nhiều hơn) → bỏ hết", () => {
    expect(takeFiles(["a", "b"], 0)).toEqual({ take: [], skipped: 2 });
    expect(takeFiles(["a"], -3)).toEqual({ take: [], skipped: 1 });
  });
});

describe("skippedMessage", () => {
  it("không bỏ ảnh nào → null", () => {
    expect(skippedMessage(3, 0, 5)).toBeNull();
  });

  it("bỏ một phần / bỏ hết", () => {
    expect(skippedMessage(2, 3, 5)).toBe("Chỉ thêm được 2 ảnh (tối đa 5), đã bỏ 3 ảnh");
    expect(skippedMessage(0, 2, 5)).toBe("Đã đủ 5 ảnh, đã bỏ 2 ảnh vừa chọn");
  });
});
