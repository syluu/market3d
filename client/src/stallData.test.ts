import { describe, expect, it, vi } from "vitest";
import type { CatalogStall, CategoryId, ProductView, StallDetail } from "../../shared/catalog.ts";
import { StallDetailCache, browseOrder, groupProducts, productThumb, stepProduct } from "./stallData.ts";

const P = (id: number, category: CategoryId, images: string[] = []): ProductView =>
  ({ id, name: `SP${id}`, price: id * 1000, description: "", category, images });
const detail = (id: number, version: number) => ({ id, version, menu: [], products: [] }) as unknown as StallDetail;
const stall = (id: number, version: number) => ({ id, version }) as CatalogStall;

describe("groupProducts / browseOrder", () => {
  const list = [P(1, "drink"), P(2, "food"), P(3, "drink"), P(4, "other")];

  it("nhóm theo loại, nhóm xếp theo món đầu tiên của nhóm, trong nhóm giữ thứ tự người bán", () => {
    expect(groupProducts(list).map((g) => [g.category, g.label, g.products.map((p) => p.id)])).toEqual([
      ["drink", "Đồ uống", [1, 3]],
      ["food", "Đồ ăn", [2]],
      ["other", "Khác", [4]],
    ]);
    expect(groupProducts([])).toEqual([]);
  });
  it("‹ › đi theo thứ tự trong menu", () => {
    expect(browseOrder(list).map((p) => p.id)).toEqual([1, 3, 2, 4]);
  });
});

describe("stepProduct", () => {
  const order = [P(1, "drink"), P(3, "drink"), P(2, "food")];
  it("tiến/lùi và quay vòng", () => {
    expect(stepProduct(order, 1, 1)?.id).toBe(3);
    expect(stepProduct(order, 2, 1)?.id).toBe(1);
    expect(stepProduct(order, 1, -1)?.id).toBe(2);
  });
  it("chỉ một món hoặc không tìm thấy → null", () => {
    expect(stepProduct([P(1, "food")], 1, 1)).toBeNull();
    expect(stepProduct(order, 99, 1)).toBeNull();
  });
});

describe("productThumb", () => {
  it("ảnh đầu tiên, bản _s; không có ảnh → null", () => {
    expect(productThumb(P(1, "food", ["https://x/p/a.webp", "https://x/p/b.webp"]))).toBe("https://x/p/a_s.webp");
    expect(productThumb(P(1, "food"))).toBeNull();
    expect(productThumb(P(1, "food", ["data:image/svg+xml,abc"]))).toBe("data:image/svg+xml,abc");
  });
});

describe("StallDetailCache", () => {
  it("cùng version → chỉ tải một lần, kể cả khi đang tải dở", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    const [a, b] = await Promise.all([c.get(5, 1), c.get(5, 1)]);
    await c.get(5, 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });
  it("version đổi → tải lại", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    await c.get(5, 1);
    await c.get(5, 2);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("lỗi thì không giữ lại: lần sau tải lại", async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error("mạng"))
      .mockResolvedValueOnce(detail(5, 1));
    const c = new StallDetailCache(fetcher);
    await expect(c.get(5, 1)).rejects.toThrow("mạng");
    await expect(c.get(5, 1)).resolves.toMatchObject({ id: 5 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("prune: bỏ sạp đổi version hoặc đã bị gỡ, giữ sạp không đổi", async () => {
    const fetcher = vi.fn(async (id: number) => detail(id, 1));
    const c = new StallDetailCache(fetcher);
    await Promise.all([c.get(1, 1), c.get(2, 1), c.get(3, 1)]);
    c.prune([stall(1, 1), stall(2, 2)]); // 2 đổi version, 3 bị gỡ
    expect(c.size).toBe(1);
    await c.get(1, 1);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
