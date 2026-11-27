import { BOUNDS, boundsForRows, type Bounds } from "../shared/config.ts";
import type { Auth } from "./auth.ts";

/** Sạp đã có người bán: ô (để tính ghế) và user id của người bán. Chỉ ở server, không gửi ra ngoài. */
export interface StallOwner { slot: number; userId: string }

/**
 * Trạng thái thế giới dùng chung cho mọi room; bounds cập nhật khi catalog đổi số hàng.
 * auth/allowGuests do server/index.ts đặt lúc khởi động (room kiểm tra đăng nhập khi vào).
 */
export const world: { bounds: Bounds; auth: Auth | null; allowGuests: boolean } = {
  bounds: { ...BOUNDS }, auth: null, allowGuests: false,
};

export function setRows(rows: number) {
  Object.assign(world.bounds, boundsForRows(rows));
}

const catalogListeners = new Set<() => void>();

/** Room đăng ký để được báo khi catalog (sạp) đổi. Trả về hàm hủy đăng ký. */
export function onCatalogChanged(fn: () => void): () => void {
  catalogListeners.add(fn);
  return () => { catalogListeners.delete(fn); };
}

export function catalogChanged() {
  for (const fn of catalogListeners) fn();
}
