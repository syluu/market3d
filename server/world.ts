import { BOUNDS, boundsForRows, type Bounds } from "../shared/config.ts";

/** Trạng thái thế giới dùng chung cho mọi room; cập nhật khi catalog đổi số hàng. */
export const world: { bounds: Bounds } = { bounds: { ...BOUNDS } };

export function setRows(rows: number) {
  Object.assign(world.bounds, boundsForRows(rows));
}
