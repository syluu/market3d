import express, { type Application, type NextFunction, type Request, type Response, type Router } from "express";
import type { Auth, AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseLotInput, type LotInput } from "../../shared/auction.ts";
import { parseId, ValidationError } from "../validate.ts";
import { loadSettings } from "../settings.ts";
import { NotFoundError } from "../admin/errors.ts";
import type { ImageStore } from "../imageStore.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { handle } from "./handle.ts";
import type { AuctionHub } from "../auctions/hub.ts";
import { placeBid } from "../auctions/bids.ts";
import { loadAuctionCatalog, loadLotPublic } from "../auctions/state.ts";
import { claimLot, listWon } from "../auctions/buyer.ts";
import {
  cancelLot, createLot, deleteLot, listAdminLots, listLotBids, parseCancelReason, parsePayStatus, relistLot, reorderLots,
  scheduleLot, setPayStatus, unscheduleLot, updateLot,
} from "../auctions/admin.ts";
import { confirmAuctionUpload, createAuctionUpload } from "../auctions/images.ts";
import { lotClaimedText, notifyChat, publicOrigin, type FetchFn } from "../notify/chat.ts";

export interface AuctionDeps {
  auth: Auth;
  sql: Sql;
  hub: AuctionHub;
  now?: () => number;
  /** Test truyền giới hạn riêng. Mặc định: 20 lượt trả / 10 giây mỗi người. */
  limits?: { bids?: RateLimiter };
  /** Test thay fetch khi gửi Google Chat. */
  fetch?: FetchFn;
}

export interface AdminAuctionDeps {
  sql: Sql;
  hub: AuctionHub;
  /** Storage cho ảnh món. Không có → /uploads trả 503. */
  images?: ImageStore | null;
  now?: () => number;
  /** Mặc định 30 vé upload ảnh / phút mỗi admin. */
  uploads?: RateLimiter;
}

const userOf = (req: Request) => (req as AuthedRequest).user;
const idOf = (req: Request) => parseId(String(req.params.id));

function lotInput(body: unknown, mode: "create" | "update"): Partial<LotInput> {
  const r = parseLotInput(body, mode);
  if (!r.ok) throw new ValidationError(r.error);
  return r.value;
}

/** startsAt: ISO; bỏ trống / "now" = Bắt đầu ngay. */
function parseStartsAt(body: unknown, nowMs: number): Date {
  const v = body && typeof body === "object" ? (body as { startsAt?: unknown }).startsAt : undefined;
  if (v === undefined || v === null || v === "now") return new Date(nowMs);
  if (typeof v !== "string" || v.length > 40) throw new ValidationError("Giờ bắt đầu không hợp lệ");
  const t = Date.parse(v);
  if (!Number.isFinite(t)) throw new ValidationError("Giờ bắt đầu không hợp lệ");
  return new Date(t);
}

/** Route công khai và của người đã đăng nhập (trả giá, món đã thắng, báo đã chuyển khoản). */
export function auctionApiRoutes(app: Application, d: AuctionDeps) {
  const now = d.now ?? Date.now;
  const payment = async () => (await loadSettings(d.sql)).auctionPayment;

  app.get("/api/auctions", handle(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await d.hub.state());
  }));
  // Danh sách đầy đủ (popup "Xem tất cả"); đăng ký trước /:id để "catalog" không bị hiểu là id.
  app.get("/api/auctions/catalog", handle(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await loadAuctionCatalog(d.sql));
  }));

  // Gắn đăng nhập theo từng route (không dùng router.use): GET /api/auctions/:id vẫn công khai.
  const authed = [d.auth.required, express.json({ limit: "4kb" })];
  app.get("/api/auctions/won", ...authed, handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ lots: await listWon(d.sql, userOf(req).id, await payment()) });
  }));
  const bidLimit = rateLimit(d.limits?.bids ?? new RateLimiter(20, 10_000));
  app.post("/api/auctions/:id/bids", ...authed, bidLimit, handle(async (req, res) => {
    const amount = (req.body as { amount?: unknown } | undefined)?.amount;
    const r = await placeBid(d.sql, idOf(req), userOf(req).id, amount, now());
    await d.hub.changed({ type: "bid", lotId: r.lotId, name: userOf(req).displayName, amount: r.amount, extended: r.extended });
    res.status(201).json(r);
  }));
  app.post("/api/auctions/:id/claim", ...authed, handle(async (req, res) => {
    const settings = await loadSettings(d.sql);
    const origin = publicOrigin(req);
    res.json(await claimLot(d.sql, idOf(req), userOf(req).id, settings.auctionPayment, now(), (r) => {
      // Webhook Google Chat do admin khai (Cài đặt → Đấu giá): báo có món cần kiểm tra chuyển khoản.
      notifyChat(settings.auctionWebhook, lotClaimedText({
        id: r.id, title: r.title, code: r.pay_code ?? `DG${r.id}`, amount: r.final_price ?? 0,
        winner: r.winner_name ?? "", email: r.winner_email ?? "",
      }, origin, settings.gateTitle), d.fetch);
    }));
  }));

  // Đăng ký sau /won để "won" không bị hiểu là :id.
  app.get("/api/auctions/:id", handle(async (req, res) => {
    const lot = await loadLotPublic(d.sql, idOf(req));
    if (!lot) throw new NotFoundError("Không có món đấu giá này");
    res.setHeader("Cache-Control", "no-store");
    res.json(lot);
  }));
}

/**
 * Route admin dưới /api/admin/auctions. Gắn vào router /api/admin (router đó đã có auth.required + requireRole("admin")
 * + express.json), giống adminOrderRoutes.
 */
export function adminAuctionRoutes(r: Router, d: AdminAuctionDeps) {
  const now = d.now ?? Date.now;
  const a = express.Router();
  const actor = (req: Request) => userOf(req).id;
  /** Ghi xong → phát trạng thái mới (danh sách sắp đấu giá có thể đổi). */
  const changed = () => d.hub.changed();

  a.get("/", handle(async (_req, res) => { res.json({ lots: await listAdminLots(d.sql) }); }));
  a.post("/", handle(async (req, res) => {
    res.status(201).json(await createLot(d.sql, lotInput(req.body, "create") as LotInput, actor(req)));
  }));
  a.put("/order", handle(async (req, res) => {
    await reorderLots(d.sql, (req.body as { ids?: unknown } | undefined)?.ids);
    await changed();
    res.json({ lots: await listAdminLots(d.sql) });
  }));

  const uploads = rateLimit(d.uploads ?? new RateLimiter(30));
  const needImages = (_req: Request, res: Response, next: NextFunction) => {
    if (!d.images) { res.status(503).json({ error: "Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
    next();
  };
  a.post("/uploads", needImages, uploads, handle(async (_req, res) => { res.status(201).json(await createAuctionUpload(d.images!)); }));
  a.post("/uploads/confirm", needImages, handle(async (req, res) => { res.json(await confirmAuctionUpload(d.images!, req.body)); }));

  a.patch("/:id", handle(async (req, res) => {
    const lot = await updateLot(d.sql, idOf(req), lotInput(req.body, "update"), now());
    if (lot.status === "scheduled") await changed();
    res.json(lot);
  }));
  a.delete("/:id", handle(async (req, res) => { await deleteLot(d.sql, idOf(req)); await changed(); res.status(204).end(); }));
  a.post("/:id/schedule", handle(async (req, res) => {
    const lot = await scheduleLot(d.sql, idOf(req), parseStartsAt(req.body, now()), now());
    await changed();
    res.json(lot);
  }));
  a.post("/:id/unschedule", handle(async (req, res) => {
    const lot = await unscheduleLot(d.sql, idOf(req), now());
    await changed();
    res.json(lot);
  }));
  a.post("/:id/cancel", handle(async (req, res) => {
    const c = await cancelLot(d.sql, idOf(req), parseCancelReason(req.body), now());
    await d.hub.changed(c.wasLive ? { type: "cancel", lotId: c.lot.id } : { type: "update" });
    console.log(`[auction] Admin hủy món ${c.lot.id}${c.wasLive ? " (đang đấu)" : ""}`);
    res.json(c.lot);
  }));
  a.post("/:id/relist", handle(async (req, res) => { res.status(201).json(await relistLot(d.sql, idOf(req), actor(req))); }));
  a.put("/:id/pay", handle(async (req, res) => {
    res.json(await setPayStatus(d.sql, idOf(req), parsePayStatus(req.body), actor(req), now()));
  }));
  a.get("/:id/bids", handle(async (req, res) => { res.json({ bids: await listLotBids(d.sql, idOf(req)) }); }));
  r.use("/auctions", a);
}
