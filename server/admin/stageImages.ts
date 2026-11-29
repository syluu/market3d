import { randomUUID } from "node:crypto";
import type { Sql } from "../db/index.ts";
import { IMAGE_MAX_BYTES, thumbPath, type UploadTicket } from "../../shared/seller.ts";
import { STAGE_IMAGE_RE, type StageSlide } from "../../shared/settings.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { ValidationError } from "../validate.ts";
import { withThumbs } from "../seller/paths.ts";

/**
 * Ảnh slide của màn hình sân khấu (admin upload): `stage/{uuid}.webp` + bản nhỏ `_s.webp` trong bucket public-images,
 * cùng luồng với ảnh sản phẩm (signed upload URL, trình duyệt nén WebP rồi PUT thẳng lên Storage).
 * Upload xong chưa gắn vào slide nào: chỉ là file trong Storage, admin bấm Lưu thì đường dẫn mới vào `stage_slides`.
 * File không còn slide nào dùng (xóa slide, upload rồi bỏ) bị job dọn ảnh mồ côi xóa sau 24 giờ (cleanup.ts).
 */
export const STAGE_DIR = "stage/";

export const newStagePath = () => `${STAGE_DIR}${randomUUID()}.webp`;
export const isStagePath = (p: unknown): p is string => typeof p === "string" && STAGE_IMAGE_RE.test(p);

export async function createStageUpload(store: ImageStore): Promise<UploadTicket> {
  const path = newStagePath();
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PUBLIC_BUCKET, path),
    store.createSignedUpload(PUBLIC_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/** Trình duyệt đã PUT xong hai file: kiểm tra có đủ và ≤ 2 MB (quá thì xóa luôn). */
export async function confirmStageUpload(store: ImageStore, body: unknown): Promise<{ path: string }> {
  const path = (body as { path?: unknown } | null)?.path;
  if (!isStagePath(path)) throw new ValidationError("Đường dẫn ảnh sân khấu không hợp lệ");
  const files = [path, thumbPath(path)];
  const sizes = await Promise.all(files.map((f) => store.size(PUBLIC_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Ảnh chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PUBLIC_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  return { path };
}

/**
 * Ảnh trong thư mục stage/ đang dùng (kèm bản _s), đọc thẳng từ market_settings (giá trị hỏng → không có ảnh nào):
 * ảnh slide sân khấu, ảnh QR của hòm công đức và ảnh box thông báo (cùng luồng upload).
 */
export async function referencedStageImages(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from market_settings where key in ('stage_slides', 'donation', 'announcements')`;
  const value = (k: string) => rows.find((r) => r.key === k)?.value;
  const slidesRaw = value("stage_slides");
  const slides = Array.isArray(slidesRaw) ? (slidesRaw as Partial<StageSlide>[]) : [];
  const imageOf = (k: string) => { const o = value(k) as { image?: unknown } | null | undefined; return o && typeof o === "object" ? o.image : undefined; };
  const ann = value("announcements") as { items?: unknown } | null | undefined;
  const annItems = ann && typeof ann === "object" && Array.isArray(ann.items) ? (ann.items as { image?: unknown }[]) : [];
  const paths = [...slides.map((s) => s?.image), imageOf("donation"), ...annItems.map((a) => a?.image)];
  return new Set(withThumbs(paths.filter(isStagePath)));
}
