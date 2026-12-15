import { describe, expect, it, vi } from "vitest";
import { createGoogleSession, loginUrl } from "./googleAuth.ts";

const ok = (token: string, expiresIn = 900) => new Response(JSON.stringify({ token, expiresIn }), { status: 200 });
const unauth = () => new Response(JSON.stringify({ error: "x" }), { status: 401 });

describe("client googleAuth", () => {
  it("loginUrl giữ đường dẫn + query để quay lại", () => {
    expect(loginUrl("/seller/", "?sap=A03")).toBe("/auth/google/login?return=%2Fseller%2F%3Fsap%3DA03");
  });

  it("init có phiên → token dùng lại tới khi gần hết hạn; gửi header chống CSRF, cookie cùng origin", async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(ok("t1")).mockResolvedValueOnce(ok("t2"));
    const s = createGoogleSession(f);
    await s.init();
    expect(await s.token()).toBe("t1");
    expect(await s.token()).toBe("t1");
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/auth/refresh");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", headers: { "X-Cho3d-Auth": "1" } });
  });

  it("token gần hết hạn → xin mới; nhiều lời gọi cùng lúc chỉ gửi một request", async () => {
    let n = 0;
    const f = vi.fn<typeof fetch>(async () => ok(`t${++n}`, 30)); // 30 giây < ngưỡng làm mới 60 giây
    const s = createGoogleSession(f);
    await s.init();
    const [a, b, c] = await Promise.all([s.token(), s.token(), s.token()]);
    expect([a, b, c]).toEqual(["t2", "t2", "t2"]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("chưa đăng nhập (401) → token null, không hỏi lại server mỗi lần", async () => {
    const f = vi.fn<typeof fetch>(async () => unauth());
    const s = createGoogleSession(f);
    await s.init();
    expect(await s.token()).toBeNull();
    expect(await s.token()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("đang đăng nhập mà phiên hết (401 khi làm mới) → báo SIGNED_OUT một lần", async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(ok("t1", 1)).mockResolvedValue(unauth());
    const s = createGoogleSession(f);
    const out = vi.fn();
    s.onSignedOut(out);
    await s.init();
    expect(await s.token()).toBeNull();
    expect(await s.token()).toBeNull();
    expect(out).toHaveBeenCalledTimes(1);
  });

  it("lỗi mạng khi init → coi như chưa đăng nhập, không ném lỗi", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = createGoogleSession(vi.fn<typeof fetch>(async () => { throw new TypeError("offline"); }));
    await expect(s.init()).resolves.toBeUndefined();
    expect(await s.token()).toBeNull();
    warn.mockRestore();
  });

  it("lỗi mạng khi làm mới mà token cũ còn hạn → dùng tiếp token cũ", async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(ok("t1", 45)).mockRejectedValue(new TypeError("offline"));
    const s = createGoogleSession(f);
    await s.init();
    expect(await s.token()).toBe("t1");
  });

  it("signOut gọi /auth/logout rồi xóa token", async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(ok("t1")).mockResolvedValueOnce(new Response(null, { status: 204 }));
    const s = createGoogleSession(f);
    await s.init();
    await s.signOut();
    expect(f.mock.calls[1][0]).toBe("/auth/logout");
    expect(await s.token()).toBeNull();
  });
});
