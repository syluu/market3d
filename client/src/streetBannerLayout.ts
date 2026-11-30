import { STALL_OFFSET_X, STALL_SPACING } from "../../shared/config.ts";
import { STAGE_PLAZA_HALF_W, stageLayout } from "../../shared/stage.ts";
import { BANNER_SLOTS, type BannerSlot, type StreetBanner, type StreetBanners } from "../../shared/settings.ts";
import { BANNER_H as STALL_BANNER_H, BANNER_Y as STALL_BANNER_Y } from "./bannerLayout.ts";
import { ROOF_BACK_Y, ROOF_FRONT_Y, ROOF_REACH } from "./stallLayout.ts";

/**
 * Vị trí 5 băng rôn (hàm thuần, có test). Toạ độ chợ: lối đi dọc z, dãy A ở x < 0, dãy B ở x > 0, hàng sạp cách 6.5 m;
 * sân khấu ở cuối chợ quay về −z (về phía cổng).
 */

/** Tâm, cỡ và hướng một tấm băng rôn. rotY: góc quay quanh trục đứng của mặt phẳng (mặt trước ban đầu quay về +z). */
export interface BannerPlacement {
  slot: BannerSlot;
  item: StreetBanner;
  x: number; y: number; z: number;
  w: number; h: number;
  rotY: number;
  /** Chân đỡ: điểm chân (x, z) và độ cao mặt đỡ (mái sạp / mái sân khấu); không có = treo trên cột sẵn có (cột cờ). */
  legs: { x: number; z: number; fromY: number }[];
}

/** Trên nóc sân khấu: tấm lớn đứng trên mép trước mái. */
export const STAGE_W = 16, STAGE_H = 2.4;
/** Hai bên sân trước: treo trên hàng cột cờ (x = ±16.3, z = đầu sân + 2.5 / 7.5 / 12.5), ngay phía trong cột. */
export const PLAZA_W = 9.6, PLAZA_H = 2.8, PLAZA_X = STAGE_PLAZA_HALF_W + 1.0, PLAZA_Y = 5.0;
/** Trên nóc dãy sạp: dài qua 3 sạp, mép dưới cao hơn đỉnh banner của sạp (để banner sạp không che). */
export const ROW_H = 1.8, ROW_X = 7.5, ROW_MAX_W = 3 * STALL_SPACING;
export const ROW_BOTTOM = STALL_BANNER_Y + STALL_BANNER_H / 2 + 0.6;

/** Độ cao mái sạp ở khoảng cách |x| tới giữa lối đi (mái dốc từ mép trước lên mép sau). */
export function stallRoofY(absX: number): number {
  const t = (absX - (STALL_OFFSET_X - ROOF_REACH)) / (2 * ROOF_REACH);
  return ROOF_FRONT_Y + Math.min(1, Math.max(0, t)) * (ROOF_BACK_Y - ROOF_FRONT_Y);
}

/** Đoạn dãy sạp được kéo băng rôn: giữa chợ, dài tối đa 3 sạp, hai đầu ở khe giữa hai sạp. */
export function rowSpan(rows: number): { z: number; w: number } {
  const w = Math.min(ROW_MAX_W, Math.max(1, rows - 1) * STALL_SPACING);
  return { z: ((rows - 1) * STALL_SPACING) / 2, w };
}

export function bannerPlacements(cfg: StreetBanners, rows: number, stageRoofY: number): BannerPlacement[] {
  const L = stageLayout(rows);
  const out: BannerPlacement[] = [];
  for (const { id: slot } of BANNER_SLOTS) {
    const item = cfg[slot];
    if (!item?.enabled) continue;
    if (slot === "stage") {
      // Trước mép mái (mái nhô 0.5 m trước sàn) để mái không che mép dưới khi khán giả đứng gần nhìn lên.
      const z = L.frontZ - 0.65, y = stageRoofY + 0.35 + STAGE_H / 2;
      out.push({ slot, item, x: 0, y, z, w: STAGE_W, h: STAGE_H, rotY: Math.PI,
        legs: [-1, 1].map((s) => ({ x: s * STAGE_W * 0.35, z: z + 0.25, fromY: stageRoofY })) });
    } else if (slot === "plazaLeft" || slot === "plazaRight") {
      const s = slot === "plazaLeft" ? 1 : -1; // bên trái khi nhìn về sân khấu là x > 0
      out.push({ slot, item, x: s * PLAZA_X, y: PLAZA_Y, z: L.z0 + 7.5, w: PLAZA_W, h: PLAZA_H, rotY: -s * Math.PI / 2, legs: [] });
    } else {
      const s = slot === "rowB" ? 1 : -1;
      const span = rowSpan(rows);
      const legs: BannerPlacement["legs"] = [];
      // Chân đứng trên mái ở giữa mỗi sạp nằm trong đoạn (không đặt ở khe giữa hai sạp — ở đó không có mái).
      for (let r = 0; r < rows; r++) {
        const z = r * STALL_SPACING;
        if (Math.abs(z - span.z) <= span.w / 2 - 0.5) legs.push({ x: s * ROW_X, z, fromY: stallRoofY(ROW_X) });
      }
      out.push({ slot, item, x: s * ROW_X, y: ROW_BOTTOM + ROW_H / 2, z: span.z, w: span.w, h: ROW_H, rotY: -s * Math.PI / 2, legs });
    }
  }
  return out;
}
