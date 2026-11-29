import { describe, expect, it } from "vitest";
import {
  CAM_MIN_HEIGHT, SEATED_CAM_MIN_HEIGHT, ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, clampZoom, followCamOffset, parseZoom, pinchZoom, wheelZoom, zoomStep,
} from "./cameraZoom.ts";
import { FOLLOW_CAM } from "./stallLayout.ts";

describe("zoom camera", () => {
  it("mặc định giữ camera như trước (lùi 7.5 m, cao 4.4 m)", () => {
    expect(followCamOffset(ZOOM_DEFAULT)).toEqual(FOLLOW_CAM);
  });

  it("cuộn xuống lùi ra xa, cuộn lên lại gần; luôn trong [ZOOM_MIN, ZOOM_MAX]", () => {
    expect(wheelZoom(1, 100)).toBeGreaterThan(1);
    expect(wheelZoom(1, -100)).toBeLessThan(1);
    let z = 1;
    for (let i = 0; i < 100; i++) z = wheelZoom(z, 100);
    expect(z).toBe(ZOOM_MAX);
    for (let i = 0; i < 100; i++) z = wheelZoom(z, -100);
    expect(z).toBe(ZOOM_MIN);
  });

  it("cuộn theo dòng (Firefox) như theo px; bàn di chuột vuốt mạnh không nhảy quá một bước lớn", () => {
    expect(wheelZoom(1, 3, 1)).toBeCloseTo(wheelZoom(1, 48, 0));
    expect(wheelZoom(1, 5000)).toBeCloseTo(wheelZoom(1, 240));
    expect(wheelZoom(1, 0)).toBe(1);
  });

  it("chụm hai ngón: xa ra → lại gần, chụm lại → ra xa; dữ liệu hỏng thì giữ nguyên", () => {
    expect(pinchZoom(1, 100, 200)).toBeCloseTo(0.5);
    expect(pinchZoom(1, 200, 100)).toBeCloseTo(1.8);
    expect(pinchZoom(1, 100, 1000)).toBe(ZOOM_MIN);
    expect(pinchZoom(1.2, 0, 50)).toBe(1.2);
    expect(pinchZoom(1.2, 50, 0)).toBe(1.2);
  });

  it("camera không bao giờ xuống thấp hơn đầu người / chạm đất; xa nhất vẫn trong tầm vẽ", () => {
    for (let z = ZOOM_MIN - 1; z <= ZOOM_MAX + 1; z += 0.05) {
      const o = followCamOffset(z);
      expect(o.height).toBeGreaterThanOrEqual(CAM_MIN_HEIGHT);
      expect(o.back).toBeGreaterThan(3);
      expect(Math.hypot(o.back, o.height)).toBeLessThan(20);
    }
  });

  it("đang ngồi trong sạp: camera không thấp hơn 2.6 m (nhìn qua kệ sau), mặc định vẫn như khi đứng", () => {
    expect(followCamOffset(ZOOM_MIN, true).height).toBe(SEATED_CAM_MIN_HEIGHT);
    expect(followCamOffset(ZOOM_MIN, true).back).toBe(followCamOffset(ZOOM_MIN).back);
    expect(followCamOffset(1, true)).toEqual(followCamOffset(1));
    expect(followCamOffset(ZOOM_MAX, true)).toEqual(followCamOffset(ZOOM_MAX));
  });

  it("clampZoom / parseZoom: số hỏng hoặc thiếu → mặc định, ngoài khoảng → kẹp", () => {
    expect(clampZoom(NaN)).toBe(ZOOM_DEFAULT);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(parseZoom(null)).toBe(ZOOM_DEFAULT);
    expect(parseZoom("")).toBe(ZOOM_DEFAULT);
    expect(parseZoom("abc")).toBe(ZOOM_DEFAULT);
    expect(parseZoom("0.1")).toBe(ZOOM_MIN);
    expect(parseZoom("1.3")).toBe(1.3);
  });

  it("zoomStep tiến dần tới đích, không vượt qua, rồi dừng đúng đích", () => {
    let z = 1;
    const seen: number[] = [];
    for (let i = 0; i < 120; i++) { z = zoomStep(z, 1.5, 1 / 60); seen.push(z); }
    expect(seen[0]).toBeGreaterThan(1);
    expect(seen[0]).toBeLessThan(1.5);
    expect(seen.every((v, i) => i === 0 || v >= seen[i - 1])).toBe(true);
    expect(z).toBe(1.5);
  });
});
