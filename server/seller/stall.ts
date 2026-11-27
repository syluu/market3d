import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { BannerStatus, MenuEdit, SellerView } from "../../shared/seller.ts";
import { NotFoundError } from "../admin/errors.ts";
import type { ImageStore } from "../imageStore.ts";
import { bannerView } from "./banner.ts";
import { editImageList, toSellerProduct, type ProductRow } from "./products.ts";

interface StallRow {
  id: number; slot: number; name: string; awning_color: number; version: number;
  menu_paths: string[]; banner_status: BannerStatus; banner_reject_reason: string | null;
  banner_path: string | null; banner_pending_path: string | null;
}

/** GET /api/seller/stall: sạp, sản phẩm (theo thứ tự), ảnh menu, banner (bản chờ duyệt có link xem trước nếu có Storage). */
export async function getSellerView(sql: Sql, stallId: number, uploads: boolean, images: ImageStore | null = null): Promise<SellerView> {
  const [s] = await sql<StallRow[]>`
    select id, slot, name, awning_color, version, menu_paths, banner_status, banner_reject_reason,
      banner_path, banner_pending_path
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
    banner: await bannerView(s, images),
    uploads,
  };
}

/** Đổi thứ tự (paths: hoán vị của danh sách hiện có) hoặc bớt ảnh menu (remove). Ảnh mới chỉ vào qua confirmUpload. */
export async function setMenu(sql: Sql, stallId: number, edit: MenuEdit): Promise<{ menuPaths: string[]; removed: string[] }> {
  return sql.begin(async (tx) => {
    const [s] = await tx<{ menu_paths: string[] }[]>`
      select menu_paths from stalls where id = ${stallId} and deleted_at is null for update`;
    if (!s) throw new NotFoundError("Không có sạp");
    const { next, removed } = editImageList(s.menu_paths, edit);
    await tx`update stalls set menu_paths = ${next}::text[], version = version + 1 where id = ${stallId}`;
    return { menuPaths: next, removed };
  });
}
