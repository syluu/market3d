import { describe, expect, it } from "vitest";
import { isOwnBannerPath, isOwnImagePath, newBannerPath, newImagePath, withThumbs } from "./paths.ts";
import { thumbPath } from "../../shared/seller.ts";

describe("đường dẫn ảnh", () => {
  it("newImagePath: đúng thư mục, tên uuid.webp", () => {
    expect(newImagePath(3, { kind: "product", productId: 12 })).toMatch(/^stalls\/3\/products\/12\/[0-9a-f-]{36}\.webp$/);
    expect(newImagePath(3, { kind: "menu" })).toMatch(/^stalls\/3\/menu\/[0-9a-f-]{36}\.webp$/);
  });

  it("isOwnImagePath: chặn sạp khác, sản phẩm khác, bản _s, ../", () => {
    const p = newImagePath(3, { kind: "product", productId: 12 });
    const file = p.slice(-41); // <uuid 36 ký tự>.webp
    expect(isOwnImagePath(p, 3, { kind: "product", productId: 12 })).toBe(true);
    expect(isOwnImagePath(p, 4, { kind: "product", productId: 12 })).toBe(false);
    expect(isOwnImagePath(p, 3, { kind: "product", productId: 13 })).toBe(false);
    expect(isOwnImagePath(p, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(thumbPath(p), 3, { kind: "product", productId: 12 })).toBe(false);
    expect(isOwnImagePath(`stalls/3/menu/../../4/menu/${file}`, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(`stalls/33/menu/${file}`, 3, { kind: "menu" })).toBe(false);
    expect(isOwnImagePath(`stalls/3/menu/${file}`, 3, { kind: "menu" })).toBe(true);
  });

  it("withThumbs: thêm bản _s cho mỗi ảnh", () => {
    expect(withThumbs(["a/b.webp"])).toEqual(["a/b.webp", "a/b_s.webp"]);
  });
});

describe("đường dẫn banner", () => {
  it("newBannerPath: stalls/{id}/banner/{uuid}.webp; isOwnBannerPath chỉ nhận đúng thư mục banner của sạp", () => {
    const p = newBannerPath(3);
    expect(p).toMatch(/^stalls\/3\/banner\/[0-9a-f-]{36}\.webp$/);
    expect(isOwnBannerPath(p, 3)).toBe(true);
    expect(isOwnBannerPath(p, 4)).toBe(false);
    expect(isOwnBannerPath(p.replace("/banner/", "/menu/"), 3)).toBe(false);
    expect(isOwnBannerPath(p.replace(".webp", "_s.webp"), 3)).toBe(false);
    expect(isOwnBannerPath("stalls/3/banner/../menu/x.webp", 3)).toBe(false);
  });
});
