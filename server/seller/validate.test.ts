import { describe, expect, it } from "vitest";
import {
  parseBannerPath, parseBannerReject, parseIdList, parseMenuEdit, parseProductInput, parseUploadConfirm,
  parseUploadConfirmRequest, parseUploadRequest, parseUploadTarget,
} from "./validate.ts";
import { BANNER_REASON_MAX } from "../../shared/seller.ts";
import { ValidationError } from "../validate.ts";

describe("parseProductInput", () => {
  it("create: đủ trường, gom khoảng trắng trong tên", () => {
    expect(parseProductInput({ name: "  Trà   sữa ", price: 25000, category: "drink" }, "create"))
      .toEqual({ name: "Trà sữa", price: 25000, category: "drink" });
  });

  it("create: thiếu tên, giá hoặc loại → lỗi", () => {
    expect(() => parseProductInput({ price: 1, category: "food" }, "create")).toThrow(/Thiếu tên/);
    expect(() => parseProductInput({ name: "A", category: "food" }, "create")).toThrow(/Thiếu giá/);
    expect(() => parseProductInput({ name: "A", price: 1 }, "create")).toThrow(/Thiếu loại/);
  });

  it("giới hạn: tên 80, mô tả 2000, giá nguyên 0–1e9, loại trong CATEGORIES", () => {
    const ok = { name: "A", price: 0, category: "other" };
    const max = { ...ok, name: "x".repeat(80), price: 1_000_000_000, description: "d".repeat(2000) };
    expect(parseProductInput(max, "create").price).toBe(1_000_000_000);
    for (const bad of [
      { name: "x".repeat(81) }, { name: "   " }, { name: 5 },
      { price: -1 }, { price: 1_000_000_001 }, { price: 1.5 }, { price: "100" },
      { description: "d".repeat(2001) }, { category: "car" }, { onCounter: "yes" },
    ]) {
      expect(() => parseProductInput({ ...ok, ...bad }, "create")).toThrow(ValidationError);
    }
  });

  it("mô tả: đổi \\r\\n thành \\n, cắt khoảng trắng hai đầu", () => {
    expect(parseProductInput({ description: " a\r\nb " }, "update")).toEqual({ description: "a\nb" });
  });

  it("removeImagePaths: chỉ khi sửa, không trùng", () => {
    expect(parseProductInput({ removeImagePaths: ["a.webp"] }, "update")).toEqual({ removeImagePaths: ["a.webp"] });
    expect(() => parseProductInput({ removeImagePaths: ["a", "a"] }, "update")).toThrow(/trùng/);
    expect(() => parseProductInput({ name: "A", price: 1, category: "food", removeImagePaths: ["a"] }, "create"))
      .toThrow(ValidationError);
  });

  it("imagePaths: chỉ khi sửa, tối đa 10, không trùng; sửa rỗng → lỗi", () => {
    expect(parseProductInput({ imagePaths: ["a.webp", "b.webp"] }, "update")).toEqual({ imagePaths: ["a.webp", "b.webp"] });
    expect(() => parseProductInput({ imagePaths: ["a", "a"] }, "update")).toThrow(/trùng/);
    expect(() => parseProductInput({ imagePaths: Array.from({ length: 11 }, (_, i) => `${i}`) }, "update"))
      .toThrow(ValidationError);
    expect(() => parseProductInput({ name: "A", price: 1, category: "food", imagePaths: [] }, "create"))
      .toThrow(ValidationError);
    expect(() => parseProductInput({}, "update")).toThrow(/Không có gì/);
  });
});

describe("danh sách và upload", () => {
  it("parseIdList: id nguyên dương, không trùng", () => {
    expect(parseIdList({ ids: [3, 1, 2] })).toEqual([3, 1, 2]);
    for (const b of [{ ids: [1, 1] }, { ids: [0] }, { ids: "1,2" }, {}]) {
      expect(() => parseIdList(b)).toThrow(ValidationError);
    }
  });

  it("parseMenuEdit: đúng một trong paths / remove, tối đa 5 ảnh", () => {
    expect(parseMenuEdit({ paths: [] })).toEqual({ paths: [] });
    expect(parseMenuEdit({ remove: ["a"] })).toEqual({ remove: ["a"] });
    expect(() => parseMenuEdit({ paths: ["1", "2", "3", "4", "5", "6"] })).toThrow(ValidationError);
    expect(() => parseMenuEdit({})).toThrow(ValidationError);
    expect(() => parseMenuEdit({ paths: [], remove: [] })).toThrow(ValidationError);
    expect(() => parseMenuEdit({ remove: ["a", "a"] })).toThrow(ValidationError);
  });

  it("parseUploadTarget / parseUploadConfirm", () => {
    expect(parseUploadTarget({ kind: "product", productId: 7 })).toEqual({ kind: "product", productId: 7 });
    expect(parseUploadTarget({ kind: "menu", productId: 7 })).toEqual({ kind: "menu" });
    expect(() => parseUploadTarget({ kind: "banner" })).toThrow(ValidationError);
    expect(() => parseUploadTarget({ kind: "product" })).toThrow(ValidationError);
    expect(parseUploadConfirm({ kind: "menu", path: "stalls/1/menu/x.webp" }))
      .toEqual({ kind: "menu", path: "stalls/1/menu/x.webp" });
    expect(() => parseUploadConfirm({ kind: "menu" })).toThrow(ValidationError);
  });
});

describe("banner", () => {
  it("parseUploadRequest / parseUploadConfirmRequest nhận thêm kind banner", () => {
    expect(parseUploadRequest({ kind: "banner" })).toEqual({ kind: "banner" });
    expect(parseUploadRequest({ kind: "menu" })).toEqual({ kind: "menu" });
    expect(parseUploadRequest({ kind: "product", productId: 3 })).toEqual({ kind: "product", productId: 3 });
    expect(() => parseUploadRequest({ kind: "poster" })).toThrow(ValidationError);
    expect(parseUploadConfirmRequest({ kind: "banner", path: "stalls/1/banner/a.webp" }))
      .toEqual({ kind: "banner", path: "stalls/1/banner/a.webp" });
    expect(() => parseUploadConfirmRequest({ kind: "banner" })).toThrow(ValidationError);
  });

  it("parseBannerPath / parseBannerReject: lý do gom khoảng trắng, 1–200 ký tự", () => {
    expect(parseBannerPath({ path: "x.webp" })).toBe("x.webp");
    expect(() => parseBannerPath({})).toThrow(ValidationError);
    expect(parseBannerReject({ path: "x.webp", reason: "  Ảnh   mờ \n quá " })).toEqual({ path: "x.webp", reason: "Ảnh mờ quá" });
    expect(() => parseBannerReject({ path: "x.webp" })).toThrow(ValidationError);
    expect(() => parseBannerReject({ path: "x.webp", reason: "   " })).toThrow(ValidationError);
    expect(() => parseBannerReject({ path: "x.webp", reason: "a".repeat(BANNER_REASON_MAX + 1) })).toThrow(ValidationError);
    expect(parseBannerReject({ path: "x.webp", reason: "a".repeat(BANNER_REASON_MAX) }).reason).toHaveLength(BANNER_REASON_MAX);
    expect(() => parseBannerReject({ reason: "Mờ" })).toThrow(ValidationError);
  });
});
