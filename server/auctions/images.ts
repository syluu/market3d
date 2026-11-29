import { randomUUID } from "node:crypto";
import type { Sql } from "../db/index.ts";
import { IMAGE_MAX_BYTES, thumbPath, type UploadTicket } from "../../shared/seller.ts";
import { AUCTION_DIR, AUCTION_IMAGE_RE } from "../../shared/auction.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { ValidationError } from "../validate.ts";
import { withThumbs } from "../seller/paths.ts";

/**
 * Ảnh món đấu giá: `auction/{uuid}.webp` + `_s.webp` trong bucket public-images, cùng luồng với ảnh slide sân khấu
 * (vé upload → trình duyệt nén WebP rồi PUT thẳng lên Storage → xác nhận). Ảnh chỉ thành ảnh của món khi admin lưu món;
 * ảnh không còn món nào dùng bị job dọn ảnh mồ côi xóa sau 24 giờ.
 */
export const isAuctionPath = (p: unknown): p is string => typeof p === "string" && AUCTION_IMAGE_RE.test(p);

export async function createAuctionUpload(store: ImageStore): Promise<UploadTicket> {
  const path = `${AUCTION_DIR}${randomUUID()}.webp`;
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PUBLIC_BUCKET, path),
    store.createSignedUpload(PUBLIC_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/** Trình duyệt đã PUT xong hai file: kiểm tra đủ và ≤ 2 MB (quá thì xóa). */
export async function confirmAuctionUpload(store: ImageStore, body: unknown): Promise<{ path: string }> {
  const path = (body as { path?: unknown } | null)?.path;
  if (!isAuctionPath(path)) throw new ValidationError("Đường dẫn ảnh đấu giá không hợp lệ");
  const files = [path, thumbPath(path)];
  const sizes = await Promise.all(files.map((f) => store.size(PUBLIC_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Ảnh chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PUBLIC_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  return { path };
}

/** Ảnh đang dùng bởi món đấu giá (mọi trạng thái, kèm bản _s). */
export async function referencedAuctionImages(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`select unnest(images) as path from auction_lots`;
  return new Set(withThumbs(rows.map((r) => r.path).filter(isAuctionPath)));
}
