import { describe, expect, it } from "vitest";
import { catalogChanged, onCatalogChanged, setRows, setStallOwners, world } from "./world.ts";

describe("world", () => {
  it("setRows cập nhật bounds tại chỗ", () => {
    const ref = world.bounds;
    setRows(16);
    expect(world.bounds).toBe(ref);
    expect(world.bounds.maxZ).toBeCloseTo(15 * 6.5 + 6);
    setRows(12);
  });
  it("onCatalogChanged nhận sự kiện, hủy đăng ký được", () => {
    let n = 0;
    const off = onCatalogChanged(() => n++);
    catalogChanged();
    off();
    catalogChanged();
    expect(n).toBe(1);
  });
  it("setStallOwners: báo có đổi hay không theo nội dung", () => {
    const a = new Map([[1, { slot: 0, userId: "u1" }]]);
    expect(setStallOwners(a)).toBe(true);
    expect(setStallOwners(new Map([[1, { slot: 0, userId: "u1" }]]))).toBe(false);
    expect(setStallOwners(new Map([[1, { slot: 0, userId: "u2" }]]))).toBe(true);
    expect(world.stallOwners.get(1)?.userId).toBe("u2");
    setStallOwners(new Map());
  });
});
