import { IMAGE_FULL_PX, IMAGE_MAX_BYTES, IMAGE_QUALITY, IMAGE_THUMB_PX } from "../../../shared/seller.ts";

export interface ResizedImage { full: Blob; thumb: Blob }

/** Kích thước mới để cạnh dài ≤ max, giữ tỉ lệ; ảnh nhỏ hơn thì giữ nguyên (không phóng to). */
export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

async function toWebp(src: ImageBitmap, max: number): Promise<Blob> {
  const { w, h } = fitSize(src.width, src.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", IMAGE_QUALITY));
  canvas.width = canvas.height = 0; // trả bộ nhớ canvas sớm (quan trọng trên điện thoại)
  if (!blob || blob.type !== "image/webp") {
    throw new Error("Trình duyệt này không xuất được ảnh WebP. Hãy dùng Chrome, Edge hoặc Firefox bản mới.");
  }
  if (blob.size > IMAGE_MAX_BYTES) throw new Error("Ảnh sau khi nén vẫn lớn hơn 2 MB");
  return blob;
}

/** Đọc ảnh (xoay theo EXIF), xuất WebP chất lượng 0.82: bản lớn cạnh dài 1600 px, bản nhỏ 400 px. */
export async function resizeImage(file: Blob): Promise<ResizedImage> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Không đọc được ảnh (định dạng không hỗ trợ?)");
  }
  try {
    return { full: await toWebp(bmp, IMAGE_FULL_PX), thumb: await toWebp(bmp, IMAGE_THUMB_PX) };
  } finally {
    bmp.close();
  }
}
