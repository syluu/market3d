import express, { type Application, type NextFunction, type Request, type Response, type Router } from "express";
import { requireStall, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { parseId } from "../validate.ts";
import { handle } from "./handle.ts";
import { invalidateStockCache } from "../orders/payment.ts";
import { createProduct, deleteProduct, reorderProducts, updateProduct } from "../seller/products.ts";
import { getSellerView, setMenu } from "../seller/stall.ts";
import { confirmUpload, createUpload } from "../seller/uploads.ts";
import { withThumbs } from "../seller/paths.ts";
import {
  parseIdList, parseMenuEdit, parseProductInput, parseUploadConfirmRequest, parseUploadRequest,
} from "../seller/validate.ts";
import { confirmBanner, createBannerUpload } from "../seller/banner.ts";
import { sellerBannerRoutes } from "./banners.ts";
import { sellerPing } from "../world.ts";
import { actingSellerId, manageStall } from "../seller/manage.ts";
import { listOrders, ordersCsv } from "../orders/reports.ts";
import { parseListQuery } from "../orders/validate.ts";
import { vnToday } from "../../shared/orders.ts";

export interface SellerDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** null = chưa có SUPABASE_SERVICE_ROLE_KEY → /api/uploads trả 503, sản phẩm vẫn sửa được. */
  images: ImageStore | null;
  /**
   * Test truyền giới hạn riêng. Mặc định mỗi người: 30 lần xin vé upload/phút, 60 thao tác ghi/phút,
   * 10 lần ping presence/phút (trang /seller ping 2 lần/phút, không tính vào giới hạn ghi).
   */
  limits?: { uploads: RateLimiter; writes: RateLimiter; presence?: RateLimiter };
}

const stallOf = (req: Request) => (req as AuthedRequest).user.stallId!;

/** Gắn /api/seller/* và /api/uploads/*. Trả về router /api/seller để bước sau gắn thêm route vào. */
export function sellerApiRoutes(app: Application, d: SellerDeps): Router {
  const writes = rateLimit(d.limits?.writes ?? new RateLimiter(60));
  const uploads = rateLimit(d.limits?.uploads ?? new RateLimiter(30));
  const pings = rateLimit(d.limits?.presence ?? new RateLimiter(10));
  const manage = manageStall(d.sql);

  /** Ghi xong thì nạp lại catalog trước khi trả lời: đồ trên quầy và version của sạp đổi ngay. */
  // Sản phẩm đổi (kể cả tồn kho) → nạp lại catalog và bỏ memo tồn kho để người mua thấy ngay.
  const changed = () => { invalidateStockCache(); return d.catalog.reload(); };

  /** Xóa file sau khi DB đã ghi xong. Lỗi chỉ ghi log (job dọn ảnh mồ côi sẽ xóa sau). */
  const dropFiles = async (paths: string[]) => {
    if (!d.images || paths.length === 0) return;
    try { await d.images.remove(PUBLIC_BUCKET, withThumbs(paths)); }
    catch (e) { console.warn("[seller] Không xóa được ảnh:", (e as Error).message); }
  };

  // ---- /api/seller ----
  const r = express.Router();
  r.use(
    d.auth.required, manage, requireStall,
    (req: Request, res: Response, next: NextFunction) => {
      if (req.method === "GET" || req.path === "/presence") next(); else writes(req, res, next);
    },
    express.json({ limit: "16kb" }),
  );

  // Trang /seller đang mở và đang hiện: người bán được coi là online (presence 3) tới SELLER_ONLINE_TTL_MS sau lần cuối.
  r.post("/presence", pings, (req, res) => {
    // Quản lý hộ không làm sạp thành "người bán đang online".
    if (!(req as AuthedRequest).user.managing) sellerPing(stallOf(req), (req as AuthedRequest).user.id);
    res.status(204).end();
  });

  // CSV đơn của sạp mình, cùng bộ lọc với danh sách (trạng thái, ngày đặt, từ khóa); chỉ đơn từ lúc nhận sạp.
  r.get("/orders.csv", handle(async (req, res) => {
    const f = parseListQuery(req.query as Record<string, unknown>, false);
    const orders = await listOrders(d.sql, { ...f, stallId: stallOf(req), limit: 5000 });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="don-hang-sap-${vnToday()}.csv"`);
    res.send(ordersCsv(orders));
  }));

  r.get("/stall", handle(async (req, res) => {
    res.json(await getSellerView(d.sql, stallOf(req), d.images !== null, d.images));
  }));

  r.post("/products", handle(async (req, res) => {
    const input = parseProductInput(req.body, "create");
    const p = await createProduct(d.sql, stallOf(req), { ...input, name: input.name!, price: input.price!, category: input.category! });
    await changed();
    res.status(201).json(p);
  }));

  r.put("/products/order", handle(async (req, res) => {
    await reorderProducts(d.sql, stallOf(req), parseIdList(req.body));
    await changed();
    res.status(204).end();
  }));

  r.patch("/products/:id", handle(async (req, res) => {
    const id = parseId(String(req.params.id));
    const { product, removed } = await updateProduct(d.sql, stallOf(req), id, parseProductInput(req.body, "update"));
    await changed();
    await dropFiles(removed);
    res.json(product);
  }));

  r.delete("/products/:id", handle(async (req, res) => {
    const removed = await deleteProduct(d.sql, stallOf(req), parseId(String(req.params.id)));
    await changed();
    await dropFiles(removed);
    res.status(204).end();
  }));

  r.put("/menu", handle(async (req, res) => {
    const { menuPaths, removed } = await setMenu(d.sql, stallOf(req), parseMenuEdit(req.body));
    await changed();
    await dropFiles(removed);
    res.json({ menuPaths });
  }));

  sellerBannerRoutes(r, { sql: d.sql, catalog: d.catalog, images: d.images });
  app.use("/api/seller", r);

  // ---- /api/uploads ----
  const u = express.Router();
  u.use(
    d.auth.required, manage, requireStall,
    (_req: Request, res: Response, next: NextFunction) => {
      if (!d.images) { res.status(503).json({ error: "Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
      next();
    },
    express.json({ limit: "4kb" }),
  );

  u.post("/", uploads, handle(async (req, res) => {
    const t = parseUploadRequest(req.body);
    res.status(201).json(t.kind === "banner"
      ? await createBannerUpload(d.images!, stallOf(req))
      : await createUpload(d.sql, d.images!, stallOf(req), t));
  }));

  u.post("/confirm", writes, handle(async (req, res) => {
    const c = parseUploadConfirmRequest(req.body);
    if (c.kind === "banner") {
      // Bản chờ duyệt không vào catalog công khai → không nạp lại catalog.
      res.json({ banner: await confirmBanner(d.sql, d.images!, stallOf(req), actingSellerId((req as AuthedRequest).user), c.path) });
      return;
    }
    const out = await confirmUpload(d.sql, d.images!, stallOf(req), c);
    await changed();
    res.json(out);
  }));

  app.use("/api/uploads", u);
  return r;
}
