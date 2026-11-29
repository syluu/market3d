import { describe, expect, it } from "vitest";
import { sanitizeLook } from "../../shared/config.ts";
import { AWAY_SUFFIX, SELLER_SUFFIX, fallbackLook, planKey, seatPlan, sellerLabel } from "./sellerSeats.ts";

const LOOK = { hairStyle: 1, hairColor: 2, skin: 3, topType: 0, topColor: 4, pattern: 0, patternColor: 5, bottomType: 1, bottomColor: 6, shoeColor: 2, bag: 0, eyes: 0, blush: 0, mouth: 0, accessory: 0 };
const stalls = [
  { id: 1, slot: 0, seller: { name: "Chị Ba", look: LOOK } },
  { id: 2, slot: 1, seller: { name: "Anh Tư", look: null } },
  { id: 3, slot: 2, seller: null },
  { id: 4, slot: 3, seller: { name: "Cô Năm", look: LOOK } },
];

describe("seatPlan", () => {
  it("vắng → người ngồi tĩnh (vắng); đang dạo → bảng; đang ngồi ngoài tầm nhìn → người ngồi tĩnh; trong tầm nhìn → không vẽ gì", () => {
    const pres: Record<number, number> = { 2: 1, 4: 2 };
    const plan = seatPlan({ stalls, presence: (id) => pres[id] ?? 0, seatedInView: new Set() });
    expect(plan.dolls.map((d) => [d.stallId, d.away])).toEqual([[1, true], [4, false]]);
    expect(plan.signs.map((s) => s.stallId)).toEqual([2]);
    expect(plan.dolls[0].look).toEqual(LOOK);

    const inView = seatPlan({ stalls, presence: (id) => pres[id] ?? 0, seatedInView: new Set([4]) });
    expect(inView.dolls.map((d) => d.stallId)).toEqual([1]);
  });

  it("đang mở trang /seller (3) → người ngồi tĩnh không có (vắng), kể cả khi người thật từng ngồi trong tầm nhìn", () => {
    const plan = seatPlan({ stalls, presence: (id) => (id === 1 ? 3 : 0), seatedInView: new Set([1]) });
    expect(plan.dolls.map((d) => [d.stallId, d.away])).toEqual([[1, false], [2, true], [4, true]]);
    expect(plan.signs).toEqual([]);
  });

  it("sạp không có người bán thì không có gì; planKey đổi khi kế hoạch đổi", () => {
    const a = seatPlan({ stalls, presence: () => 0, seatedInView: new Set() });
    const b = seatPlan({ stalls, presence: (id) => (id === 1 ? 1 : 0), seatedInView: new Set() });
    expect(a.dolls.some((d) => d.stallId === 3)).toBe(false);
    expect(planKey(a)).not.toBe(planKey(b));
    expect(planKey(a)).toBe(planKey(seatPlan({ stalls, presence: () => 0, seatedInView: new Set() })));
  });

  it("fallbackLook: hợp lệ và cố định theo id sạp", () => {
    expect(sanitizeLook(fallbackLook(7))).toEqual(fallbackLook(7));
    expect(fallbackLook(7)).toEqual(fallbackLook(7));
    expect(fallbackLook(7)).not.toEqual(fallbackLook(8));
    expect(SELLER_SUFFIX).toBe(" · Chủ sạp");
    expect(AWAY_SUFFIX).toBe(" (vắng)");
  });
});

describe("sellerLabel", () => {
  it("người bán đang ngồi trong sạp: tên kèm '· Chủ sạp'", () => {
    expect(sellerLabel("Chị Ba", true, true)).toBe("Chị Ba · Chủ sạp");
  });
  it("người bán đi dạo ngoài sạp: chỉ tên, như mọi người", () => {
    expect(sellerLabel("Chị Ba", true, false)).toBe("Chị Ba");
  });
  it("người không có sạp: luôn chỉ tên", () => {
    expect(sellerLabel("Khách", false, false)).toBe("Khách");
    expect(sellerLabel("Khách", false, true)).toBe("Khách");
  });
});
