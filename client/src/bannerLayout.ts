import { thumbPath } from "../../shared/seller.ts";
import { STALL_D, faceAisle, type SlotLike } from "./counterLayout.ts";

/**
 * Vị trí banner và luật chọn banner nào được tải. Hàm thuần (không three, không DOM) để test được.
 * Banner là tấm bảng dựng ở vách sau sạp, nhô lên trên mép sau mái, quay ra lối đi.
 */

export const BANNER_W = 2.8;
export const BANNER_H = 1.4;
/** Mái trong scene.ts: tâm y = 3.3, dài STALL_D + 0.8 theo x, nghiêng 0.2 rad, cao dần về phía sau. */
const ROOF_Y = 3.3;
const ROOF_HALF = (STALL_D + 0.8) / 2;
const ROOF_TILT = 0.2;
/** Độ cao mép sau mái (≈ 3.70). */
export const ROOF_BACK_Y = ROOF_Y + ROOF_HALF * Math.sin(ROOF_TILT);
/** Khoảng cách theo x từ tâm sạp tới tấm bảng: sau mép sau mái 4 cm (≈ 2.0 m). */
export const BANNER_BACK = ROOF_HALF * Math.cos(ROOF_TILT) + 0.04;
/** Tâm tấm bảng: mép dưới thấp hơn mép mái 8 cm → nhìn từ lối đi như dựng lên từ sau mái. */
export const BANNER_Y = ROOF_BACK_Y - 0.08 + BANNER_H / 2;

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
      x: s.x + s.side * BANNER_BACK,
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
  spots: readonly BannerSpot[], px: number, pz: number,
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
