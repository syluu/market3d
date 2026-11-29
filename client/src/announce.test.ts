import { describe, expect, it } from "vitest";
import { announceKey, visibleAnnouncements } from "./announce.ts";

const it0 = (over = {}) => ({ id: "a", enabled: true, title: "A", image: "", description: "", url: "", ...over });

describe("box thông báo", () => {
  it("chỉ chạy vòng qua thông báo đang hiện và có nội dung, giữ thứ tự", () => {
    const items = [it0(), it0({ id: "b", enabled: false }), it0({ id: "c", title: "", image: "" }), it0({ id: "d", title: "", image: "x.webp" })];
    expect(visibleAnnouncements({ items, seconds: 8 }).map((x) => x.id)).toEqual(["a", "d"]);
  });
  it("khóa nội dung đổi khi sửa / thêm thông báo (box mở lại), không đổi khi chỉ đổi id", () => {
    const k = announceKey([it0()]);
    expect(announceKey([it0({ id: "z" })])).toBe(k);
    expect(announceKey([it0({ title: "B" })])).not.toBe(k);
    expect(announceKey([it0(), it0({ id: "b" })])).not.toBe(k);
  });
});
