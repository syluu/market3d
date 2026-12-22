/**
 * Admin / cộng tác viên quản lý hộ sạp (/seller/?stall=<id>): mọi request /api/seller/* và /api/uploads/* gửi kèm
 * header X-Manage-Stall (server/seller/manage.ts). Trang khác không đặt → không có header.
 */
let stall: number | null = null;

export function setManagedStall(id: number | null): void { stall = id; }

export function managedStall(): number | null { return stall; }

/** Header cần thêm cho request tới `path`. */
export function manageHeaders(path: string): Record<string, string> {
  if (stall === null || !/^\/api\/(seller|uploads)(\/|\?|$)/.test(path)) return {};
  return { "X-Manage-Stall": String(stall) };
}

/** `?stall=12` → 12; thiếu / sai → null. */
export function parseManageParam(search: string): number | null {
  const v = new URLSearchParams(search).get("stall");
  return v && /^[1-9]\d{0,9}$/.test(v) ? Number(v) : null;
}
