import { describe, expect, it } from "vitest";
import { SHOT_MAX_PIXELS, photoFileName, photoHint, selfieCamera, selfieZoomForAspect, shotPixelRatio, stampDate, turnToward } from "./shot.ts";

describe("chụp ảnh", () => {
  it("độ phân giải: màn nhỏ được nâng lên ≈ 1920 px cạnh dài, màn lớn không quá giới hạn điểm ảnh", () => {
    expect(1280 * shotPixelRatio(1280, 720, 1)).toBeCloseTo(1920);
    expect(shotPixelRatio(1280, 720, 0.85)).toBeCloseTo(1.5);
    // Đang dùng tỉ lệ cao hơn mức cần thì giữ nguyên.
    expect(shotPixelRatio(1280, 720, 1.8)).toBe(1.8);
    // Màn 4K: không vẽ quá SHOT_MAX_PIXELS.
    const r = shotPixelRatio(3840, 2160, 1);
    expect(3840 * 2160 * r * r).toBeLessThanOrEqual(SHOT_MAX_PIXELS + 1);
    // Điện thoại dọc nhỏ: không quá 2.5×.
    expect(shotPixelRatio(360, 640, 1)).toBe(2.5);
  });

  it("camera selfie đứng trước mặt theo hướng yaw, nhìn vào mặt; zoom xa thì lùi xa hơn", () => {
    const c = selfieCamera(10, 5, 0, 0, 1, 0);
    expect(c.pos.x).toBeCloseTo(10);
    expect(c.pos.z).toBeCloseTo(7.8);
    expect(c.pos.y).toBeGreaterThan(c.look.y);
    expect(c.look).toMatchObject({ x: 10, z: 5 });
    const side = selfieCamera(0, 0, 0, Math.PI / 2, 1, 0);
    expect(side.pos.x).toBeCloseTo(2.8);
    expect(side.pos.z).toBeCloseTo(0);
    expect(selfieCamera(0, 0, 0, 0, 1.8, 0).pos.z).toBeGreaterThan(selfieCamera(0, 0, 0, 0, 1, 0).pos.z + 1.5);
    // Trên sân khấu (lift) camera nâng theo; kéo lên hết cỡ cũng không chui xuống sàn.
    expect(selfieCamera(0, 0, 1.2, 0, 1, 0).pos.y).toBeCloseTo(c.pos.y + 1.2);
    expect(selfieCamera(0, 0, 0, 0, 0.45, -0.55).pos.y).toBeGreaterThanOrEqual(0.5);
  });

  it("màn dọc thì lùi máy selfie xa hơn, tối đa 1.6×; màn ngang giữ nguyên", () => {
    expect(selfieZoomForAspect(1, 16 / 9)).toBe(1);
    expect(selfieZoomForAspect(1, 0.75)).toBeCloseTo(1 / Math.sqrt(0.75));
    expect(selfieZoomForAspect(1, 390 / 844)).toBeCloseTo(1.47, 2);
    expect(selfieZoomForAspect(1, 0.2)).toBe(1.6);
  });

  it("quay mặt theo đường ngắn nhất", () => {
    expect(turnToward(3, -3, 1)).toBeCloseTo(3 + (2 * Math.PI - 6));
    expect(turnToward(0, 1, 0.5)).toBeCloseTo(0.5);
  });

  it("tên file và dấu ngày giờ theo giờ máy", () => {
    const d = new Date(2026, 10, 29, 14, 5, 3);
    expect(photoFileName(d)).toBe("cho3d-20261129-140503.jpg");
    expect(stampDate(d)).toBe("29/11/2026 · 14:05");
  });

  it("gợi ý lưu ảnh: điện thoại → nhấn giữ ảnh; Zalo / Messenger → nói rõ và mời mở bằng Safari / Chrome; máy tính → không", () => {
    const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
    expect(photoHint(safari, true)).toMatch(/nhấn giữ ảnh/);
    expect(photoHint("Mozilla/5.0 (X11; Linux x86_64) Chrome/130", false)).toBeNull();
    const zaloIos = safari.replace("Safari/604.1", "Zalo iOS/525");
    expect(photoHint(zaloIos, true)).toMatch(/Zalo.*Safari/);
    const msgAndroid = "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480]";
    expect(photoHint(msgAndroid, true)).toMatch(/Messenger.*Chrome/);
  });
});
