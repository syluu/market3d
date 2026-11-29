import { describe, expect, it } from "vitest";
import { SlideshowContent, slideImageUrl } from "./stageScreen.ts";

const IMG = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";

describe("slideImageUrl", () => {
  it("ảnh đã upload ghép imageBase; link http(s) giữ nguyên; không có ảnh → null", () => {
    expect(slideImageUrl(IMG, "https://x.supabase.co/storage/v1/object/public/public-images/")).toBe(`https://x.supabase.co/storage/v1/object/public/public-images/${IMG}`);
    expect(slideImageUrl("https://cdn.example.com/a.png", "https://base/")).toBe("https://cdn.example.com/a.png");
    expect(slideImageUrl("", "https://base/")).toBeNull();
  });
});

describe("SlideshowContent (nội dung màn hình)", () => {
  const slides = [
    { image: IMG, title: "A", caption: "a" },
    { image: "", title: "B", caption: "" },
    { image: "https://cdn.example.com/c.png", title: "C", caption: "" },
  ];
  const c = new SlideshowContent(slides, 5, "https://base/", "CHỢ 3D");
  it("khung hình theo giờ server; key đổi khi sang slide khác", () => {
    expect(c.frameAt(0)).toMatchObject({ title: "A", imageUrl: `https://base/${IMG}`, index: 0, count: 3 });
    expect(c.frameAt(5000)).toMatchObject({ title: "B", imageUrl: null, index: 1 });
    expect(c.frameAt(0).key).toBe(c.frameAt(4999).key);
    expect(c.frameAt(0).key).not.toBe(c.frameAt(5000).key);
  });
  it("tải trước ảnh slide hiện tại và slide kế tiếp (bỏ slide chữ)", () => {
    expect(c.prefetch(0)).toEqual([`https://base/${IMG}`]); // slide kế là chữ
    expect(c.prefetch(5000)).toEqual(["https://cdn.example.com/c.png"]);
    expect(c.prefetch(10_000)).toEqual(["https://cdn.example.com/c.png", `https://base/${IMG}`]);
  });
  it("không có slide → màn hình chờ với tên chợ, không tải ảnh", () => {
    const idle = new SlideshowContent([], 8, "", "CHỢ TẾT");
    expect(idle.frameAt(123)).toMatchObject({ key: "idle", title: "CHỢ TẾT", imageUrl: null, count: 0 });
    expect(idle.prefetch(123)).toEqual([]);
  });
});
