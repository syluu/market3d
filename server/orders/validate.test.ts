import { describe, expect, it } from "vitest";
import {
  normAccountName, parseListQuery, parseOrderInput, parsePaymentInput, parseRange, parseReason, parseStock,
} from "./validate.ts";

describe("parseOrderInput", () => {
  it("hợp lệ, ghi chú gọn khoảng trắng", () => {
    expect(parseOrderInput({ stallId: 3, items: [{ productId: 7, qty: 2 }], note: "  ít   đá " }))
      .toEqual({ stallId: 3, items: [{ productId: 7, qty: 2 }], note: "ít đá" });
    expect(parseOrderInput({ stallId: 3, items: [{ productId: 7, qty: 1 }] }).note).toBe("");
  });
  it("từ chối món trùng, số lượng sai, đơn rỗng, quá 20 món", () => {
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 1 }, { productId: 1, qty: 2 }] })).toThrow(/trùng/);
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 0 }] })).toThrow(/Số lượng/);
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 100 }] })).toThrow(/Số lượng/);
    expect(() => parseOrderInput({ stallId: 1, items: [] })).toThrow(/1–20/);
    const many = Array.from({ length: 21 }, (_, i) => ({ productId: i + 1, qty: 1 }));
    expect(() => parseOrderInput({ stallId: 1, items: many })).toThrow(/1–20/);
    expect(() => parseOrderInput({ stallId: "1", items: [{ productId: 1, qty: 1 }] })).toThrow(/stallId/);
  });
});

describe("thanh toán", () => {
  it("normAccountName: bỏ dấu, IN HOA, gọn khoảng trắng", () => {
    expect(normAccountName("  Nguyễn Văn  Đức ")).toBe("NGUYEN VAN DUC");
  });
  it("parsePaymentInput", () => {
    expect(parsePaymentInput({ bank: "970436", account: " 0011001234567 ", name: "trần thị hai" }))
      .toEqual({ bank: "970436", account: "0011001234567", name: "TRAN THI HAI" });
    expect(parsePaymentInput({ bank: null })).toBeNull();
    expect(() => parsePaymentInput({ bank: "999999", account: "123456", name: "AB" })).toThrow(/Ngân hàng/);
    expect(() => parsePaymentInput({ bank: "970436", account: "12ab56", name: "AB" })).toThrow(/Số tài khoản/);
    expect(parsePaymentInput({ bank: "970436", account: "38", name: "AB" })?.account).toBe("38"); // từ 2 chữ số
    expect(() => parsePaymentInput({ bank: "970436", account: "3", name: "AB" })).toThrow(/Số tài khoản/);
    expect(() => parsePaymentInput({ bank: "970436", account: "123456", name: "A1" })).toThrow(/Tên chủ tài khoản/);
  });
});

describe("kho, lý do", () => {
  it("parseStock", () => {
    expect(parseStock({ stock: 0 })).toBe(0);
    expect(() => parseStock({ stock: -1 })).toThrow(/Tồn kho/);
    expect(() => parseStock({ stock: 1.5 })).toThrow(/Tồn kho/);
    expect(() => parseStock({ stock: 10000 })).toThrow(/Tồn kho/);
  });
  it("parseReason bắt buộc", () => {
    expect(parseReason({ reason: " Không thấy tiền " })).toBe("Không thấy tiền");
    expect(() => parseReason({})).toThrow(/lý do/);
  });
});

describe("parseRange", () => {
  const now = new Date("2026-11-27T20:00:00Z"); // 28/11 giờ VN
  it("mặc định 30 ngày đến hôm nay (giờ VN)", () => {
    expect(parseRange({}, now)).toEqual({ from: "2026-10-30", to: "2026-11-28" });
  });
  it("từ chối ngày sai, from > to, quá 366 ngày", () => {
    expect(() => parseRange({ from: "2026-02-30", to: "2026-03-01" }, now)).toThrow(/không hợp lệ/);
    expect(() => parseRange({ from: "2026-11-10", to: "2026-11-01" }, now)).toThrow(/trước/);
    expect(() => parseRange({ from: "2025-01-01", to: "2026-11-01" }, now)).toThrow(/366/);
    expect(parseRange({ from: "2025-11-28", to: "2026-11-28" }, now)).toEqual({ from: "2025-11-28", to: "2026-11-28" });
  });
});

describe("ký tự NUL", () => {
  it("ghi chú/lý do chứa NUL → ValidationError", () => {
    expect(() => parseReason({ reason: "a\u0000b" })).toThrow(/Lý do không hợp lệ/);
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 1 }], note: "x\u0000" })).toThrow(/Ghi chú không hợp lệ/);
  });
  it("q chứa NUL → ValidationError", () => {
    expect(() => parseListQuery({ q: "a\u0000" }, true)).toThrow(/Từ khóa không hợp lệ/);
  });
});

describe("parseListQuery", () => {
  it("mặc định đơn đang mở; stallId chỉ khi được phép", () => {
    expect(parseListQuery({}, true)).toEqual({ statuses: ["pending", "claimed"] });
    expect(parseListQuery({ status: "all", stallId: "4", q: "  m3d " }, true)).toEqual({ statuses: null, stallId: 4, q: "m3d" });
    expect(parseListQuery({ stallId: "4" }, false)).toEqual({ statuses: ["pending", "claimed"], currentSeller: true });
    expect(parseListQuery({ status: "paid", from: "2026-11-01", to: "2026-11-02" }, false))
      .toEqual({ statuses: ["paid"], range: { from: "2026-11-01", to: "2026-11-02" }, currentSeller: true });
  });
  it("status lạ → lỗi (kể cả thuộc tính của Object.prototype)", () => {
    expect(() => parseListQuery({ status: "toString" }, true)).toThrow(/status/);
  });
});
