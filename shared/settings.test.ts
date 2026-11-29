import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS, GATE_THEMES, GATE_TITLE_MAX, normalizeSettings, parseSettingsPatch, publicSettings,
} from "./settings.ts";

describe("parseSettingsPatch", () => {
  it("nhận một phần cài đặt, chuẩn hóa tên cổng (khoảng trắng, NFC)", () => {
    expect(parseSettingsPatch({ gateTheme: "tet" })).toEqual({ ok: true, value: { gateTheme: "tet" } });
    expect(parseSettingsPatch({ gateTitle: "  CHỢ   TẾT \n 2027 " })).toEqual({ ok: true, value: { gateTitle: "CHỢ TẾT 2027" } });
    const decomposed = "CHỢ"; // "CHỢ" dạng tổ hợp
    expect(parseSettingsPatch({ gateTitle: decomposed })).toEqual({ ok: true, value: { gateTitle: "CHỢ" } });
  });
  it("đủ 4 chủ đề; chủ đề lạ → lỗi", () => {
    expect(GATE_THEMES.map((t) => t.id)).toEqual(["default", "christmas", "tet", "midautumn"]);
    for (const t of GATE_THEMES) expect(parseSettingsPatch({ gateTheme: t.id }).ok).toBe(true);
    expect(parseSettingsPatch({ gateTheme: "halloween" })).toEqual({ ok: false, error: "Chủ đề cổng không hợp lệ" });
    expect(parseSettingsPatch({ gateTheme: 1 }).ok).toBe(false);
  });
  it("tên cổng: không trống, ≤ 40 ký tự (đếm theo ký tự, không theo byte), không có NUL / ký tự điều khiển", () => {
    expect(parseSettingsPatch({ gateTitle: "   " }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "Ợ".repeat(GATE_TITLE_MAX) }).ok).toBe(true);
    expect(parseSettingsPatch({ gateTitle: "a".repeat(GATE_TITLE_MAX + 1) }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "CHỢ\u0000" }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: "CHỢ‮3D" }).ok).toBe(false);
    expect(parseSettingsPatch({ gateTitle: 42 }).ok).toBe(false);
  });
  it("trường lạ, body rỗng, không phải object → lỗi", () => {
    expect(parseSettingsPatch({ gateTheme: "tet", evil: 1 })).toEqual({ ok: false, error: 'Không có cài đặt "evil"' });
    expect(parseSettingsPatch({}).ok).toBe(false);
    expect(parseSettingsPatch([]).ok).toBe(false);
    expect(parseSettingsPatch(null).ok).toBe(false);
  });
});

describe("normalizeSettings / publicSettings", () => {
  it("dữ liệu thiếu hoặc hỏng → mặc định từng trường", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ gateTheme: "christmas", gateTitle: "" })).toEqual({ ...DEFAULT_SETTINGS, gateTheme: "christmas" });
  });
  it("phần công khai có chủ đề và tên cổng", () => {
    expect(publicSettings({ gateTheme: "tet", gateTitle: "X" })).toEqual({ gateTheme: "tet", gateTitle: "X" });
  });
});
