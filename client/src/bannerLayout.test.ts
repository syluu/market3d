import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { BANNER_H, ROOF_BACK_Y, bannerSpots, chooseBanners, diffBanners, type BannerSpot } from "./bannerLayout.ts";

const slotOf = (slot: number, id: number | null, url: string | null) =>
  ({ ...slotPosition(slot), stall: id === null ? null : { id, bannerUrl: url } });
const spot = (id: number, d: number): BannerSpot => ({ key: `k${id}`, stallId: id, url: "", x: d, y: 0, z: 0, rotY: 0 });
const none = new Set<string>();

describe("bannerSpots", () => {
  it("chỉ sạp có bannerUrl; sau mép sau mái, mép dưới thấp hơn mái 8 cm, quay ra lối đi; dùng ảnh _s", () => {
    const spots = bannerSpots([
      slotOf(0, 1, "https://img/stalls/1/banner/a.webp"), slotOf(1, 2, "https://img/stalls/2/banner/b.webp"),
      slotOf(2, 3, null), slotOf(3, null, null),
    ]);
    expect(spots.map((s) => s.stallId)).toEqual([1, 2]);
    const [a, b] = spots;
    expect(a.url).toBe("https://img/stalls/1/banner/a_s.webp");
    expect(a.x).toBeCloseTo(-10.6, 2);
    expect(b.x).toBeCloseTo(10.6, 2);
    expect(a.z).toBe(0);
    expect(ROOF_BACK_Y).toBeCloseTo(3.697, 3); // khớp số đo mái trong scene.ts (y 3.3, dài D + 0.8, nghiêng 0.2)
    expect(a.y - BANNER_H / 2).toBeCloseTo(ROOF_BACK_Y - 0.08, 5);
    expect(a.rotY).toBeCloseTo(Math.PI / 2); // bên trái: mặt trước (+z) quay về +x, tức về lối đi
    expect(b.rotY).toBeCloseTo(-Math.PI / 2);
  });

  it("key đổi khi đổi ảnh hoặc đổi ô, giữ nguyên khi không đổi gì", () => {
    const k = (slot: number, url: string) => bannerSpots([slotOf(slot, 1, url)])[0].key;
    expect(k(0, "u/a.webp")).not.toBe(k(0, "u/b.webp"));
    expect(k(0, "u/a.webp")).not.toBe(k(2, "u/a.webp"));
    expect(k(0, "u/a.webp")).toBe(k(0, "u/a.webp"));
  });
});

describe("chooseBanners", () => {
  it("tối đa 8, gần nhất trước (bằng nhau thì id nhỏ trước), bỏ banner xa hơn 40 m", () => {
    const s = bannerSpots(Array.from({ length: 40 }, (_, i) => slotOf(i, i + 1, `u/${i}.webp`)));
    const ids = (keys: string[]) => keys.map((k) => s.find((x) => x.key === k)!.stallId);
    expect(ids(chooseBanners(s, 0, 0, none))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(chooseBanners(s, 0, 200, none)).toEqual([]); // sạp xa nhất ở z = 123.5
    const two = s.slice(0, 2);
    expect(chooseBanners(two, 0, 30, none)).toHaveLength(2); // √(10.6² + 30²) ≈ 31.8 m
    expect(chooseBanners(two, 0, 39, none)).toEqual([]); // ≈ 40.4 m
  });

  it("banner đang hiện được giữ tới 44 m", () => {
    const s = bannerSpots([slotOf(0, 1, "u/a.webp")]);
    const loaded = new Set([s[0].key]);
    expect(chooseBanners(s, 0, 39, loaded)).toEqual([s[0].key]); // 40.4 m: vẫn giữ
    expect(chooseBanners(s, 0, 43, loaded)).toEqual([]); // ≈ 44.3 m: bỏ
  });

  it("banner đang hiện được ưu tiên 2 m khi xếp hạng; banner đang chờ thử lại thì bỏ qua", () => {
    const s = [...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => spot(i, i)), spot(9, 9.5)];
    expect(chooseBanners(s, 0, 0, none)).toEqual(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8"]);
    expect(chooseBanners(s, 0, 0, new Set(["k9"]))).toEqual(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k9"]);
    expect(chooseBanners(s, 0, 0, none, new Set(["k1"]))).toEqual(["k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9"]);
  });
});

describe("diffBanners", () => {
  it("thêm cái mới, bỏ cái không còn cần", () => {
    expect(diffBanners(["a", "b", "c"], ["b", "d"])).toEqual({ add: ["d"], drop: ["a", "c"] });
    expect(diffBanners([], [])).toEqual({ add: [], drop: [] });
  });
});
