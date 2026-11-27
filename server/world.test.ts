import { describe, expect, it } from "vitest";
import { catalogChanged, onCatalogChanged, setRows, world } from "./world.ts";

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
});
