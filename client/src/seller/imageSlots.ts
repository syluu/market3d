/**
 * Chọn nhiều ảnh hơn số chỗ còn trống: lấy `free` file đầu (theo thứ tự đã chọn), phần còn lại bị bỏ
 * và người bán được báo rõ (không bỏ lặng lẽ).
 */
export function takeFiles<T>(files: readonly T[], free: number): { take: T[]; skipped: number } {
  const n = Math.max(0, Math.min(files.length, Math.floor(free)));
  return { take: files.slice(0, n), skipped: files.length - n };
}

/** Lời báo khi có ảnh bị bỏ vì hết chỗ; không bỏ ảnh nào → null. */
export function skippedMessage(taken: number, skipped: number, max: number): string | null {
  if (skipped <= 0) return null;
  if (taken <= 0) return `Đã đủ ${max} ảnh, đã bỏ ${skipped} ảnh vừa chọn`;
  return `Chỉ thêm được ${taken} ảnh (tối đa ${max}), đã bỏ ${skipped} ảnh`;
}
