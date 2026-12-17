import { describe, expect, it } from "vitest";
import { normEmail, parseId, parseShoutInput, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "./validate.ts";

describe("normEmail", () => {
  it("chuẩn hóa chữ thường, bỏ khoảng trắng", () => {
    expect(normEmail("  An@Gmail.COM ")).toBe("an@gmail.com");
  });
  it("từ chối email sai", () => {
    for (const v of ["", "abc", "a@b", 5, null]) expect(() => normEmail(v)).toThrow(ValidationError);
  });
});

describe("parseStallInput", () => {
  it("create: cần tên; gộp khoảng trắng", () => {
    expect(parseStallInput({ name: "  Sạp   Cô Ba " }, "create")).toEqual({ name: "Sạp Cô Ba" });
    expect(() => parseStallInput({}, "create")).toThrow(/Thiếu tên/);
  });
  it("đủ trường", () => {
    expect(parseStallInput({ slot: 5, name: "A", awningColor: 2, sellerEmail: "X@y.vn" }, "create"))
      .toEqual({ slot: 5, name: "A", awningColor: 2, sellerEmail: "x@y.vn" });
  });
  it("sellerEmail rỗng hoặc null → null (bỏ gán)", () => {
    expect(parseStallInput({ sellerEmail: "" }, "update")).toEqual({ sellerEmail: null });
    expect(parseStallInput({ sellerEmail: null }, "update")).toEqual({ sellerEmail: null });
  });
  it("từ chối ô, màu, tên sai", () => {
    expect(() => parseStallInput({ name: "A", slot: 128 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "A", slot: -1 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "A", awningColor: 6 }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "x".repeat(41) }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput({ name: "   " }, "create")).toThrow(ValidationError);
    expect(() => parseStallInput([], "create")).toThrow(ValidationError);
  });
  it("update rỗng → lỗi", () => {
    expect(() => parseStallInput({}, "update")).toThrow(/Không có gì/);
  });
});

describe("parseUserPatch", () => {
  it("role user/admin, disabled boolean", () => {
    expect(parseUserPatch({ role: "admin" })).toEqual({ role: "admin" });
    expect(parseUserPatch({ disabled: true })).toEqual({ disabled: true });
    expect(() => parseUserPatch({ role: "seller" })).toThrow(ValidationError);
    expect(() => parseUserPatch({ disabled: "yes" })).toThrow(ValidationError);
    expect(() => parseUserPatch({})).toThrow(ValidationError);
  });
});

describe("parseId / parseUuid", () => {
  it("id nguyên dương ≤ 9 chữ số", () => {
    expect(parseId("12")).toBe(12);
    for (const v of ["0", "-1", "1e0", "9999999999", "abc"]) expect(() => parseId(v)).toThrow(ValidationError);
  });
  it("uuid", () => {
    expect(parseUuid("00000000-0000-0000-0000-000000000001")).toBe("00000000-0000-0000-0000-000000000001");
    expect(() => parseUuid("abc")).toThrow(ValidationError);
  });
});

describe("parseShoutInput", () => {
  it("cắt khoảng trắng; body/url thiếu = rỗng", () => {
    expect(parseShoutInput({ title: "  Đấu giá bắt đầu ", body: "", url: "" })).toEqual({ title: "Đấu giá bắt đầu", body: "", url: "" });
    expect(parseShoutInput({ title: "A", url: " /x " })).toEqual({ title: "A", body: "", url: "/x" });
    expect(parseShoutInput({ title: "A", url: "https://a.vn/x" })).toEqual({ title: "A", body: "", url: "https://a.vn/x" });
    expect(parseShoutInput({ title: "A" })).toEqual({ title: "A", body: "", url: "" });
  });
  it("từ chối dữ liệu sai", () => {
    for (const bad of [null, [], {}, { title: "   " }, { title: "x".repeat(61) }, { title: "A", body: "x".repeat(201) },
      { title: "A", url: "javascript:x" }, { title: 5 }, { title: "A\u0000" }, { title: "A", extra: 1 }]) {
      expect(() => parseShoutInput(bad)).toThrow(ValidationError);
    }
  });
});
