import { BOUNDS, boundsForRows, type Bounds } from "../shared/config.ts";

/** Trạng thái thế giới dùng chung cho mọi room; cập nhật khi catalog đổi số hàng. */
export const world: { bounds: Bounds } = { bounds: { ...BOUNDS } };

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
