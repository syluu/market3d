import { BANNER_RATIO, IMAGE_FULL_PX, IMAGE_MAX_BYTES, IMAGE_QUALITY, IMAGE_THUMB_PX } from "../../../shared/seller.ts";

export interface ResizedImage { full: Blob; thumb: Blob }
export interface Size { w: number; h: number }
/** Vùng cắt trong ảnh gốc (px). */
export interface Rect { sx: number; sy: number; sw: number; sh: number }

/** Kích thước mới để cạnh dài ≤ max, giữ tỉ lệ; ảnh nhỏ hơn thì giữ nguyên (không phóng to). */
export function fitSize(w: number, h: number, max: number): Size {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Vùng lớn nhất ở giữa ảnh có tỉ lệ rộng:cao = ratio (ratio nguyên → sw = ratio·sh đúng tuyệt đối). */
export function centerCrop(w: number, h: number, ratio: number): Rect {
  const sh = Math.min(h, Math.floor(w / ratio));
  const sw = sh * ratio;
  return { sx: Math.floor((w - sw) / 2), sy: Math.floor((h - sh) / 2), sw, sh };
}

/** Banner: cắt giữa 2:1; bản lớn cạnh ngang ≤ 1600 (1600×800 với ảnh đủ lớn), bản nhỏ 400×200. */
export function bannerPlan(w: number, h: number): { crop: Rect; full: Size; thumb: Size } {
  const crop = centerCrop(w, h, BANNER_RATIO);
  if (crop.sw < IMAGE_THUMB_PX) {
    throw new Error(`Ảnh quá nhỏ: banner cần ít nhất ${IMAGE_THUMB_PX}×${IMAGE_THUMB_PX / BANNER_RATIO} px sau khi cắt 2:1`);
  }
  return { crop, full: fitSize(crop.sw, crop.sh, IMAGE_FULL_PX), thumb: fitSize(crop.sw, crop.sh, IMAGE_THUMB_PX) };
}

async function toWebp(src: ImageBitmap, size: Size, crop: Rect = { sx: 0, sy: 0, sw: src.width, sh: src.height }): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size.w, size.h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", IMAGE_QUALITY));
  canvas.width = canvas.height = 0; // trả bộ nhớ canvas sớm (quan trọng trên điện thoại)
  if (!blob || blob.type !== "image/webp") {
    throw new Error("Trình duyệt này không xuất được ảnh WebP. Hãy dùng Chrome, Edge hoặc Firefox bản mới.");
  }
  if (blob.size > IMAGE_MAX_BYTES) throw new Error("Ảnh sau khi nén vẫn lớn hơn 2 MB");
  return blob;
}

/** Đọc ảnh, xoay theo EXIF. */
async function readBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Không đọc được ảnh (định dạng không hỗ trợ?)");
  }
}

/** Xuất WebP chất lượng 0.82: bản lớn cạnh dài 1600 px, bản nhỏ 400 px. */
export async function resizeImage(file: Blob): Promise<ResizedImage> {
  const bmp = await readBitmap(file);
  try {
    return {
      full: await toWebp(bmp, fitSize(bmp.width, bmp.height, IMAGE_FULL_PX)),
      thumb: await toWebp(bmp, fitSize(bmp.width, bmp.height, IMAGE_THUMB_PX)),
    };
  } finally {
    bmp.close();
  }
}

/** Banner: cắt giữa 2:1 rồi xuất WebP 1600×800 (hoặc nhỏ hơn nếu ảnh gốc nhỏ) và 400×200. */
export async function resizeBanner(file: Blob): Promise<ResizedImage> {
  const bmp = await readBitmap(file);
  try {
    const plan = bannerPlan(bmp.width, bmp.height);
    return { full: await toWebp(bmp, plan.full, plan.crop), thumb: await toWebp(bmp, plan.thumb, plan.crop) };
  } finally {
    bmp.close();
  }
}
