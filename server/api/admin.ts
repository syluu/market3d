import express, { type Application, type NextFunction, type Request, type Response } from "express";
import type { AoiStatus } from "../../shared/admin.ts";
import { requireRole, requireStaff, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "../aoiSettings.ts";
import { createStall, deleteStall, listStalls, updateStall } from "../admin/stalls.ts";
import { listUsers, updateUser } from "../admin/users.ts";
import { kickUser } from "../MarketRoom.ts";
import { parseId, parseSettingsInput, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "../validate.ts";
import { loadSettings, saveSettings, settingVersions, type SettingVersions } from "../settings.ts";
import { auditMiddleware, listAudit, setAudit } from "../admin/audit.ts";
import { pendingCounts } from "../admin/pending.ts";
import { parseChatWebhook } from "../../shared/notify.ts";
import { sendTest, type FetchFn } from "../notify/chat.ts";
import { adminDonationRoutes } from "./donations.ts";
import type { DonationMsg } from "../../shared/donations.ts";
import { userGoogleId } from "../notify/store.ts";
import { COLLAB_SETTINGS, mergeTrackEdits, resolveStageMusic, stageMusicTrackProblem, type MarketSettings } from "../../shared/settings.ts";
import { handle } from "./handle.ts";
import { adminOrderRoutes } from "./orders.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { adminBannerRoutes } from "./banners.ts";
import { dropBannerFiles } from "../seller/banner.ts";
import type { ClearedBanner } from "../admin/stalls.ts";
import { confirmStageUpload, createStageUpload } from "../admin/stageImages.ts";
import { confirmStageAudioUpload, createStageAudioUpload } from "../admin/stageAudio.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { adminAuctionRoutes } from "./auctions.ts";
import { adminRentRoutes } from "./rent.ts";
import type { AuctionHub } from "../auctions/hub.ts";
import { adminBroadcastRoutes } from "./broadcast.ts";
import { SHOUT_GAP_MS, type ShoutMsg } from "../../shared/shout.ts";

export interface AdminDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** Storage để duyệt banner. Không có (null/undefined) → /api/admin/banners* trả 503. */
  images?: ImageStore | null;
  /** URL gốc của bucket public-images (để admin xem banner đang hiện). */
  imageBase?: string;
  /** Số người online và số người mỗi người thấy trung bình (từ room) */
  stats: () => Promise<{ online: number; visibleAvg: number; crowd?: AoiStatus["crowd"] }>;
  /** Test truyền giới hạn riêng. Mặc định: 30 vé upload ảnh sân khấu / phút, 10 vé upload nhạc / phút mỗi admin. */
  limits?: { stageUploads?: RateLimiter; stageAudioUploads?: RateLimiter; auctionUploads?: RateLimiter; shout?: RateLimiter };
  /** Test thay fetch khi gửi thử Google Chat. */
  fetch?: FetchFn;
  /** Bảng vinh danh ủng hộ đổi (xác nhận / từ chối) → room báo mọi người. */
  onDonations?: (m: DonationMsg) => void;
  /** Phát thông báo tức thì cho cả chợ (room). Không truyền → POST /api/admin/broadcast trả 503. */
  onShout?: (m: ShoutMsg) => void;
  /** Số người đang mở trang /auction (để báo "đã gửi tới N người" của thông báo tức thì). */
  auctionViewers?: () => number;
  /** Đấu giá (/api/admin/auctions). Không truyền → không có route đấu giá. */
  auctionHub?: AuctionHub;
  /** Đồng hồ cho route đấu giá (test cố định giờ); mặc định Date.now. */
  now?: () => number;
}

/** `_versions` trong body PUT /settings: { tên cài đặt: phiên bản } (bỏ qua giá trị lạ). Không có → không kiểm tra. */
function parseVersions(v: unknown): SettingVersions | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "string" && /^\d{1,20}$/.test(x)) out[k] = x;
  return out as SettingVersions;
}

export function adminApiRoutes(app: Application, d: AdminDeps) {
  const r = express.Router();
  // Admin và cộng tác viên vào được; route chỉ dành cho admin gắn thêm `adminOnly` (cài đặt AOI, cài đặt chung, cộng tác viên,
  // gỡ sạp, đổi người bán, nhật ký…). Mọi thao tác ghi thành công đều vào nhật ký (admin_audit).
  r.use(d.auth.required, requireStaff, express.json({ limit: "16kb" }), auditMiddleware(d.sql));
  const adminOnly = requireRole("admin");
  const isAdmin = (req: Request) => (req as AuthedRequest).user.staff === "admin";

  /** Ghi xong thì nạp lại catalog trước khi trả lời → client tải /api/stalls thấy ngay. */
  const changed = () => d.catalog.reload();

  /**
   * Đổi người bán / gỡ sạp đã xóa banner trong DB: xóa file sau khi đã nạp lại catalog (không để người
   * trong chợ tải file vừa bị xóa). Không có Storage hoặc xóa lỗi thì chỉ ghi log; job dọn ảnh mồ côi xóa sau.
   */
  const dropBanner = async (b: ClearedBanner | null) => {
    if (!b) return;
    await dropBannerFiles(d.images ?? null, PUBLIC_BUCKET, [b.approved]);
    await dropBannerFiles(d.images ?? null, PENDING_BUCKET, [b.pending]);
  };

  const aoiStatus = async (): Promise<AoiStatus> => {
    const s = await d.stats();
    return { settings: { ...aoiSettings }, limits: AOI_LIMITS, online: s.online, visibleAvg: Math.round(s.visibleAvg * 10) / 10, crowd: s.crowd };
  };

  const stallLabel = (s: { code: string; name: string }) => `${s.code} · ${s.name}`;
  r.get("/stalls", handle(async (_req, res) => { res.json({ stalls: await listStalls(d.sql) }); }));
  r.post("/stalls", handle(async (req, res) => {
    const input = parseStallInput(req.body, "create");
    const s = await createStall(d.sql, { ...input, name: input.name! });
    await changed();
    setAudit(res, { target: stallLabel(s), detail: { ...input } });
    res.status(201).json(s);
  }));
  // Đổi người bán (xóa tài khoản nhận tiền, webhook, banner) chỉ admin; cộng tác viên vẫn sửa tên / màu / ô.
  r.patch("/stalls/:id", handle(async (req, res) => {
    const out: { cleared?: ClearedBanner; seller?: { from: string | null; to: string | null } } = {};
    const input = parseStallInput(req.body, "update");
    const s = await updateStall(d.sql, parseId(String(req.params.id)), input, {
      onBannerCleared: (b) => { out.cleared = b; },
      onSellerChanged: (c) => { out.seller = c; },
      allowSellerChange: isAdmin(req),
    });
    await changed();
    await dropBanner(out.cleared ?? null);
    setAudit(res, out.seller
      ? { action: "stall.seller", target: stallLabel(s), detail: { ...input, from: out.seller.from } }
      : { target: stallLabel(s), detail: { ...input } });
    res.json(s);
  }));
  // Gỡ sạp: chỉ admin. Còn đơn chưa xong → 409, trừ khi ?force=1 (trang admin hỏi lại kèm số đơn).
  r.delete("/stalls/:id", adminOnly, handle(async (req, res) => {
    const id = parseId(String(req.params.id));
    const before = (await listStalls(d.sql)).find((x) => x.id === id);
    const force = req.query.force === "1" || req.query.force === "true";
    const cleared = await deleteStall(d.sql, id, { force });
    await changed();
    await dropBanner(cleared);
    setAudit(res, { target: before ? stallLabel(before) : `#${id}`, detail: { sellerEmail: before?.sellerEmail ?? null, openOrders: before?.openOrders ?? 0, force } });
    res.status(204).end();
  }));

  // Số việc đang chờ (nhãn tab: "Duyệt banner (2)"…). Trang admin hỏi khi đổi tab và mỗi 30 giây.
  r.get("/pending-counts", handle(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await pendingCounts(d.sql));
  }));

  // Nhật ký thao tác (chỉ admin): 200 dòng mới nhất, lọc theo email người làm và thao tác.
  r.get("/audit", adminOnly, handle(async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
    res.json(await listAudit(d.sql, { actor: str(q.actor) || undefined, action: str(q.action) || undefined }));
  }));

  r.get("/users", handle(async (req, res) => {
    res.json({ users: await listUsers(d.sql, String(req.query.q ?? "").slice(0, 100)) });
  }));
  r.patch("/users/:id", handle(async (req, res) => {
    const actor = (req as AuthedRequest).user.id;
    const patch = parseUserPatch(req.body);
    if (!isAdmin(req)) {
      // Cộng tác viên: chỉ khóa / mở khóa người không phải admin; không đổi vai trò.
      const [target] = await d.sql<{ role: string }[]>`select role from users where id = ${parseUuid(String(req.params.id))}`;
      if (patch.role !== undefined || target?.role === "admin") { res.status(403).json({ error: "Cộng tác viên không đổi được vai trò hay khóa admin" }); return; }
    }
    const u = await updateUser(d.sql, actor, parseUuid(String(req.params.id)), patch);
    // Khóa có hiệu lực ngay: đẩy mọi phiên đang ở trong chợ của người này ra.
    if (patch.disabled === true) kickUser(u.id);
    setAudit(res, { target: u.email, detail: { ...patch } });
    res.json(u);
  }));

  r.get("/aoi", adminOnly, handle(async (_req, res) => { res.json(await aoiStatus()); }));
  r.post("/aoi", adminOnly, handle(async (req, res) => {
    const result = updateAoiSettings(req.body);
    if (!result.ok) throw new ValidationError(result.error);
    console.log(`[admin] AOI → ${JSON.stringify(result.settings)}`);
    res.json(await aoiStatus());
  }));

  // Cài đặt chung của chợ (cổng chào, sân khấu: slide, nhạc): lưu DB, phần công khai đi theo catalog → mọi người thấy sau ~1 s.
  // Cộng tác viên đọc được cài đặt (tab Sân khấu, Thông báo cần) trừ danh sách cộng tác viên.
  // versions: phiên bản từng cài đặt; trang admin gửi lại `_versions` (của đúng các khóa đang lưu) → người khác vừa sửa thì 409.
  r.get("/settings", handle(async (req, res) => {
    const settings: Partial<MarketSettings> = await loadSettings(d.sql);
    const versions = await settingVersions(d.sql);
    if (!isAdmin(req)) { delete settings.collaborators; delete versions.collaborators; }
    res.json({ settings, versions });
  }));
  r.put("/settings", handle(async (req, res) => {
    const { _versions: rawVersions, ...body } = (req.body ?? {}) as Record<string, unknown>;
    const expected = parseVersions(rawVersions);
    const patch = parseSettingsInput(body);
    if (!isAdmin(req)) {
      const denied = (Object.keys(patch) as (keyof MarketSettings)[]).filter((k) => !COLLAB_SETTINGS.includes(k));
      if (denied.length) { res.status(403).json({ error: "Cộng tác viên không sửa được phần Cài đặt" }); return; }
    }
    const prev = await loadSettings(d.sql);
    // Thư viện nhạc: chỉ đổi tên / sắp xếp / xóa (bài mới vào qua xác nhận upload); nhạc trỏ tới bài trong thư viện thì bài
    // phải còn (xóa bài đang chọn → trang admin gửi kèm nhạc tắt, url null).
    if (patch.stageTracks) {
      const m = mergeTrackEdits(prev.stageTracks, patch.stageTracks);
      if (!m.ok) throw new ValidationError(m.error);
      patch.stageTracks = m.value;
    }
    if (patch.stageTracks || patch.stageMusic) {
      const problem = stageMusicTrackProblem(patch.stageMusic ?? prev.stageMusic, patch.stageTracks ?? prev.stageTracks);
      if (problem) throw new ValidationError(problem);
    }
    // Nhạc: thời điểm bắt đầu do server đặt (bật / đổi bài = bây giờ), không tin giá trị client gửi.
    if (patch.stageMusic) patch.stageMusic = resolveStageMusic(prev.stageMusic, patch.stageMusic, new Date().toISOString());
    const settings: Partial<MarketSettings> = await saveSettings(d.sql, patch, (req as AuthedRequest).user.id, expected);
    console.log(`[admin] Cài đặt chợ (${(req as AuthedRequest).user.email}) → ${JSON.stringify(patch)}`);
    await changed();
    const versions = await settingVersions(d.sql);
    if (!isAdmin(req)) { delete settings.collaborators; delete versions.collaborators; }
    // Nhật ký: tên các khóa đã lưu; link webhook (có khóa bí mật) không chép vào.
    const values = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, /webhook/i.test(k) ? (v ? "(đã đổi)" : null) : v]));
    setAudit(res, { target: Object.keys(patch).join(", "), detail: { keys: Object.keys(patch), values } });
    res.json({ settings, versions });
  }));

  // Gửi thử webhook Google Chat (Cài đặt): target "auction" (thanh toán đấu giá), "auctionPublic" (tin đấu giá cho Space
  // chung), "market" (webhook chung cho đơn của mọi sạp) hoặc "donation".
  // Link trong body; để trống thì dùng link đã lưu. Tin tag chính admin đang bấm để thấy tag có hoạt động.
  r.post("/notify/test", adminOnly, handle(async (req, res) => {
    const body = (req.body ?? {}) as { webhook?: unknown; target?: unknown };
    const targets = ["market", "donation", "auctionPublic"] as const;
    const target = targets.find((t) => t === body.target) ?? "auction";
    const p = parseChatWebhook(body.webhook);
    if (!p.ok) throw new ValidationError(p.error);
    const settings = await loadSettings(d.sql);
    const saved = {
      market: settings.marketWebhook, donation: settings.donationWebhook, auction: settings.auctionWebhook,
      auctionPublic: settings.auctionPublicWebhook,
    }[target];
    const url = p.value ?? saved;
    if (!url) throw new ValidationError("Chưa có link webhook");
    const mention = await userGoogleId(d.sql, (req as AuthedRequest).user.id);
    const where = {
      market: "đơn hàng của các sạp", donation: "ủng hộ quỹ", auction: "theo dõi thanh toán đấu giá",
      auctionPublic: "tin đấu giá cho mọi người",
    }[target];
    const next = target === "auctionPublic" ? "Khi một món đấu giá bắt đầu hoặc chốt, tin sẽ gửi vào đây." : undefined;
    await sendTest(url, where, settings.gateTitle, mention, d.fetch, next);
    res.status(204).end();
  }));

  // Ảnh slide màn hình sân khấu: vé upload (signed URL, bucket public-images, stage/{uuid}.webp) rồi xác nhận.
  // Ảnh chỉ được dùng khi admin lưu slide (PUT /settings); ảnh không còn slide nào dùng bị job dọn ảnh xóa sau 24 giờ.
  const stageUploads = rateLimit(d.limits?.stageUploads ?? new RateLimiter(30));
  const needImages = (_req: Request, res: Response, next: NextFunction) => {
    if (!d.images) { res.status(503).json({ error: "Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY)" }); return; }
    next();
  };
  r.post("/stage/uploads", needImages, stageUploads, handle(async (_req, res) => {
    res.status(201).json(await createStageUpload(d.images!));
  }));
  r.post("/stage/uploads/confirm", needImages, handle(async (req, res) => {
    res.json(await confirmStageUpload(d.images!, req.body));
  }));

  // Thư viện nhạc sân khấu: vé upload file nhạc (≤ 20 MB, bucket public-images, stage-audio/{uuid}.{đuôi}) rồi xác nhận →
  // bài vào thư viện ngay (chưa phát; admin bấm "Phát bài này"). Thư viện không công khai nên catalog không đổi.
  const stageAudioUploads = rateLimit(d.limits?.stageAudioUploads ?? new RateLimiter(10));
  r.post("/stage/audio/uploads", needImages, stageAudioUploads, handle(async (req, res) => {
    res.status(201).json(await createStageAudioUpload(d.sql, d.images!, req.body));
  }));
  r.post("/stage/audio/uploads/confirm", needImages, handle(async (req, res) => {
    const r2 = await confirmStageAudioUpload(d.sql, d.images!, req.body, (req as AuthedRequest).user.id);
    console.log(`[admin] Thư viện nhạc: thêm ${r2.track.path} (${r2.track.size} byte)`);
    // Kèm phiên bản thư viện mới: trang admin vừa tải bài lên dùng nó cho lần đổi tên / xóa kế tiếp (không bị 409 nhầm).
    const versions = await settingVersions(d.sql);
    res.json({ ...r2, versions: { stageTracks: versions.stageTracks } });
  }));

  adminBannerRoutes(r, { sql: d.sql, catalog: d.catalog, images: d.images ?? null, imageBase: d.imageBase ?? "" });
  adminOrderRoutes(r, d.sql);
  adminDonationRoutes(r, { sql: d.sql, onChanged: d.onDonations });
  adminRentRoutes(r, { sql: d.sql, changed });
  if (d.auctionHub) adminAuctionRoutes(r, { sql: d.sql, hub: d.auctionHub, images: d.images ?? null, uploads: d.limits?.auctionUploads, now: d.now });
  adminBroadcastRoutes(r, { onShout: d.onShout, limiter: d.limits?.shout ?? new RateLimiter(1, SHOUT_GAP_MS), stats: d.stats, auctionViewers: d.auctionViewers, now: d.now });
  app.use("/api/admin", r);
}
