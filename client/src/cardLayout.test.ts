import { describe, expect, it } from "vitest";
import { CATEGORIES, slotPosition, type CounterItem } from "../../shared/catalog.ts";
import { BOUNDS } from "../../shared/config.ts";
import { seatPosition } from "../../shared/seat.ts";
import { FOLLOW_CAM, LABEL_H, SEATED_LABEL_Y, heightOnSignPlane } from "./stallLayout.ts";
import { COUNTER_TOP_Y, MODEL_SCALE } from "./counterLayout.ts";
import { counterModel } from "./counterModels.ts";
import {
  CARD_GAP, CARD_PX, CARD_SIZE, MODEL_HEIGHT, atlasBytes, cardPlacements, cardSpots, cellUv, coverCrop,
} from "./cardLayout.ts";

const B = slotPosition(1); // B01: x = 8.6, z = 0
const item = (id: number, image: string | null, category: CounterItem["category"] = "phone"): CounterItem => ({ productId: id, category, image });
const BASE = "https://img/";

describe("cardPlacements", () => {
  it("chỉ món có ảnh; ô atlas liên tiếp; ảnh _s (400 px) có ghép imageBase; ngay trên mô hình, quay ra lối đi", () => {
    const cards = cardPlacements(B, [item(1, "s/1/a.webp"), item(2, null), item(3, "s/3/c.webp", "food")], BASE);
    expect(cards.map((c) => [c.index, c.cell, c.productId])).toEqual([[0, 0, 1], [2, 1, 3]]);
    expect(cards[0].url).toBe("https://img/s/1/a_s.webp");
    expect(cards[0].z).toBeCloseTo(-0.95); // cùng z với món (3 món, cách 0.95 m)
    expect(cards[1].z).toBeCloseTo(0.95);
    expect(cards[0].x).toBeCloseTo(7.5); // giữa quầy
    expect(cards[0].y - CARD_SIZE / 2).toBeCloseTo(COUNTER_TOP_Y + MODEL_HEIGHT.phone * MODEL_SCALE + CARD_GAP);
    expect(cards[1].y).toBeLessThan(cards[0].y); // đồ ăn thấp hơn điện thoại → thẻ thấp hơn
    expect(cards[0].rotY).toBeCloseTo(-Math.PI / 2);
  });

  it("thẻ ngay trên mô hình và không bao giờ che nhãn tên người bán ngồi sau quầy (nhìn từ camera đi theo)", () => {
    const seat = seatPosition(1);
    for (const { id } of CATEGORIES) {
      const [c] = cardPlacements(B, [item(1, "a.webp", id)], "");
      expect(c.y - CARD_SIZE / 2).toBeGreaterThan(COUNTER_TOP_Y + MODEL_HEIGHT[id] * MODEL_SCALE);
      // Camera đứng trong lối đi nhìn vào sạp, cách quầy tới 22 m (thẻ chỉ tải khi người chơi ≤ 18 m).
      for (let cx = -14; cx <= BOUNDS.maxX - 1; cx += 0.5) {
        const top = heightOnSignPlane(cx, FOLLOW_CAM.height, c.x, c.y + CARD_SIZE / 2, seat.x);
        expect(top).toBeLessThan(SEATED_LABEL_Y - LABEL_H / 2);
      }
    }
    // thẻ ở trên quầy (phía lối đi so với ghế), không chạm người ngồi
    expect(Math.abs(cardPlacements(B, [item(1, "a.webp")], "")[0].x)).toBeLessThan(Math.abs(seatPosition(1).x) - 0.6);
  });
});

describe("MODEL_HEIGHT", () => {
  it("khớp chiều cao mô hình trong counterModels.ts (±1 cm)", () => {
    for (const { id } of CATEGORIES) expect(MODEL_HEIGHT[id]).toBeCloseTo(counterModel(id).boundingBox!.max.y, 2);
  });
});

describe("cardSpots", () => {
  const slot = (i: number, counter: CounterItem[] | null) => ({ ...slotPosition(i), stall: counter ? { id: i + 1, counter } : null });

  it("một spot cho mỗi sạp có ít nhất một ảnh; điểm đại diện là giữa quầy", () => {
    const spots = cardSpots([slot(0, [item(1, "a.webp")]), slot(1, [item(2, null)]), slot(2, null), slot(3, [])], BASE);
    expect(spots.map((s) => [s.stallId, s.cells])).toEqual([[1, 1]]);
    expect(spots[0].x).toBeCloseTo(-7.5);
  });

  it("key đổi khi đổi ảnh, đổi thứ tự món hoặc đổi ô; giữ nguyên khi không đổi gì", () => {
    const k = (i: number, c: CounterItem[]) => cardSpots([slot(i, c)], BASE)[0].key;
    const base = [item(1, "a.webp"), item(2, "b.webp")];
    expect(k(0, base)).toBe(k(0, [item(1, "a.webp"), item(2, "b.webp")]));
    expect(k(0, base)).not.toBe(k(0, [item(1, "a.webp"), item(2, "b2.webp")]));
    expect(k(0, base)).not.toBe(k(0, [item(2, "b.webp"), item(1, "a.webp")]));
    const moved = cardSpots([{ ...slotPosition(2), stall: { id: 1, counter: base } }], BASE)[0].key; // cùng sạp, ô khác
    expect(k(0, base)).not.toBe(moved);
  });
});

describe("atlas", () => {
  it("ô xếp một hàng ngang; cắt giữa ảnh thành hình vuông", () => {
    expect(cellUv(0, 1)).toEqual([0, 1]);
    expect(cellUv(2, 5)).toEqual([0.4, 0.6]);
    expect(coverCrop(400, 300)).toEqual([50, 0, 300]);
    expect(coverCrop(300, 400)).toEqual([0, 50, 300]);
  });
  it("bộ nhớ: 5 ô 128 px ≈ 437 KB (có mipmap); 6 sạp ≈ 2.6 MB", () => {
    expect(CARD_PX).toBe(128);
    expect(atlasBytes(5)).toBe(436907);
    expect((6 * atlasBytes(5)) / 1024 / 1024).toBeCloseTo(2.5, 0);
  });
});
