import { describe, expect, it } from "vitest";
import { STALL_SPACING } from "../../shared/config.ts";
import { STALL_WIDTH } from "../../shared/seat.ts";
import { walkRects } from "../../shared/stage.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { StreetBanner } from "../../shared/settings.ts";
import { FOLLOW_CAM } from "./stallLayout.ts";
import { ENTRY_Z, POLE_X, STREET_H, STREET_Y, placeStageBanner, placeStreetBanners, streetSpots } from "./streetBannerLayout.ts";

const B = (id: string, place: "street" | "stage" = "street", enabled = true): StreetBanner =>
  ({ id, enabled, place, image: "", title: id, text: "", color: 0 });

describe("băng rôn ngang lối đi", () => {
  it("chỗ treo: đầu chợ + mỗi khe giữa hai hàng; cột nằm trong khe, không đâm vào sạp", () => {
    const spots = streetSpots(5);
    expect(spots).toEqual([ENTRY_Z, 3.25, 9.75, 16.25, 22.75]);
    for (let slot = 0; slot < 10; slot++) {
      const s = slotPosition(slot);
      for (const z of spots) expect(Math.abs(z - s.z)).toBeGreaterThan(STALL_WIDTH / 2);
    }
  });

  it("cột ngoài vùng đi (không ai đi xuyên qua); mép dưới cao hơn camera đi theo", () => {
    const aisle = walkRects(5)[0];
    expect(POLE_X).toBeGreaterThan(aisle.maxX);
    expect(STREET_Y - STREET_H / 2).toBeGreaterThan(FOLLOW_CAM.height + 0.5);
  });

  it("rải đều: cái đầu ở đầu chợ, cái cuối ở khe cuối; bỏ cái đang ẩn, cái treo sân khấu, cái thừa", () => {
    const z = (ids: StreetBanner[], rows = 5) => placeStreetBanners({ items: ids }, rows).map((p) => [p.item.id, p.z]);
    expect(z([B("a")])).toEqual([["a", ENTRY_Z]]);
    expect(z([B("a"), B("b")])).toEqual([["a", ENTRY_Z], ["b", 4 * STALL_SPACING - STALL_SPACING / 2]]);
    expect(z([B("a"), B("x", "street", false), B("s", "stage"), B("b"), B("c")]).map((p) => p[0])).toEqual(["a", "b", "c"]);
    expect(placeStreetBanners({ items: ["a", "b", "c", "d", "e", "f"].map((i) => B(i)) }, 3)).toHaveLength(3);
    const zs = placeStreetBanners({ items: ["a", "b", "c"].map((i) => B(i)) }, 9).map((p) => p.z);
    expect(new Set(zs).size).toBe(3);
  });
});

describe("băng rôn sân khấu", () => {
  it("chỉ cái đầu tiên đang hiện, nằm trên mái", () => {
    expect(placeStageBanner({ items: [B("a")] }, 5, 13)).toBeNull();
    const p = placeStageBanner({ items: [B("s", "stage", false), B("t", "stage"), B("u", "stage")] }, 5, 13)!;
    expect(p.item.id).toBe("t");
    expect(p.y).toBeGreaterThan(13);
  });
});
