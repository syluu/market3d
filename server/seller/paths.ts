import { randomUUID } from "node:crypto";
import { thumbPath, type UploadTarget } from "../../shared/seller.ts";

/** Thư mục ảnh, ví dụ `stalls/3/products/12` hoặc `stalls/3/menu`. */
export function imageDir(stallId: number, t: UploadTarget): string {
  return t.kind === "product" ? `stalls/${stallId}/products/${t.productId}` : `stalls/${stallId}/menu`;
}

export function newImagePath(stallId: number, t: UploadTarget): string {
  return `${imageDir(stallId, t)}/${randomUUID()}.webp`;
}

const FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** Đường dẫn client gửi lên có đúng thư mục của sạp + sản phẩm/menu này không (chống ghi ảnh sang sạp khác). */
export function isOwnImagePath(path: string, stallId: number, t: UploadTarget): boolean {
  const dir = imageDir(stallId, t) + "/";
  return path.startsWith(dir) && FILE_RE.test(path.slice(dir.length));
}

/** Mỗi ảnh là hai file trong Storage. */
export const withThumbs = (paths: string[]) => paths.flatMap((p) => [p, thumbPath(p)]);

/** Banner: `stalls/{id}/banner/{uuid}.webp` (+ `_s`), cùng đường dẫn ở bucket pending (chờ duyệt) và public-images (đã duyệt). */
export const bannerDir = (stallId: number) => `stalls/${stallId}/banner`;

export const newBannerPath = (stallId: number) => `${bannerDir(stallId)}/${randomUUID()}.webp`;

export function isOwnBannerPath(path: string, stallId: number): boolean {
  const dir = bannerDir(stallId) + "/";
  return path.startsWith(dir) && FILE_RE.test(path.slice(dir.length));
}
