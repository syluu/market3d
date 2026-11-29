import { BANNER_RATIO, thumbPath } from "../../shared/seller.ts";
import { faceAisle, type SlotLike } from "./counterLayout.ts";
import { SIGN_BOARD, SIGN_Y, signX } from "./stallLayout.ts";

/**
 * Vị trí banner và luật chọn banner nào được tải. Hàm thuần (không three, không DOM) để test được.
 * Banner là tấm bảng dựng ngay trên biển tên sạp (cùng mặt phẳng, sát mép trên tấm nền biển), quay ra lối đi.
 */

/** Rộng bằng tấm nền biển tên sạp (SIGN_BOARD.w = 4.4 m, kể cả viền); cao theo tỉ lệ 2:1 của ảnh banner (BANNER_RATIO). */
export const BANNER_W = SIGN_BOARD.w;
export const BANNER_H = BANNER_W / BANNER_RATIO;
/** Mép trên tấm nền biển tên (stallLayout.ts). */
export const SIGN_BOARD_TOP = SIGN_Y + SIGN_BOARD.h / 2;
/** Tâm banner: mép dưới cao hơn mép trên tấm nền biển 3 cm → như dựng trên nóc biển. */
export const BANNER_Y = SIGN_BOARD_TOP + 0.03 + BANNER_H / 2;
/** Mặt banner sau mặt chữ biển 1 cm (về phía trong sạp): cùng mặt phẳng nhìn từ lối đi, không z-fighting. */
const BANNER_INSET = 0.01;

export interface ChooseOptions {
  /** Banner mới chỉ được tải khi cách người chơi ≤ radius (m). */
  radius: number;
  /** Banner đang hiện được giữ tới keepRadius (m), để đi qua lại ở ranh giới không tải đi tải lại. */
  keepRadius: number;
  /** Số banner tối đa (cả đang tải). */
  max: number;
  /** Banner đang hiện được trừ chừng này mét khi xếp hạng. */
  bonus: number;
}
export const BANNER_CHOOSE: ChooseOptions = { radius: 40, keepRadius: 44, max: 8, bonus: 2 };

export interface BannerSpot {
  /** Đổi khi sạp đổi ô hoặc đổi ảnh → manager gỡ bản cũ, tải bản mới. */
  key: string;
  stallId: number;
  /** URL bản _s (400×200). */
  url: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface BannerSlot extends SlotLike {
  slot: number;
  stall: { id: number; bannerUrl: string | null } | null;
}

/** Một BannerSpot cho mỗi ô có sạp đang có banner đã duyệt. */
export function bannerSpots(slots: readonly BannerSlot[]): BannerSpot[] {
  const out: BannerSpot[] = [];
  for (const s of slots) {
    const url = s.stall?.bannerUrl;
    if (!s.stall || !url) continue;
    out.push({
      key: `${s.stall.id}@${s.slot}|${url}`,
      stallId: s.stall.id,
      url: thumbPath(url),
      x: signX(s) + s.side * BANNER_INSET,
      y: BANNER_Y,
      z: s.z,
      rotY: faceAisle(s),
    });
  }
  return out;
}

/**
 * Các key nên được hiện, gần nhất trước. Banner mới: ≤ radius. Banner đang hiện (`loaded`): ≤ keepRadius
 * và được ưu tiên `bonus` mét. Bỏ qua `blocked` (vừa tải lỗi, đang chờ thử lại).
 */
export function chooseBanners(
  spots: readonly Pick<BannerSpot, "key" | "stallId" | "x" | "z">[], px: number, pz: number,
  loaded: ReadonlySet<string>, blocked: ReadonlySet<string> = new Set(), o: ChooseOptions = BANNER_CHOOSE,
): string[] {
  const ranked: { key: string; score: number; id: number }[] = [];
  for (const s of spots) {
    if (blocked.has(s.key)) continue;
    const d = Math.hypot(s.x - px, s.z - pz);
    const has = loaded.has(s.key);
    if (d > (has ? o.keepRadius : o.radius)) continue;
    ranked.push({ key: s.key, score: d - (has ? o.bonus : 0), id: s.stallId });
  }
  ranked.sort((a, b) => a.score - b.score || a.id - b.id);
  return ranked.slice(0, o.max).map((r) => r.key);
}

export function diffBanners(current: Iterable<string>, wanted: readonly string[]): { add: string[]; drop: string[] } {
  const cur = new Set(current);
  const want = new Set(wanted);
  return { add: wanted.filter((k) => !cur.has(k)), drop: [...cur].filter((k) => !want.has(k)) };
}
