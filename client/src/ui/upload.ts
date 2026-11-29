import type { SellerBanner, UploadTarget, UploadTicket } from "../../../shared/seller.ts";
import { api } from "../api.ts";
import { resizeBanner, resizeImage, type ResizedImage } from "./imageResize.ts";

let publicKey = "";

/** Khóa công khai (anon/publishable) gửi kèm khi PUT lên Storage, giống supabase-js. Gọi một lần khi mở trang. */
export function configureUploads(anonKey: string): void {
  publicKey = anonKey;
}

/** PUT một file lên signed upload URL của Supabase Storage. onProgress nhận số byte đã gửi. */
export function putFile(url: string, blob: Blob, onProgress: (sent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    // Tên file là uuid, nội dung không bao giờ đổi → cache 1 năm ở CDN và trình duyệt.
    form.append("cacheControl", "31536000");
    form.append("", blob);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = 120_000;
    xhr.setRequestHeader("x-upsert", "false");
    if (publicKey) xhr.setRequestHeader("apikey", publicKey);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload lỗi (HTTP ${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Mất kết nối khi upload"));
    xhr.ontimeout = () => reject(new Error("Upload quá lâu, thử lại"));
    xhr.send(form);
  });
}

/** PUT bản nhỏ rồi bản lớn theo vé; onProgress nhận 0…1 theo tổng số byte. */
async function putPair(t: UploadTicket, img: ResizedImage, onProgress: (f: number) => void): Promise<void> {
  const total = img.thumb.size + img.full.size;
  const report = (sent: number) => onProgress(Math.min(1, sent / total));
  await putFile(t.thumbUploadUrl, img.thumb, report);
  await putFile(t.uploadUrl, img.full, (n) => report(img.thumb.size + n));
}

/**
 * Nén ảnh → xin vé (POST /api/uploads) → PUT bản nhỏ rồi bản lớn → xác nhận (POST /api/uploads/confirm).
 * onProgress nhận 0…1. Trả về danh sách ảnh mới của sản phẩm/menu.
 */
export async function uploadImage(target: UploadTarget, file: File, onProgress: (f: number) => void): Promise<string[]> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify(target) });
  await putPair(t, img, onProgress);
  const r = await api<{ imagePaths: string[] }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ ...target, path: t.path }),
  });
  onProgress(1);
  return r.imagePaths;
}

/** Banner: cắt 2:1 + nén → vé (bucket pending) → PUT → xác nhận. Trả trạng thái banner mới (đang chờ duyệt). */
export async function uploadBanner(file: File, onProgress: (f: number) => void): Promise<SellerBanner> {
  onProgress(0);
  const img = await resizeBanner(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify({ kind: "banner" }) });
  await putPair(t, img, onProgress);
  const r = await api<{ banner: SellerBanner }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ kind: "banner", path: t.path }),
  });
  onProgress(1);
  return r.banner;
}

/**
 * Ảnh slide màn hình sân khấu (admin): nén như ảnh sản phẩm (WebP 1600 px + 400 px) → vé (POST /api/admin/stage/uploads)
 * → PUT lên bucket public-images → xác nhận. Trả về đường dẫn `stage/{uuid}.webp`; admin bấm Lưu thì slide mới dùng ảnh.
 */
export async function uploadStageImage(file: File, onProgress: (f: number) => void): Promise<string> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/admin/stage/uploads", { method: "POST", body: "{}" });
  await putPair(t, img, onProgress);
  const r = await api<{ path: string }>("/api/admin/stage/uploads/confirm", { method: "POST", body: JSON.stringify({ path: t.path }) });
  onProgress(1);
  return r.path;
}
