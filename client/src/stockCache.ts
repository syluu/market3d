import { stallStock } from "./orders/api.ts";

// Cache tồn kho 10 giây mỗi sạp: lật qua lại các sản phẩm không gọi API liên tục.
const cache = new Map<number, { at: number; stock: Promise<Record<number, number>> }>();
export function stockOf(stallId: number) {
  const c = cache.get(stallId);
  if (c && Date.now() - c.at < 10_000) return c.stock;
  const stock = stallStock(stallId).catch(() => {
    if (cache.get(stallId)?.stock === stock) cache.delete(stallId); // lỗi thì không giữ trong cache
    return {} as Record<number, number>;
  });
  cache.set(stallId, { at: Date.now(), stock });
  return stock;
}

/** Bỏ cache tồn kho của sạp (sau khi đặt hàng, tồn kho đã đổi). */
export function invalidateStock(stallId: number) {
  cache.delete(stallId);
}
