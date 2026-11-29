import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { SIGN_BOARD, signX } from "./stallLayout.ts";
import { BANNER_H, BANNER_W, SIGN_BOARD_TOP, bannerSpots, chooseBanners, diffBanners, type BannerSpot } from "./bannerLayout.ts";

const slotOf = (slot: number, id: number | null, url: string | null) =>
  ({ ...slotPosition(slot), stall: id === null ? null : { id, bannerUrl: url } });
const spot = (id: number, d: number): BannerSpot => ({ key: `k${id}`, stallId: id, url: "", x: d, y: 0, z: 0, rotY: 0 });
const none = new Set<string>();

describe("bannerSpots", () => {
  it("chỉ sạp có bannerUrl; dựng ngay trên biển tên (cùng mặt, sau mặt chữ 1 cm), quay ra lối đi; dùng ảnh _s", () => {
    const spots = bannerSpots([
      slotOf(0, 1, "https://img/stalls/1/banner/a.webp"), slotOf(1, 2, "https://img/stalls/2/banner/b.webp"),
      slotOf(2, 3, null), slotOf(3, null, null),
    ]);
    expect(spots.map((s) => s.stallId)).toEqual([1, 2]);
    const [a, b] = spots;
    expect(a.url).toBe("https://img/stalls/1/banner/a_s.webp");
    const sa = slotOf(0, 1, null), sb = slotOf(1, 2, null);
    expect(a.x).toBeCloseTo(signX(sa) - 0.01, 5); // bên trái (side −1): về phía trong sạp là x âm
    expect(b.x).toBeCloseTo(signX(sb) + 0.01, 5);
    expect(Math.abs(a.x)).toBeLessThan(Math.abs(sa.x)); // trước tâm sạp (phía lối đi), không phải sau mái
    expect(a.z).toBe(0);
    expect(a.y - BANNER_H / 2).toBeCloseTo(SIGN_BOARD_TOP + 0.03, 5); // mép dưới banner ngay trên mép trên biển
    expect(BANNER_W).toBe(SIGN_BOARD.w); // rộng bằng biển tên
    expect(BANNER_W / BANNER_H).toBe(2); // tỉ lệ ảnh banner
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
    const at = (d: number) => Math.sqrt(d * d - two[0].x * two[0].x); // đứng giữa lối đi, cách banner d m
    expect(chooseBanners(two, 0, at(39.5), none)).toHaveLength(2);
    expect(chooseBanners(two, 0, at(40.5), none)).toEqual([]);
  });

  it("banner đang hiện được giữ tới 44 m", () => {
    const s = bannerSpots([slotOf(0, 1, "u/a.webp")]);
    const loaded = new Set([s[0].key]);
    const at = (d: number) => Math.sqrt(d * d - s[0].x * s[0].x);
    expect(chooseBanners(s, 0, at(40.5), loaded)).toEqual([s[0].key]); // > 40 m: vẫn giữ
    expect(chooseBanners(s, 0, at(44.5), loaded)).toEqual([]); // > 44 m: bỏ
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
