import { CATEGORIES, type CatalogStall, type CategoryId, type ProductView, type StallDetail } from "../../shared/catalog.ts";
import { thumbPath } from "../../shared/seller.ts";

export interface ProductGroup { category: CategoryId; label: string; products: ProductView[] }

const LABELS = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));

/**
 * Nhóm sản phẩm theo loại cho popup menu. Các nhóm xếp theo món đầu tiên của mỗi nhóm
 * trong thứ tự người bán đặt (sort_order); trong mỗi nhóm giữ nguyên thứ tự đó.
 */
export function groupProducts(products: readonly ProductView[]): ProductGroup[] {
  const groups = new Map<CategoryId, ProductGroup>();
  for (const p of products) {
    let g = groups.get(p.category);
    if (!g) groups.set(p.category, (g = { category: p.category, label: LABELS.get(p.category) ?? p.category, products: [] }));
    g.products.push(p);
  }
  return [...groups.values()];
}

/** Thứ tự nút ‹ › trong popup sản phẩm: giống thứ tự trong menu. */
export const browseOrder = (products: readonly ProductView[]): ProductView[] =>
  groupProducts(products).flatMap((g) => g.products);

/** Sản phẩm trước hoặc sau (quay vòng). null nếu chỉ có một món hoặc không tìm thấy món đang xem. */
export function stepProduct(order: readonly ProductView[], currentId: number, dir: 1 | -1): ProductView | null {
  const i = order.findIndex((p) => p.id === currentId);
  if (i < 0 || order.length < 2) return null;
  return order[(i + dir + order.length) % order.length];
}

/** Ảnh nhỏ (400 px) của ảnh chính, null nếu chưa có ảnh. */
export const productThumb = (p: ProductView): string | null => (p.images.length ? thumbPath(p.images[0]) : null);

/**
 * Chi tiết sạp (GET /api/stalls/:id): chỉ tải khi bấm lần đầu, giữ lại theo version của sạp trong catalog.
 * Version khác thì tải lại. Tải lỗi thì không giữ, nên lần bấm sau thử lại.
 */
export class StallDetailCache {
  private entries = new Map<number, { version: number; detail: Promise<StallDetail> }>();

  constructor(private fetcher: (stallId: number) => Promise<StallDetail>) {}

  get(stallId: number, version: number): Promise<StallDetail> {
    const hit = this.entries.get(stallId);
    if (hit && hit.version === version) return hit.detail;
    const entry = { version, detail: this.fetcher(stallId) };
    this.entries.set(stallId, entry);
    entry.detail.catch(() => { if (this.entries.get(stallId) === entry) this.entries.delete(stallId); });
    return entry.detail;
  }

  /** Có catalog mới: bỏ các sạp đã đổi version hoặc đã bị gỡ. */
  prune(stalls: readonly CatalogStall[]): void {
    const versions = new Map(stalls.map((s) => [s.id, s.version]));
    for (const [id, e] of this.entries) if (versions.get(id) !== e.version) this.entries.delete(id);
  }

  get size(): number { return this.entries.size; }
}
