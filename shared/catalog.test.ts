import { describe, expect, it } from "vitest";
import { CATEGORIES, isCategory, MIN_ROWS, rowsFor, rowsForStalls, slotPosition } from "./catalog.ts";
import {
  boundsForRows, GATE_Z, marketEndZ, STAGE_ZONE_DEPTH, stageZone, STALL_OFFSET_X, STALL_SPACING, streetLength,
} from "./config.ts";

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
  it("mặc định 5 hàng (10 ô), kể cả khi chưa có sạp", () => {
    expect(MIN_ROWS).toBe(5);
    expect(rowsFor(-1)).toBe(5);
    expect(rowsFor(0)).toBe(5);
    expect(rowsFor(9)).toBe(5); // B05: ô thứ 10
  });
  it("sạp thứ 11 trở đi: dãy dài thêm cả hàng (2 ô)", () => {
    expect(rowsFor(10)).toBe(6); // A06
    expect(rowsFor(11)).toBe(6); // B06: vẫn 6 hàng
    expect(rowsFor(12)).toBe(7);
    expect(rowsFor(26)).toBe(14);
  });
  it("rowsForStalls: theo ô xa nhất; N sạp ở các ô nhỏ nhất → max(5, ceil(N/2)) hàng", () => {
    const fill = (n: number) => Array.from({ length: n }, (_, slot) => ({ slot }));
    expect(rowsForStalls([])).toBe(5);
    expect(rowsForStalls(fill(10))).toBe(5);
    expect(rowsForStalls(fill(11))).toBe(6);
    expect(rowsForStalls(fill(12))).toBe(6);
    expect(rowsForStalls(fill(13))).toBe(7);
    expect(rowsForStalls([{ slot: 1 }, { slot: 31 }])).toBe(16); // admin chọn ô xa: các ô ở giữa là "Cho thuê"
  });
});

describe("cuối chợ / sân khấu", () => {
  it("cuối chợ = mép vùng đi, đi theo số hàng; sân khấu nằm ngay sau, cổng ở lối vào (z âm)", () => {
    expect(streetLength(5)).toBeCloseTo(4 * STALL_SPACING);
    expect(marketEndZ(5)).toBe(boundsForRows(5).maxZ);
    expect(marketEndZ(6) - marketEndZ(5)).toBeCloseTo(STALL_SPACING);
    const st = stageZone(7);
    expect(st.minZ).toBe(marketEndZ(7));
    expect(st.maxZ - st.minZ).toBe(STAGE_ZONE_DEPTH);
    expect(GATE_Z).toBeLessThan(boundsForRows(5).minZ - 13.5); // camera lùi xa nhất 13.5 m không chạm cổng
  });
});

describe("boundsForRows", () => {
  it("maxZ theo số hàng", () => {
    expect(boundsForRows(12).maxZ).toBeCloseTo(11 * STALL_SPACING + 6);
    expect(boundsForRows(20).maxZ).toBeCloseTo(19 * STALL_SPACING + 6);
  });
});

describe("CATEGORIES", () => {
  it("có đủ 19 loại, id không trùng, nhãn không trùng, \"Khác\" ở cuối", () => {
    const ids = CATEGORIES.map((c) => c.id);
    expect(ids).toEqual([
      "phone", "laptop", "headphones", "accessory", "clothing", "shoes", "bag", "cosmetics", "book", "toy", "household",
      "food", "cake", "fruit", "drink", "flower", "service", "ticket", "other",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(CATEGORIES.map((c) => c.label)).size).toBe(ids.length);
    expect(isCategory("food")).toBe(true);
    expect(isCategory("weapon")).toBe(false);
    expect(isCategory(3)).toBe(false);
  });
});
