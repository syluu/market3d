import type { UploadTarget, UploadTicket } from "../../../shared/seller.ts";
import { api } from "../api.ts";
import { resizeImage } from "./imageResize.ts";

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

/**
 * Nén ảnh → xin vé (POST /api/uploads) → PUT bản nhỏ rồi bản lớn → xác nhận (POST /api/uploads/confirm).
 * onProgress nhận 0…1. Trả về danh sách ảnh mới của sản phẩm/menu.
 */
export async function uploadImage(target: UploadTarget, file: File, onProgress: (f: number) => void): Promise<string[]> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/uploads", { method: "POST", body: JSON.stringify(target) });
  const total = img.thumb.size + img.full.size;
  const report = (sent: number) => onProgress(Math.min(1, sent / total));
  await putFile(t.thumbUploadUrl, img.thumb, report);
  await putFile(t.uploadUrl, img.full, (n) => report(img.thumb.size + n));
  const r = await api<{ imagePaths: string[] }>("/api/uploads/confirm", {
    method: "POST", body: JSON.stringify({ ...target, path: t.path }),
  });
  onProgress(1);
  return r.imagePaths;
}
