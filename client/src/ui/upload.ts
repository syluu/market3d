import type { SellerBanner, UploadTarget, UploadTicket } from "../../../shared/seller.ts";
import { api } from "../api.ts";
import { resizeBanner, resizeImage, type ResizedImage } from "./imageResize.ts";
import { formatBytes, STAGE_AUDIO_MAX_BYTES, stageAudioType, trackTitleFromFilename, type StageTrack } from "../../../shared/stageAudio.ts";

let publicKey = "";

/** Khóa công khai (anon/publishable) gửi kèm khi PUT lên Storage, giống supabase-js. Gọi một lần khi mở trang. */
export function configureUploads(anonKey: string): void {
  publicKey = anonKey;
}

export interface UploadRequest { method: "PUT" | "POST"; body: FormData; headers: Record<string, string> }

/**
 * Request gửi một file theo vé upload của server:
 *  - không có `fields` (Supabase Storage): PUT multipart như supabase-js (cacheControl + file), header apikey / x-upsert;
 *  - có `fields` (S3/MinIO presigned POST): POST multipart, mọi field của vé trước rồi mới tới file (S3 bắt buộc file
 *    đứng cuối). Không thêm header: kho S3 chỉ tin policy đã ký trong field.
 */
export function uploadRequest(blob: Blob, fields?: Record<string, string>): UploadRequest {
  const form = new FormData();
  if (fields) {
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", blob);
    return { method: "POST", body: form, headers: {} };
  }
  // Tên file là uuid, nội dung không bao giờ đổi → cache 1 năm ở CDN và trình duyệt.
  form.append("cacheControl", "31536000");
  form.append("", blob);
  return { method: "PUT", body: form, headers: { "x-upsert": "false", ...(publicKey ? { apikey: publicKey } : {}) } };
}

/** Gửi một file theo vé upload (xem uploadRequest). onProgress nhận số byte đã gửi. */
export function putFile(
  url: string, blob: Blob, onProgress: (sent: number) => void, timeoutMs = 120_000, fields?: Record<string, string>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = uploadRequest(blob, fields);
    const xhr = new XMLHttpRequest();
    xhr.open(req.method, url);
    xhr.timeout = timeoutMs;
    for (const [k, v] of Object.entries(req.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload lỗi (HTTP ${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Mất kết nối khi upload"));
    xhr.ontimeout = () => reject(new Error("Upload quá lâu, thử lại"));
    xhr.send(req.body);
  });
}

/** PUT bản nhỏ rồi bản lớn theo vé; onProgress nhận 0…1 theo tổng số byte. */
async function putPair(t: UploadTicket, img: ResizedImage, onProgress: (f: number) => void): Promise<void> {
  const total = img.thumb.size + img.full.size;
  const report = (sent: number) => onProgress(Math.min(1, sent / total));
  await putFile(t.thumbUploadUrl, img.thumb, report, undefined, t.thumbUploadFields);
  await putFile(t.uploadUrl, img.full, (n) => report(img.thumb.size + n), undefined, t.uploadFields);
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

/** Ảnh món đấu giá (admin): cùng luồng với ảnh slide, vé ở /api/admin/auctions/uploads → `auction/{uuid}.webp`. */
export async function uploadAuctionImage(file: File, onProgress: (f: number) => void): Promise<string> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/admin/auctions/uploads", { method: "POST", body: "{}" });
  await putPair(t, img, onProgress);
  const r = await api<{ path: string }>("/api/admin/auctions/uploads/confirm", { method: "POST", body: JSON.stringify({ path: t.path }) });
  onProgress(1);
  return r.path;
}

/** Ảnh món người dùng đăng ký: như uploadAuctionImage nhưng vé ở /api/auctions/uploads (người đăng nhập, không cần admin). */
export async function uploadSubmissionImage(file: File, onProgress: (f: number) => void): Promise<string> {
  onProgress(0);
  const img = await resizeImage(file);
  const t = await api<UploadTicket>("/api/auctions/uploads", { method: "POST", body: "{}" });
  await putPair(t, img, onProgress);
  const r = await api<{ path: string }>("/api/auctions/uploads/confirm", { method: "POST", body: JSON.stringify({ path: t.path }) });
  onProgress(1);
  return r.path;
}

/** Độ dài bài (giây) đọc bằng <audio> từ file trên máy; không đọc được trong 8 s thì undefined (không bắt buộc). */
function audioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = new Audio();
    const done = (d?: number) => {
      clearTimeout(t);
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
      resolve(d !== undefined && Number.isFinite(d) && d > 0 ? d : undefined);
    };
    const t = setTimeout(() => done(), 8000);
    el.preload = "metadata";
    el.addEventListener("loadedmetadata", () => done(el.duration), { once: true });
    el.addEventListener("error", () => done(), { once: true });
    el.src = url;
  });
}

/**
 * Nhạc sân khấu (admin): kiểm tra loại / cỡ → vé (POST /api/admin/stage/audio/uploads) → PUT nguyên file (không chuyển mã,
 * MIME chuẩn để bucket nhận) lên bucket public-images → xác nhận (bài vào thư viện ngay). onProgress nhận 0…1.
 */
export async function uploadStageAudio(
  file: File, onProgress: (f: number) => void,
): Promise<{ track: StageTrack; tracks: StageTrack[]; versions?: Partial<Record<string, string>> }> {
  const type = stageAudioType(file.name, file.type);
  if (!type) throw new Error("Chỉ nhận file nhạc .mp3, .m4a, .ogg hoặc .wav");
  if (file.size > STAGE_AUDIO_MAX_BYTES) throw new Error(`File lớn hơn ${formatBytes(STAGE_AUDIO_MAX_BYTES)} (file này ${formatBytes(file.size)})`);
  onProgress(0);
  const duration = audioDuration(file);
  const t = await api<{ path: string; uploadUrl: string; contentType: string; uploadFields?: Record<string, string> }>("/api/admin/stage/audio/uploads", {
    method: "POST", body: JSON.stringify({ name: file.name, size: file.size, type: file.type }),
  });
  await putFile(t.uploadUrl, new Blob([file], { type: t.contentType }), (sent) => onProgress(Math.min(0.99, sent / file.size)), 15 * 60_000, t.uploadFields);
  // versions: phiên bản cài đặt sau khi thêm bài (trang admin dùng cho lần sửa thư viện kế tiếp).
  const r = await api<{ track: StageTrack; tracks: StageTrack[]; versions?: Partial<Record<string, string>> }>("/api/admin/stage/audio/uploads/confirm", {
    method: "POST", body: JSON.stringify({ path: t.path, title: trackTitleFromFilename(file.name), durationSec: await duration }),
  });
  onProgress(1);
  return r;
}
