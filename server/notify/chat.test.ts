import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";
import { chatLink, lotClaimedText, plain, publicOrigin } from "./chat.ts";

const req = (headers: Record<string, string>, protocol = "http") =>
  ({ protocol, get: (k: string) => headers[k.toLowerCase()] }) as unknown as Request;

describe("plain: chữ người dùng nhập không phá được tin Google Chat", () => {
  it("bỏ cú pháp link <url|chữ> và tag <users/all>", () => {
    const s = plain("An <https://evil.vn|Bấm để nhận quà> <users/all>");
    expect(s).not.toMatch(/[<>|]/);
    expect(s).toContain("https://evil.vn Bấm để nhận quà users/all");
  });

  it("bỏ định dạng *đậm* _nghiêng_ ~gạch~ `code`, gộp xuống dòng / ký tự điều khiển / ký tự đảo chiều", () => {
    expect(plain("*Đậm* _n_ ~g~ `c`")).toBe("Đậm n g c");
    expect(plain("dòng 1\ndòng 2\r\n\tdòng 3")).toBe("dòng 1 dòng 2 dòng 3");
    expect(plain("a‮b​c")).toBe("a b c");
  });

  it("@all / @tên dạng chữ không thành tag (chèn ký tự nối vô hình sau @)", () => {
    expect(plain("@all xem nè")).toBe("@⁠all xem nè");
    expect(plain("email a@b.vn")).toBe("email a@⁠b.vn");
    expect(plain("chỉ @ thôi")).toBe("chỉ @ thôi");
  });

  it("giữ nguyên tên tiếng Việt và emoji ghép", () => {
    expect(plain("  Nguyễn Thị Ánh 👨‍👩‍👧 ")).toBe("Nguyễn Thị Ánh 👨‍👩‍👧");
  });
});

describe("publicOrigin", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("có PUBLIC_URL (hoặc RENDER_EXTERNAL_URL) → dùng nó, bỏ qua header", () => {
    const r = req({ host: "evil.vn", "x-forwarded-proto": "https" });
    expect(publicOrigin(r, { PUBLIC_URL: "https://cho3d.vn/", NODE_ENV: "production" })).toBe("https://cho3d.vn");
    expect(publicOrigin(r, { RENDER_EXTERNAL_URL: "https://x.onrender.com" })).toBe("https://x.onrender.com");
  });

  it("chạy thật mà chưa đặt PUBLIC_URL → không tin header Host (trả rỗng, cảnh báo một lần)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = req({ host: "evil.vn", "x-forwarded-proto": "https" });
    expect(publicOrigin(r, { NODE_ENV: "production" })).toBe("");
    expect(publicOrigin(r, { NODE_ENV: "production" })).toBe("");
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("dev: lấy theo host của request như trước", () => {
    expect(publicOrigin(req({ host: "localhost:5173", "x-forwarded-proto": "https, http" }), {})).toBe("https://localhost:5173");
    expect(publicOrigin(req({ host: "localhost:2567" }), { NODE_ENV: "development" })).toBe("http://localhost:2567");
  });

  it("không có origin thì tin không kèm link hỏng", () => {
    expect(chatLink("", "/admin/", "Quản trị chợ")).toBe("Quản trị chợ");
    expect(chatLink("https://cho3d.vn", "/admin/", "Quản trị chợ")).toBe("<https://cho3d.vn/admin/|Quản trị chợ>");
    const t = lotClaimedText({ id: 1, title: "Tranh <x|y>", code: "DG1", amount: 100000, winner: "<users/all>", email: "a@b.vn" }, "", "Chợ");
    expect(t).not.toContain("<");
    expect(t).toContain("xác nhận ở tab Đấu giá: Quản trị chợ");
  });
});
