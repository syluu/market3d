import { expect, it } from "vitest";
import { MSG_BUSY, MSG_SESSION, apiErrorMessage } from "./apiError.ts";

it("giữ câu lỗi tiếng Việt do server gửi", () => {
  expect(apiErrorMessage(409, { error: "Hết hàng: Trà sữa" })).toBe("Hết hàng: Trà sữa");
  expect(apiErrorMessage(503, { error: "Đang bảo trì" })).toBe("Đang bảo trì");
});

it("5xx không có câu lỗi (proxy trả HTML, JSON hỏng) → máy chủ đang bận", () => {
  expect(apiErrorMessage(502, {})).toBe(MSG_BUSY);
  expect(apiErrorMessage(500, null)).toBe(MSG_BUSY);
  expect(apiErrorMessage(504, { error: "" })).toBe(MSG_BUSY);
});

it("401 luôn là hết phiên đăng nhập", () => {
  expect(apiErrorMessage(401, { error: "Phiên đăng nhập không hợp lệ" })).toBe(MSG_SESSION);
  expect(apiErrorMessage(401, {})).toBe(MSG_SESSION);
});

it("4xx khác không có câu lỗi: không hiện 'HTTP 4xx' trần", () => {
  expect(apiErrorMessage(404, {})).not.toMatch(/^HTTP/);
  expect(apiErrorMessage(418, {})).toContain("418");
});
