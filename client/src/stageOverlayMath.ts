/**
 * Tính toán cho lớp phủ màn hình sân khấu (stageOverlay.ts): đặt một phần tử HTML (trình phát YouTube, ảnh GIF)
 * trùng đúng tứ giác của màn hình LED trên ảnh, bằng một phép biến đổi phối cảnh CSS `matrix3d`.
 */

export interface Pt { x: number; y: number }

/** Điều khoản YouTube: trình phát phải hiện ít nhất 200 × 200 px. Màn hình trên ảnh nhỏ hơn → không gắn lên màn hình. */
export const MIN_OVERLAY_PX = 200;

/**
 * matrix3d đưa phần tử w × h (gốc trên trái, transform-origin 0 0) vào tứ giác q = [trên trái, trên phải, dưới phải, dưới trái]
 * (px màn hình). Phép biến đổi xạ ảnh (homography) từ hình vuông đơn vị tới tứ giác (Heckbert 1989), chia theo w, h.
 * Trả về null nếu tứ giác suy biến.
 */
export function quadMatrix3d(w: number, h: number, q: readonly [Pt, Pt, Pt, Pt]): string | null {
  const [p0, p1, p2, p3] = q;
  // Diện tích (công thức dây giày) ≈ 0: các góc trùng nhau / thẳng hàng.
  const area = (p0.x * p1.y - p1.x * p0.y) + (p1.x * p2.y - p2.x * p1.y) + (p2.x * p3.y - p3.x * p2.y) + (p3.x * p0.y - p0.x * p3.y);
  if (Math.abs(area) < 1) return null;
  const sx =p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  let a: number, b: number, c: number, d: number, e: number, f: number, g: number, k: number;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    // Hình bình hành: biến đổi affine.
    a = p1.x - p0.x; b = p3.x - p0.x; c = p0.x;
    d = p1.y - p0.y; e = p3.y - p0.y; f = p0.y;
    g = 0; k = 0;
  } else {
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-9) return null;
    g = (sx * dy2 - dx2 * sy) / den;
    k = (dx1 * sy - sx * dy1) / den;
    a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + k * p3.x; c = p0.x;
    d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + k * p3.y; f = p0.y;
  }
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, c, f, 0, 1];
  if (!m.every(Number.isFinite)) return null;
  return `matrix3d(${m.map((v) => +v.toPrecision(10)).join(",")})`;
}

/** Áp matrix3d (dạng mảng cột) lên điểm (x, y) của phần tử — dùng cho test. */
export function applyMatrix3d(css: string, x: number, y: number): Pt {
  const m = css.slice(9, -1).split(",").map(Number);
  const X = m[0] * x + m[4] * y + m[12], Y = m[1] * x + m[5] * y + m[13], W = m[3] * x + m[7] * y + m[15];
  return { x: X / W, y: Y / W };
}

/**
 * Tứ giác có gắn lên được không: đủ 4 góc (không góc nào ở sau camera), có phần nằm trong khung nhìn
 * và hình bao ≥ MIN_OVERLAY_PX theo cả hai chiều.
 */
export function overlayFits(q: readonly (Pt | null)[], viewW: number, viewH: number, minPx = MIN_OVERLAY_PX): q is [Pt, Pt, Pt, Pt] {
  if (q.length !== 4 || q.some((p) => !p)) return false;
  const pts = q as Pt[];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 < 0 || y1 < 0 || x0 > viewW || y0 > viewH) return false;
  return x1 - x0 >= minPx && y1 - y0 >= minPx;
}

/** Link ảnh động GIF (đuôi .gif, bỏ qua ?query / #hash): slide này hiện bằng thẻ <img> trên màn hình thay vì texture tĩnh. */
export function isGifUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\.gif$/i.test(url.split(/[?#]/)[0]);
}
