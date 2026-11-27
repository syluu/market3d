import { describe, expect, it } from "vitest";
import { CATEGORIES, isCategory, rowsFor, slotPosition } from "./catalog.ts";
import { boundsForRows, STALL_OFFSET_X, STALL_SPACING } from "./config.ts";

describe("slotPosition", () => {
  it("ô chẵn bên trái (A), ô lẻ bên phải (B), cùng hàng", () => {
    expect(slotPosition(0)).toEqual({ slot: 0, side: -1, row: 0, x: -STALL_OFFSET_X, z: 0, code: "A01" });
    expect(slotPosition(1)).toEqual({ slot: 1, side: 1, row: 0, x: STALL_OFFSET_X, z: 0, code: "B01" });
    expect(slotPosition(2)).toMatchObject({ side: -1, row: 1, z: STALL_SPACING, code: "A02" });
    expect(slotPosition(23)).toMatchObject({ side: 1, row: 11, code: "B12" });
  });
  it("mã ô có 3 chữ số khi vượt 99 hàng", () => {
    expect(slotPosition(200).code).toBe("A101");
  });
  it("từ chối ô âm hoặc không nguyên", () => {
    expect(() => slotPosition(-1)).toThrow();
    expect(() => slotPosition(1.5)).toThrow();
  });
});

describe("rowsFor", () => {
  it("tối thiểu 12 hàng", () => {
    expect(rowsFor(-1)).toBe(12);
    expect(rowsFor(23)).toBe(12);
  });
  it("dãy dài ra khi có ô vượt 12 hàng", () => {
    expect(rowsFor(24)).toBe(13);
    expect(rowsFor(25)).toBe(13);
    expect(rowsFor(26)).toBe(14);
  });
});

describe("boundsForRows", () => {
  it("maxZ theo số hàng", () => {
    expect(boundsForRows(12).maxZ).toBeCloseTo(11 * STALL_SPACING + 6);
    expect(boundsForRows(20).maxZ).toBeCloseTo(19 * STALL_SPACING + 6);
  });
});

describe("CATEGORIES", () => {
  it("có đủ 8 loại, id không trùng", () => {
    const ids = CATEGORIES.map((c) => c.id);
    expect(ids).toEqual(["phone", "headphones", "laptop", "food", "drink", "toy", "clothing", "other"]);
    expect(isCategory("food")).toBe(true);
    expect(isCategory("weapon")).toBe(false);
    expect(isCategory(3)).toBe(false);
  });
});
