import { describe, expect, it } from "vitest";
import { isLoginCallback, loginPath } from "./keycloakAuth.ts";

describe("loginPath: redirect URI đã khai với Keycloak", () => {
  it("chợ, trang người bán, trang quản trị; đường khác về chợ", () => {
    expect(loginPath("/")).toBe("/");
    expect(loginPath("/index.html")).toBe("/");
    expect(loginPath("/seller")).toBe("/seller/");
    expect(loginPath("/seller/")).toBe("/seller/");
    expect(loginPath("/seller/index.html")).toBe("/seller/");
    expect(loginPath("/admin/")).toBe("/admin/");
    expect(loginPath("/sellers/")).toBe("/");
  });
});

describe("isLoginCallback", () => {
  it("chỉ nhận # có state và code / error của Keycloak", () => {
    expect(isLoginCallback("#state=a&session_state=b&iss=x&code=c")).toBe(true);
    expect(isLoginCallback("#error=login_required&state=a")).toBe(true);
    expect(isLoginCallback("")).toBe(false);
    expect(isLoginCallback("#code=c")).toBe(false);
    expect(isLoginCallback("#top")).toBe(false);
  });
});
