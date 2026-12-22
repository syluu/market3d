import type { NextFunction, Request, Response, Router } from "express";
import type { AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { parseId } from "../validate.ts";
import { handle } from "./handle.ts";
import {
  approveBanner, cancelPendingBanner, dropBannerFiles, listPendingBanners, rejectBanner, removeBanner,
} from "../seller/banner.ts";
import { parseBannerDecision, parseBannerReject } from "../seller/validate.ts";

export interface BannerDeps {
  sql: Sql;
  catalog: CatalogStore;
  /** null = chưa có SUPABASE_SERVICE_ROLE_KEY */
  images: ImageStore | null;
}

const stallOf = (req: Request) => (req as AuthedRequest).user.stallId!;
/** Người bán đang thao tác: hàm banner kiểm tra lại họ vẫn là người bán của sạp (admin có thể vừa đổi). */
/** Quản lý hộ: thao tác như chủ sạp hiện tại (banner kiểm người bán chưa đổi bằng seller_id). */
const userOf = (req: Request) => {
  const u = (req as AuthedRequest).user;
  return u.managing ? u.managing.sellerId ?? "" : u.id;
};

/**
 * Gắn vào router /api/seller (đã có auth, requireStall, giới hạn ghi, express.json).
 * Gửi banner đi qua /api/uploads (seller.ts).
 */
export function sellerBannerRoutes(r: Router, d: BannerDeps): void {
  // Hủy bản chờ duyệt, hoặc ẩn thông báo bị từ chối. Catalog công khai không đổi.
  r.delete("/banner/pending", handle(async (req, res) => {
    res.json({ banner: await cancelPendingBanner(d.sql, d.images, stallOf(req), userOf(req)) });
  }));

  // Gỡ banner đang hiện: nạp lại catalog trước, xóa file sau.
  r.delete("/banner", handle(async (req, res) => {
    const { banner, removed } = await removeBanner(d.sql, d.images, stallOf(req), userOf(req));
    if (removed) {
      await d.catalog.reload();
      await dropBannerFiles(d.images, PUBLIC_BUCKET, [removed]);
    }
    res.json({ banner });
  }));
}

/** Gắn vào router /api/admin (đã có auth + requireStaff — admin và cộng tác viên — + express.json). */
export function adminBannerRoutes(r: Router, d: BannerDeps & { imageBase: string }): void {
  const needImages = (_req: Request, res: Response, next: NextFunction) => {
    if (!d.images) { res.status(503).json({ error: "Server chưa bật Storage (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
    next();
  };

  r.get("/banners", needImages, handle(async (_req, res) => {
    res.json({ banners: await listPendingBanners(d.sql, d.images!, d.imageBase) });
  }));

  r.post("/banners/:stallId/approve", needImages, handle(async (req, res) => {
    const id = parseId(String(req.params.stallId));
    const { replaced } = await approveBanner(d.sql, d.images!, id, parseBannerDecision(req.body));
    await d.catalog.reload(); // version tăng → room báo mọi người tải lại catalog
    await dropBannerFiles(d.images, PUBLIC_BUCKET, [replaced]);
    res.status(204).end();
  }));

  r.post("/banners/:stallId/reject", needImages, handle(async (req, res) => {
    const id = parseId(String(req.params.stallId));
    const { reason, ...sub } = parseBannerReject(req.body);
    await rejectBanner(d.sql, d.images!, id, sub, reason);
    res.status(204).end();
  }));
}
