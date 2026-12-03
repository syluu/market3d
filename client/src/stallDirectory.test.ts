import { expect, it } from "vitest";
import type { CatalogStall } from "../../shared/catalog.ts";
import { filterStalls, fold, stallByCode, stallEntries } from "./stallDirectory.ts";

const stall = (id: number, slot: number, name: string, seller: string | null): CatalogStall =>
  ({ id, slot, name, seller: seller ? { name: seller, look: null } : null } as CatalogStall);

const list = stallEntries([
  stall(1, 2, "Bánh Mì Đức", "Nguyễn Văn Đức"),
  stall(2, 1, "Trà sữa Mây", "Lê Thị Mây"),
  stall(3, 0, "Đồ len handmade", null),
  stall(4, 20, "Cà phê muối", "Trần An"),
]);

it("stallEntries: mã sạp theo ô, xếp theo mã (A01, A02, A11, B01)", () => {
  expect(list.map((e) => e.code)).toEqual(["A01", "A02", "A11", "B01"]);
  expect(list[0]).toEqual({ id: 3, code: "A01", name: "Đồ len handmade", seller: "" });
});

it("fold bỏ dấu và đ", () => {
  expect(fold("Bánh Mì Đức")).toBe("banh mi duc");
});

it("filterStalls: không dấu, nhiều từ, theo mã / tên / người bán", () => {
  expect(filterStalls(list, "")).toHaveLength(4);
  expect(filterStalls(list, "banh mi").map((e) => e.id)).toEqual([1]);
  expect(filterStalls(list, "duc").map((e) => e.id)).toEqual([1]);
  expect(filterStalls(list, "b01").map((e) => e.id)).toEqual([2]);
  expect(filterStalls(list, "may le").map((e) => e.id)).toEqual([2]);
  expect(filterStalls(list, "cà phê").map((e) => e.id)).toEqual([4]);
  expect(filterStalls(list, "pizza")).toEqual([]);
});

it("stallByCode: không phân biệt hoa thường", () => {
  expect(stallByCode(list, "a02")?.id).toBe(1);
  expect(stallByCode(list, " B01 ")?.id).toBe(2);
  expect(stallByCode(list, "Z99")).toBeNull();
});
