import type { CategoryId, CounterItem } from "../../shared/catalog.ts";
import { thumbPath } from "../../shared/seller.ts";
import type { ChooseOptions } from "./bannerLayout.ts";
import { COUNTER_TOP_Y, MODEL_SCALE, counterPlacements, faceAisle, pickAnchor, type SlotLike } from "./counterLayout.ts";

/**
 * Thẻ ảnh sản phẩm lơ lửng trên đồ bày ở quầy. Hàm thuần (không three, không DOM) để test được:
 * vị trí thẻ, ô trong atlas của sạp, sạp nào được tải ảnh. counterCards.ts lo tải ảnh, vẽ atlas và mesh.
 */

/** Cạnh thẻ vuông (m): nhỏ để không che người bán ngồi sau quầy. */
export const CARD_SIZE = 0.34;
/** Khe giữa đỉnh mô hình và mép dưới thẻ (m). */
export const CARD_GAP = 0.06;
/** Thẻ ngả ra sau một chút (rad) để camera nhìn từ trên cao thấy gần như chính diện. */
export const CARD_TILT = 0.25;
/** Mỗi thẻ một ô CARD_PX × CARD_PX trong atlas của sạp (ảnh 400 px thu nhỏ). */
export const CARD_PX = 128;

/** Chiều cao mô hình (m, trước khi phóng MODEL_SCALE) theo loại — khớp counterModels.ts (có test). */
export const MODEL_HEIGHT: Record<CategoryId, number> = {
  phone: 0.32, headphones: 0.22, laptop: 0.27, food: 0.14, drink: 0.33, toy: 0.28, clothing: 0.37, other: 0.27,
  accessory: 0.19, shoes: 0.13, bag: 0.29, cosmetics: 0.18, book: 0.27, household: 0.18, cake: 0.19, fruit: 0.16,
  flower: 0.34, service: 0.21, ticket: 0.21,
};

/** Sạp được tải thẻ: ≤ 15 m (giữ tới 18 m), tối đa 6 sạp gần nhất. Mỗi sạp một mesh + một texture. */
export const CARD_CHOOSE: ChooseOptions = { radius: 15, keepRadius: 18, max: 6, bonus: 2 };

export interface CardPlacement {
  /** Vị trí món (0…COUNTER_MAX−1: quầy trước rồi kệ sau) và ô trong atlas (0…cells−1). */
  index: number;
  cell: number;
  productId: number;
  url: string;
  /** Tâm thẻ. */
  x: number; y: number; z: number;
  rotY: number;
}

export interface CardSpot {
  /** Đổi khi sạp đổi ô, đổi món trên quầy hoặc đổi ảnh → manager gỡ bản cũ, tải bản mới. */
  key: string;
  stallId: number;
  /** Điểm đại diện (giữa quầy) để chọn theo khoảng cách. */
  x: number; z: number;
  /** Số ô trong atlas = số thẻ. */
  cells: number;
  cards: CardPlacement[];
}

export interface CardSlot extends SlotLike {
  slot: number;
  stall: { id: number; counter: readonly CounterItem[] } | null;
}

/** Thẻ của một sạp: chỉ món có ảnh; thẻ ngay trên mô hình của món đó, quay ra lối đi. */
export function cardPlacements(s: SlotLike, counter: readonly CounterItem[], imageBase: string): CardPlacement[] {
  const out: CardPlacement[] = [];
  for (const p of counterPlacements(s, counter)) {
    const image = counter[p.index].image;
    if (!image) continue;
    out.push({
      index: p.index, cell: out.length, productId: p.productId, url: thumbPath(imageBase + image),
      // Trên đỉnh mô hình, dù món ở quầy trước hay kệ sau (p.p[1] = mặt quầy / mặt kệ).
      x: p.p[0], y: p.p[1] + MODEL_HEIGHT[p.category] * MODEL_SCALE + CARD_GAP + CARD_SIZE / 2, z: p.p[2],
      rotY: faceAisle(s),
    });
  }
  return out;
}

/** Một CardSpot cho mỗi sạp có ít nhất một món trên quầy có ảnh. */
export function cardSpots(slots: readonly CardSlot[], imageBase: string): CardSpot[] {
  const out: CardSpot[] = [];
  for (const s of slots) {
    if (!s.stall) continue;
    const cards = cardPlacements(s, s.stall.counter, imageBase);
    if (!cards.length) continue;
    const a = pickAnchor(s);
    out.push({
      key: `${s.stall.id}@${s.slot}|${cards.map((c) => `${c.index}:${c.url}`).join(",")}`,
      stallId: s.stall.id, x: a.x, z: a.z, cells: cards.length, cards,
    });
  }
  return out;
}

/** Ô `cell` trong atlas `cells` ô xếp một hàng ngang: [u0, u1] (v luôn 0…1). */
export function cellUv(cell: number, cells: number): [number, number] {
  return [cell / cells, (cell + 1) / cells];
}

/** Cắt giữa ảnh w × h thành hình vuông (kiểu object-fit: cover): vùng nguồn [sx, sy, cạnh]. */
export function coverCrop(w: number, h: number): [number, number, number] {
  const side = Math.min(w, h);
  return [(w - side) / 2, (h - side) / 2, side];
}

/** Bộ nhớ GPU ước tính (byte) của một atlas `cells` ô: RGBA 8 bit + mipmap (×4/3). */
export const atlasBytes = (cells: number) => Math.ceil(cells * CARD_PX * CARD_PX * 4 * (4 / 3));
