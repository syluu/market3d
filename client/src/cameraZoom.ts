import { clamp } from "../../shared/config.ts";
import { FOLLOW_CAM } from "./stallLayout.ts";

/**
 * Zoom camera đi theo (cuộn chuột / chụm hai ngón). Hàm thuần để test được; main.ts giữ trạng thái.
 * zoom nhân với khoảng lùi và độ cao của FOLLOW_CAM (1 = 7.5 m sau lưng, cao 4.4 m như trước).
 */

/** 0.45: sát sau vai (lùi ≈ 3.4 m, cao ≈ 2 m) · 1.8: nhìn rộng (lùi 13.5 m, cao ≈ 7.9 m). */
export const ZOOM_MIN = 0.45;
export const ZOOM_MAX = 1.8;
export const ZOOM_DEFAULT = 1;
/** Camera không xuống thấp hơn chừng này (m): luôn ở trên đầu người đứng, không chạm đất. */
export const CAM_MIN_HEIGHT = 1.6;
/**
 * Người bán đang ngồi: camera không thấp hơn 2.6 m. Xoay ra sau lưng mà zoom gần thì camera thấp sẽ nhìn thẳng vào
 * kệ hàng sau (cao 1.6 m) và không thấy gì; từ 2.6 m nhìn qua được kệ, thấy người ngồi và lối đi.
 * Vẫn thấp hơn mép dưới biển tên (≈ 2.93 m), nên nhìn từ lối đi vào không bị biển che.
 */
export const SEATED_CAM_MIN_HEIGHT = 2.6;
export const ZOOM_STORAGE_KEY = "cho3d-cam-zoom";

/** Một nấc cuộn chuột (100 px) đổi zoom ≈ 13 %. */
const WHEEL_RATE = 0.0012;
/** Một sự kiện wheel không đổi quá chừng này px (bàn di chuột gửi số rất lớn khi vuốt nhanh). */
const WHEEL_MAX_PX = 240;

export const clampZoom = (z: number) => (Number.isFinite(z) ? clamp(z, ZOOM_MIN, ZOOM_MAX) : ZOOM_DEFAULT);

/** Cuộn xuống (deltaY > 0) → lùi ra xa; cuộn lên → lại gần. deltaMode: 0 px, 1 dòng, 2 trang (như WheelEvent). */
export function wheelZoom(zoom: number, deltaY: number, deltaMode = 0): number {
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  return clampZoom(zoom * Math.exp(clamp(px, -WHEEL_MAX_PX, WHEEL_MAX_PX) * WHEEL_RATE));
}

/** Chụm hai ngón: hai ngón xa nhau ra (dist tăng) → lại gần; chụm lại → lùi ra xa. */
export function pinchZoom(startZoom: number, startDist: number, dist: number): number {
  if (!(startDist > 0) || !(dist > 0)) return clampZoom(startZoom);
  return clampZoom((startZoom * startDist) / dist);
}

/** Khoảng lùi và độ cao camera đi theo ở mức zoom này (seated: người bán đang ngồi trong sạp). */
export function followCamOffset(zoom: number, seated = false): { back: number; height: number } {
  const z = clampZoom(zoom);
  return { back: FOLLOW_CAM.back * z, height: Math.max(seated ? SEATED_CAM_MIN_HEIGHT : CAM_MIN_HEIGHT, FOLLOW_CAM.height * z) };
}

/** Zoom hiện tại tiến dần tới đích (mượt, không phụ thuộc FPS). */
export function zoomStep(current: number, target: number, dt: number): number {
  const next = current + (target - current) * (1 - Math.exp(-12 * dt));
  return Math.abs(target - next) < 1e-4 ? target : next;
}

/** Đọc zoom đã lưu (localStorage); thiếu hoặc hỏng → mặc định. */
export function parseZoom(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === "") return ZOOM_DEFAULT;
  return clampZoom(Number(raw));
}
