import { afterEach, describe, expect, it, vi } from "vitest";
import { shoutToast } from "./shout.ts";

// sfx.ts đăng ký listener toàn cục lúc nạp → thay bằng bản giả khi test trong node.
vi.mock("./sfx.ts", () => ({ playShout: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe("shoutToast", () => {
  it("link nguy hiểm: không mở tab, giữ nguyên chữ (không escape — toast dùng textContent)", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const t = shoutToast({ id: "a", title: "<b>Hi</b>", body: "", url: "javascript:x", at: 0 });
    expect(t.title).toBe("📣 <b>Hi</b>");
    expect(t.tone).toBe("shout");
    expect(t.key).toBe("sha");
    expect(t.body).toBe("Ban quản lý chợ");
    t.open?.();
    expect(open).not.toHaveBeenCalled();
  });
  it("link nội bộ: mở tab mới; có body thì kèm Ban quản lý chợ", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const t = shoutToast({ id: "b", title: "T", body: "Giảm sâu", url: "/auction/", at: 0 });
    expect(t.body).toBe("Giảm sâu — Ban quản lý chợ");
    t.open?.();
    expect(open).toHaveBeenCalledWith("/auction/", "_blank", "noopener");
  });
});
