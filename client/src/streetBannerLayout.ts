import { STALL_SPACING } from "../../shared/config.ts";
import { stageLayout } from "../../shared/stage.ts";
import type { StreetBanner, StreetBanners } from "../../shared/settings.ts";

/**
 * Vị trí băng rôn (hàm thuần, có test). Chợ: lối đi dọc trục z, sạp hai bên x = ±8.6, mỗi hàng cách 6.5 m, sạp rộng 5.4 m
 * → giữa hai hàng có khe ~1.1 m (z = hàng × 6.5 + 3.25) để dựng cột mà không đâm vào sạp.
 */

/** Cột dựng ngay ngoài vùng đi (±6.2 m) để không ai đi xuyên qua. */
export const POLE_X = 6.45;
export const POLE_H = 7.2;
/** Băng rôn ngang lối đi: mép dưới 5.2 m — cao hơn camera đi theo (4.4 m) nên không che đường đi, nhìn thấy từ xa. */
export const STREET_W = 11.6, STREET_H = 1.6, STREET_Y = 5.2 + STREET_H / 2;
/** Băng rôn trên nóc sân khấu: đặt trên mái (mái ở ~12.98 m), ngay trên giàn trước. */
export const STAGE_W = 16, STAGE_H = 2.4;
/** Chỗ đầu chợ: ngay sau lối vào, trước hàng sạp đầu tiên (mép sạp hàng 0 ở z = −2.7). */
export const ENTRY_Z = -4;

/** Các chỗ treo ngang lối đi: đầu chợ rồi từng khe giữa hai hàng sạp. */
export function streetSpots(rows: number): number[] {
  const out = [ENTRY_Z];
  for (let r = 0; r < rows - 1; r++) out.push(r * STALL_SPACING + STALL_SPACING / 2);
  return out;
}

export interface StreetPlacement { item: StreetBanner; z: number }

/**
 * Băng rôn ngang lối đi đang hiện → chỗ treo: cái đầu ở đầu chợ, các cái sau rải đều tới khe cuối (k cái trên n chỗ:
 * chỗ round(i·(n−1)/(k−1))). Nhiều hơn số chỗ thì bỏ phần thừa.
 */
export function placeStreetBanners(cfg: StreetBanners, rows: number): StreetPlacement[] {
  const spots = streetSpots(rows);
  const items = cfg.items.filter((it) => it.enabled && it.place === "street").slice(0, spots.length);
  const k = items.length, n = spots.length;
  return items.map((item, i) => ({ item, z: spots[k === 1 ? 0 : Math.round((i * (n - 1)) / (k - 1))] }));
}

/** Băng rôn trên nóc sân khấu (cái đầu tiên đang hiện có chỗ treo "stage"), tâm và hướng (quay về phía cổng, −z). */
export function placeStageBanner(cfg: StreetBanners, rows: number, roofY: number): { item: StreetBanner; x: number; y: number; z: number } | null {
  const item = cfg.items.find((it) => it.enabled && it.place === "stage");
  if (!item) return null;
  const L = stageLayout(rows);
  // Trước mép mái (mái nhô 0.5 m trước sàn) để mái không che mép dưới khi khán giả đứng gần nhìn lên.
  return { item, x: 0, y: roofY + 0.35 + STAGE_H / 2, z: L.frontZ - 0.65 };
}
