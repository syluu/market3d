import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { BannerStatus, SellerView } from "../../shared/seller.ts";
import { NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { toSellerProduct, type ProductRow } from "./products.ts";

interface StallRow {
  id: number; slot: number; name: string; awning_color: number; version: number;
  menu_paths: string[]; banner_status: BannerStatus; banner_reject_reason: string | null;
}

/** GET /api/seller/stall: sạp, sản phẩm (theo thứ tự), ảnh menu, trạng thái banner. */
export async function getSellerView(sql: Sql, stallId: number, uploads: boolean): Promise<SellerView> {
  const [s] = await sql<StallRow[]>`
    select id, slot, name, awning_color, version, menu_paths, banner_status, banner_reject_reason
    from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  const rows = await sql<ProductRow[]>`
    select * from products where stall_id = ${stallId} and deleted_at is null order by sort_order, id`;
  return {
    stall: {
      id: s.id, slot: s.slot, code: slotPosition(s.slot).code, name: s.name, awningColor: s.awning_color,
      version: s.version, menuPaths: s.menu_paths, bannerStatus: s.banner_status, bannerRejectReason: s.banner_reject_reason,
    },
    products: rows.map(toSellerProduct),
    uploads,
  };
}

/** Thứ tự mới hoặc bớt ảnh menu (ảnh mới chỉ vào qua confirmUpload). Trả kèm ảnh bị bỏ để xóa file. */
export async function setMenu(sql: Sql, stallId: number, paths: string[]): Promise<{ menuPaths: string[]; removed: string[] }> {
  return sql.begin(async (tx) => {
    const [s] = await tx<{ menu_paths: string[] }[]>`
      select menu_paths from stalls where id = ${stallId} and deleted_at is null for update`;
    if (!s) throw new NotFoundError("Không có sạp");
    if (paths.some((p) => !s.menu_paths.includes(p))) {
      throw new ValidationError("Danh sách ảnh menu có ảnh không thuộc sạp. Tải lại trang rồi thử lại.");
    }
    await tx`update stalls set menu_paths = ${paths}::text[], version = version + 1 where id = ${stallId}`;
    return { menuPaths: paths, removed: s.menu_paths.filter((p) => !paths.includes(p)) };
  });
}
