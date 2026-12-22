import { afterEach, describe, expect, it } from "vitest";
import { manageHeaders, managedStall, parseManageParam, setManagedStall } from "./manageStall.ts";

afterEach(() => setManagedStall(null));

describe("quản lý hộ sạp phía client", () => {
  it("chưa quản lý hộ → không thêm header", () => {
    expect(managedStall()).toBeNull();
    expect(manageHeaders("/api/seller/stall")).toEqual({});
  });

  it("đang quản lý hộ → chỉ /api/seller và /api/uploads có header", () => {
    setManagedStall(7);
    expect(manageHeaders("/api/seller/stall")).toEqual({ "X-Manage-Stall": "7" });
    expect(manageHeaders("/api/seller/orders.csv?x=1")).toEqual({ "X-Manage-Stall": "7" });
    expect(manageHeaders("/api/uploads/confirm")).toEqual({ "X-Manage-Stall": "7" });
    expect(manageHeaders("/api/me")).toEqual({});
    expect(manageHeaders("/api/sellerx")).toEqual({});
  });

  it("đọc ?stall= từ URL: chỉ số nguyên dương", () => {
    expect(parseManageParam("?stall=12")).toBe(12);
    expect(parseManageParam("?stall=0")).toBeNull();
    expect(parseManageParam("?stall=abc")).toBeNull();
    expect(parseManageParam("")).toBeNull();
  });
});
