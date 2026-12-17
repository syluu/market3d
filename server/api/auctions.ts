import express, { type Application, type NextFunction, type Request, type Response, type Router } from "express";
import { bidDeniedMessage, canBid, type Auth, type AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseId, ValidationError } from "../validate.ts";
import { loadSettings } from "../settings.ts";
import { NotFoundError } from "../admin/errors.ts";
import type { ImageStore } from "../imageStore.ts";
import { RateLimiter, rateLimit, rateLimitByIp } from "../rateLimit.ts";
import { handle } from "./handle.ts";
import type { AuctionHub } from "../auctions/hub.ts";
import type { ShoutMsg } from "../../shared/shout.ts";
import { AuctionStream } from "../auctions/stream.ts";
import { placeBid } from "../auctions/bids.ts";
import { loadAuctionCatalog, loadLotPublic } from "../auctions/state.ts";
import { claimLot, listWon } from "../auctions/buyer.ts";
import {
  approveSubmission, cancelLot, createLot, deleteLot, listAdminLots, listLotBids, offerRunnerUp, parseCancelReason, parsePayStatus, parseRejectReason, parseVoidReason,
  rejectSubmission, relistLot, reorderLots, scheduleLot, setOwnerPaid, setOwnerPayout, setPayStatus, unscheduleLot, updateLot, voidResult,
} from "../auctions/admin.ts";
import { lotNotice, sendNotice, type NoticeFn } from "../auctions/notify.ts";
import { parsePaymentInfo } from "../../shared/orders.ts";
import { setAudit } from "../admin/audit.ts";
import { parseLotInput, parseSubmissionInput, payCode, type AdminLot, type AuctionMessage, type AuctionCatalog, type LotInput, type LotPublic, type SubmissionInput } from "../../shared/auction.ts";
import { createSubmission, deleteSubmission, listMine, updateSubmission } from "../auctions/submissions.ts";
import { confirmAuctionUpload, createAuctionUpload } from "../auctions/images.ts";
import { lotClaimedText, lotSubmittedText, notifyChat, publicOrigin, type FetchFn } from "../notify/chat.ts";

export interface AuctionDeps {
  auth: Auth;
  sql: Sql;
  hub: AuctionHub;
  now?: () => number;
  /**
   * Test truyền giới hạn riêng. Mặc định: 20 lượt trả / 10 giây mỗi người; route công khai GET /api/auctions/catalog và
   * GET /api/auctions/:id mỗi route 600 lần / phút mỗi IP (rộng tay: cả văn phòng có thể chung một IP; DB đã có cache nên chỉ chặn gọi dồn bất thường).
   */
  limits?: { bids?: RateLimiter; catalog?: RateLimiter; lot?: RateLimiter; submit?: RateLimiter; uploads?: RateLimiter };
  /** Storage cho ảnh món người dùng đăng ký. Không có → /api/auctions/uploads trả 503. */
  images?: ImageStore | null;
  /** Test thay danh sách domain email được đăng ký món / trả giá. Mặc định: env BID_EMAIL_DOMAINS. */
  bidDomains?: ReadonlySet<string>;
  /** Số proxy phía trước để lấy IP thật cho giới hạn theo IP (rateLimit.ts clientIp). Mặc định env TRUST_PROXY_HOPS. */
  proxyHops?: number;
  /** Memo dữ liệu công khai (danh sách đầy đủ, chi tiết món), ms. Mặc định PUBLIC_MEMO_MS; hub báo đổi thì bỏ ngay. */
  memoMs?: number;
  /** Test thay fetch khi gửi Google Chat. */
  fetch?: FetchFn;
  /** Nguồn tin đổi của đấu giá cho GET /api/auctions/stream (index.ts truyền onAuctionChanged). Không có → route không mở. */
  subscribe?: (fn: (m: AuctionMessage) => void) => () => void;
  /** Test thay luồng SSE. */
  stream?: AuctionStream;
  /** Đăng ký nhận tin shout (thông báo tức thì cho cả chợ) để đẩy qua SSE của trang /auction. */
  subscribeShout?: (fn: (m: ShoutMsg) => void) => () => void;
}

export interface AdminAuctionDeps {
  sql: Sql;
  hub: AuctionHub;
  /** Storage cho ảnh món. Không có → /uploads trả 503. */
  images?: ImageStore | null;
  now?: () => number;
  /** Mặc định 30 vé upload ảnh / phút mỗi admin. */
  uploads?: RateLimiter;
  /** Tin riêng cho người thắng (đổi thanh toán, hủy kết quả, mời mua). Mặc định: room gửi "notice"; test thay. */
  notice?: NoticeFn;
}

const userOf = (req: Request) => (req as AuthedRequest).user;

export const PUBLIC_MEMO_MS = 3000;
const PUBLIC_LIMIT_PER_MIN = 600;

/**
 * Memo ngắn cho dữ liệu đấu giá công khai đọc nhiều (như bảng vinh danh ủng hộ, memo 2 s): nhiều người mở popup cùng lúc
 * không đập DB (pool ít kết nối, tranh với lượt trả giá). Bỏ ngay khi hub báo đổi (generation tăng ở mỗi changed()),
 * còn lại hết hạn sau ttlMs. Đọc lỗi thì không giữ. Giữ tối đa `max` khóa (vượt thì xóa hết, đọc lại từ đầu).
 */
export class PublicMemo<T> {
  private entries = new Map<string, { gen: number; at: number; p: Promise<T> }>();

  constructor(private ttlMs: number, private generation: () => number, private now: () => number = Date.now, private max = 500) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const gen = this.generation();
    const t = this.now();
    const hit = this.entries.get(key);
    if (hit && hit.gen === gen && t - hit.at < this.ttlMs) return hit.p;
    if (this.entries.size >= this.max) this.entries.clear();
    const p = load();
    const entry = { gen, at: t, p };
    this.entries.set(key, entry);
    p.catch(() => { if (this.entries.get(key) === entry) this.entries.delete(key); });
    return p;
  }
}

/** Đối tượng trong nhật ký quản trị: "DG12 Loa bluetooth". */
const auditTarget = (l: AdminLot) => `${payCode(l.id)} ${l.title}`;
const idOf = (req: Request) => parseId(String(req.params.id));

function lotInput(body: unknown, mode: "create" | "update"): Partial<LotInput> {
  const r = parseLotInput(body, mode);
  if (!r.ok) throw new ValidationError(r.error);
  return r.value;
}

function submissionInput(body: unknown, mode: "create" | "update"): Partial<SubmissionInput> {
  const r = parseSubmissionInput(body, mode);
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
  // Hai route công khai đọc nhiều dòng (tới 230 món / 50 lượt trả): memo ngắn + giới hạn theo IP.
  const memoMs = d.memoMs ?? PUBLIC_MEMO_MS;
  const generation = () => d.hub.generation;
  const catalogMemo = new PublicMemo<AuctionCatalog>(memoMs, generation);
  const lotMemo = new PublicMemo<LotPublic | null>(memoMs, generation);
  const catalogLimit = rateLimitByIp(d.limits?.catalog ?? new RateLimiter(PUBLIC_LIMIT_PER_MIN), d.proxyHops);
  const lotLimit = rateLimitByIp(d.limits?.lot ?? new RateLimiter(PUBLIC_LIMIT_PER_MIN), d.proxyHops);
  // Luồng SSE cho trang /auction; đăng ký trước /:id.
  const stream = d.stream ?? (d.subscribe ? new AuctionStream({ state: () => d.hub.state(), subscribe: d.subscribe, shouts: d.subscribeShout }) : null);
  if (stream) app.get("/api/auctions/stream", stream.handler(d.proxyHops));
  app.get("/api/auctions/catalog", catalogLimit, handle(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await catalogMemo.get("all", () => loadAuctionCatalog(d.sql)));
  }));

  // Gắn đăng nhập theo từng route (không dùng router.use): GET /api/auctions/:id vẫn công khai.
  const authed = [d.auth.required, express.json({ limit: "4kb" })];
  app.get("/api/auctions/won", ...authed, handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ lots: await listWon(d.sql, userOf(req).id, await payment()) });
  }));
  const bidLimit = rateLimit(d.limits?.bids ?? new RateLimiter(20, 10_000));
  // Giờ NHẬN lượt trả: ghi ngay khi request tới, trước đăng nhập (mỗi lần ~6 truy vấn) và chờ kết nối DB, để lượt bấm giây
  // cuối không bị tính là "đã kết thúc" chỉ vì xử lý chậm (bộ lập lịch chờ thêm BID_GRACE_MS mới chốt).
  const receivedAt = new WeakMap<Request, number>();
  const stamp = (req: Request, _res: Response, next: NextFunction) => { receivedAt.set(req, now()); next(); };
  app.post("/api/auctions/:id/bids", stamp, ...authed, bidLimit, handle(async (req, res) => {
    if (!canBid(userOf(req).email)) { res.status(403).json({ error: bidDeniedMessage() }); return; }
    const amount = (req.body as { amount?: unknown } | undefined)?.amount;
    const r = await placeBid(d.sql, idOf(req), userOf(req).id, amount, receivedAt.get(req) ?? now());
    // Trả lời ngay; phát trạng thái mới (gộp với các lượt trả sát nhau) chạy nền.
    void d.hub.changed({ type: "bid", lotId: r.lotId, name: userOf(req).displayName, amount: r.amount, extended: r.extended });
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

  // Món người dùng đăng ký: đăng nhập và đúng domain như trả giá. Đăng ký trước /:id để "mine" không bị hiểu là id.
  const submitJson = [d.auth.required, express.json({ limit: "16kb" })];
  const submitLimit = rateLimit(d.limits?.submit ?? new RateLimiter(10));
  const uploadLimit = rateLimit(d.limits?.uploads ?? new RateLimiter(20));
  const mayBid = (req: Request, res: Response, next: NextFunction) => {
    if (!canBid(userOf(req).email, d.bidDomains)) { res.status(403).json({ error: bidDeniedMessage(d.bidDomains) }); return; }
    next();
  };
  const needImages = (_req: Request, res: Response, next: NextFunction) => {
    if (!d.images) { res.status(503).json({ error: "Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
    next();
  };
  app.get("/api/auctions/mine", d.auth.required, handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ lots: await listMine(d.sql, userOf(req).id), canSubmit: canBid(userOf(req).email, d.bidDomains) });
  }));
  app.post("/api/auctions/submissions", ...submitJson, mayBid, submitLimit, handle(async (req, res) => {
    const user = userOf(req);
    const lot = await createSubmission(d.sql, user.id, submissionInput(req.body, "create") as SubmissionInput, now());
    // Món đã lưu: lỗi khi báo Google Chat không được biến thành 500.
    try {
      const settings = await loadSettings(d.sql);
      notifyChat(settings.auctionWebhook, lotSubmittedText({
        id: lot.id, title: lot.title, startPrice: lot.startPrice, name: user.displayName, email: user.email,
      }, publicOrigin(req), settings.gateTitle), d.fetch);
    } catch (e) { console.error("[auction] Không báo được món mới:", (e as Error).message); }
    res.status(201).json(lot);
  }));
  app.patch("/api/auctions/submissions/:id", ...submitJson, mayBid, submitLimit, handle(async (req, res) => {
    res.json(await updateSubmission(d.sql, userOf(req).id, idOf(req), submissionInput(req.body, "update"), now()));
  }));
  app.delete("/api/auctions/submissions/:id", d.auth.required, handle(async (req, res) => {
    await deleteSubmission(d.sql, userOf(req).id, idOf(req));
    res.status(204).end();
  }));
  app.post("/api/auctions/uploads", ...authed, mayBid, needImages, uploadLimit, handle(async (_req, res) => {
    res.status(201).json(await createAuctionUpload(d.images!));
  }));
  app.post("/api/auctions/uploads/confirm", ...authed, mayBid, needImages, handle(async (req, res) => {
    res.json(await confirmAuctionUpload(d.images!, req.body));
  }));

  // Đăng ký sau /won để "won" không bị hiểu là :id.
  app.get("/api/auctions/:id", lotLimit, handle(async (req, res) => {
    const id = idOf(req);
    const lot = await lotMemo.get(String(id), () => loadLotPublic(d.sql, id));
    if (!lot) throw new NotFoundError("Không có món đấu giá này");
    res.setHeader("Cache-Control", "no-store");
    res.json(lot);
  }));
}

/**
 * Route admin dưới /api/admin/auctions. Gắn vào router /api/admin (router đó đã có auth.required + requireStaff
 * — admin và cộng tác viên — + express.json), giống adminOrderRoutes.
 */
export function adminAuctionRoutes(r: Router, d: AdminAuctionDeps) {
  const now = d.now ?? Date.now;
  const a = express.Router();
  const actor = (req: Request) => userOf(req).id;
  /** Ghi xong → phát trạng thái mới (danh sách sắp đấu giá có thể đổi). */
  const changed = () => d.hub.changed();
  const notice = d.notice ?? sendNotice;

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
    const reason = parseCancelReason(req.body);
    const c = await cancelLot(d.sql, idOf(req), reason, now());
    setAudit(res, { target: auditTarget(c.lot), detail: { reason, wasLive: c.wasLive } });
    await d.hub.changed(c.wasLive ? { type: "cancel", lotId: c.lot.id } : { type: "update" });
    console.log(`[auction] Admin hủy món ${c.lot.id}${c.wasLive ? " (đang đấu)" : ""}`);
    res.json(c.lot);
  }));
  a.post("/:id/relist", handle(async (req, res) => { res.status(201).json(await relistLot(d.sql, idOf(req), actor(req))); }));
  a.put("/:id/pay", handle(async (req, res) => {
    const status = parsePayStatus(req.body);
    const lot = await setPayStatus(d.sql, idOf(req), status, actor(req), now());
    setAudit(res, { target: auditTarget(lot), detail: { status, winner: lot.winnerEmail } });
    if (lot.winner) notice(lot.winner.id, lotNotice(lot, "pay"));
    res.json(lot);
  }));
  // Người thắng không thanh toán: hủy kết quả (bắt buộc lý do) → đấu lại hoặc mời người giá cao kế tiếp.
  a.post("/:id/void", handle(async (req, res) => {
    const reason = parseVoidReason(req.body);
    const v = await voidResult(d.sql, idOf(req), reason, actor(req), now());
    setAudit(res, { target: auditTarget(v.lot), detail: { reason, voidedUserId: v.userId } });
    notice(v.userId, { kind: "auction", lotId: v.lot.id, title: v.title, event: "void", payStatus: null, amount: null });
    await changed(); // danh sách đã xong (popup "Xem tất cả") đổi kết quả
    console.log(`[auction] Admin hủy kết quả món ${v.lot.id}: ${v.lot.voidReason}`);
    res.json(v.lot);
  }));
  a.post("/:id/offer", handle(async (req, res) => {
    const o = await offerRunnerUp(d.sql, idOf(req), actor(req), now());
    setAudit(res, { target: auditTarget(o.lot), detail: { winner: o.lot.winnerEmail, amount: o.lot.finalPrice } });
    notice(o.userId, lotNotice(o.lot, "offer"));
    await changed();
    console.log(`[auction] Admin mời người giá cao kế tiếp mua món ${o.lot.id}`);
    res.json(o.lot);
  }));
  // Duyệt / từ chối món người dùng đăng ký: món chưa công khai nên không phát hub.changed().
  a.post("/:id/approve", handle(async (req, res) => {
    const lot = await approveSubmission(d.sql, idOf(req), actor(req), now());
    setAudit(res, { target: auditTarget(lot), detail: { submittedBy: lot.submittedBy?.email ?? null } });
    res.json(lot);
  }));
  a.post("/:id/reject", handle(async (req, res) => {
    const reason = parseRejectReason(req.body);
    const lot = await rejectSubmission(d.sql, idOf(req), reason, actor(req), now());
    setAudit(res, { target: auditTarget(lot), detail: { reason, submittedBy: lot.submittedBy?.email ?? null } });
    res.json(lot);
  }));
  a.put("/:id/owner-paid", handle(async (req, res) => {
    const paid = (req.body as { paid?: unknown } | undefined)?.paid;
    if (typeof paid !== "boolean") throw new ValidationError("Thiếu paid (true / false)");
    const lot = await setOwnerPaid(d.sql, idOf(req), paid, actor(req), now());
    setAudit(res, { target: auditTarget(lot), detail: { paid, owner: lot.submittedBy?.email ?? null } });
    res.json(lot);
  }));
  a.put("/:id/owner-payout", handle(async (req, res) => {
    const v = (req.body as { payout?: unknown } | undefined)?.payout;
    let payout = null;
    if (v !== null) {
      const r = parsePaymentInfo(v, "Tài khoản nhận tiền");
      if (!r.ok) throw new ValidationError(r.error);
      payout = r.value;
    }
    const lot = await setOwnerPayout(d.sql, idOf(req), payout, now());
    setAudit(res, { target: auditTarget(lot), detail: { owner: lot.submittedBy?.email ?? null, cleared: payout === null } });
    res.json(lot);
  }));
  a.get("/:id/bids", handle(async (req, res) => { res.json({ bids: await listLotBids(d.sql, idOf(req)) }); }));
  r.use("/auctions", a);
}
