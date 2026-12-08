import { detectInAppBrowser } from "../inAppBrowser.ts";
/**
 * Phần tính toán của tính năng chụp ảnh (không đụng DOM / WebGL, để test được):
 * độ phân giải khi chụp, vị trí camera selfie, tên file và dòng chữ đóng dấu trên ảnh.
 */

/** Cạnh dài của ảnh chụp muốn đạt (px); máy yếu / màn nhỏ vẫn ra ảnh đủ nét để chia sẻ. */
export const SHOT_LONG_SIDE = 1920;
/** Không vẽ quá chừng này điểm ảnh cho một khung hình chụp (cộng bộ đệm hậu kỳ dễ làm GPU tích hợp hết bộ nhớ). */
export const SHOT_MAX_PIXELS = 4_200_000;
export const SHOT_MAX_RATIO = 2.5;

/**
 * Tỉ lệ điểm ảnh để vẽ khung hình chụp: đủ để cạnh dài ≈ SHOT_LONG_SIDE, không thấp hơn tỉ lệ đang dùng,
 * không quá SHOT_MAX_RATIO và không quá SHOT_MAX_PIXELS điểm ảnh.
 */
export function shotPixelRatio(w: number, h: number, current: number): number {
  const long = Math.max(1, w, h);
  const want = Math.max(current, SHOT_LONG_SIDE / long);
  const cap = Math.sqrt(SHOT_MAX_PIXELS / Math.max(1, w * h));
  return Math.max(Math.min(current, cap), Math.min(want, SHOT_MAX_RATIO, cap));
}

/** Khoảng cách camera selfie theo mức zoom (0.45–1.8): mặc định 2.8 m, như cầm gậy selfie (thấy cả người lẫn cảnh sau). */
export const selfieDistance = (zoom: number) => 2.8 * zoom;

/** Màn dọc (điện thoại) góc nhìn ngang hẹp: lùi máy xa hơn (tối đa 1.6×) để vẫn thấy cả người và cảnh hai bên. */
export const selfieZoomForAspect = (zoom: number, aspect: number) => zoom * (aspect < 1 ? Math.min(1.6, 1 / Math.sqrt(aspect)) : 1);

/**
 * Camera selfie: đứng TRƯỚC mặt nhân vật theo hướng `yaw` (vector (sin yaw, cos yaw)), quay lại nhìn vào mặt,
 * cảnh phía sau nhân vật làm nền. Nhân vật quay mặt về `yaw` để nhìn vào ống kính.
 * `pitch` (kéo dọc, −0.55..0.75): kéo xuống thì camera lên cao chụp chéo xuống (góc "selfie từ trên"), kéo lên thì hạ thấp.
 */
export function selfieCamera(x: number, z: number, lift: number, yaw: number, zoom: number, pitch: number, seated = false) {
  const d = selfieDistance(zoom);
  const head = (seated ? 1.15 : 1.5) + lift;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const up = 0.25 + pitch * 1.4 + (d - 2.8) * 0.15;
  return {
    pos: { x: x + fx * d, y: Math.max(0.5 + lift, head + up), z: z + fz * d },
    look: { x, y: head - 0.15, z },
  };
}

/** Xoay góc `from` về `to` theo đường ngắn nhất, tỉ lệ k (0..1). */
export function turnToward(from: number, to: number, k: number): number {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * Math.min(1, Math.max(0, k));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "cho3d-20261129-140503.jpg" theo giờ máy người chụp. */
export function photoFileName(d: Date, ext = "jpg"): string {
  return `cho3d-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

/** Dòng ngày giờ đóng trên ảnh: "29/11/2026 · 14:05". */
export function stampDate(d: Date): string {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Gợi ý dưới hàng nút trên điện thoại: nhấn giữ ảnh để lưu. Trong Zalo / Messenger… nút Tải về thường không lưu được
 * (trình duyệt nhúng bỏ qua link tải file) → nói rõ và mời mở bằng Chrome / Safari.
 */
export function photoHint(ua: string, touch: boolean): string | null {
  const app = detectInAppBrowser(ua);
  if (app) return `Đang mở trong ${app.app}: nếu bấm Tải về không lưu được ảnh, hãy nhấn giữ ảnh để lưu, hoặc mở chợ bằng ${app.ios ? "Safari" : "Chrome"} để tải và chia sẻ.`;
  return touch ? "Mẹo: nhấn giữ ảnh để lưu vào máy." : null;
}
