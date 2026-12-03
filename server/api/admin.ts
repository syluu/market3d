import express, { type Application, type NextFunction, type Request, type Response } from "express";
import type { AoiStatus } from "../../shared/admin.ts";
import { requireRole, requireStaff, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "../aoiSettings.ts";
import { createStall, deleteStall, listStalls, updateStall } from "../admin/stalls.ts";
import { listUsers, updateUser } from "../admin/users.ts";
import { parseId, parseSettingsInput, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "../validate.ts";
import { loadSettings, saveSettings } from "../settings.ts";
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

export interface AdminDeps {
  auth: Auth;
  sql: Sql;
  catalog: CatalogStore;
  /** Storage để duyệt banner. Không có (null/undefined) → /api/admin/banners* trả 503. */
  images?: ImageStore | null;
  /** URL gốc của bucket public-images (để admin xem banner đang hiện). */
  imageBase?: string;
  /** Số người online và số người mỗi người thấy trung bình (từ room) */
  stats: () => Promise<{ online: number; visibleAvg: number }>;
  /** Test truyền giới hạn riêng. Mặc định: 30 vé upload ảnh sân khấu / phút, 10 vé upload nhạc / phút mỗi admin. */
  limits?: { stageUploads?: RateLimiter; stageAudioUploads?: RateLimiter; auctionUploads?: RateLimiter };
  /** Test thay fetch khi gửi thử Google Chat. */
  fetch?: FetchFn;
  /** Bảng vinh danh ủng hộ đổi (xác nhận / từ chối) → room báo mọi người. */
  onDonations?: (m: DonationMsg) => void;
  /** Đấu giá (/api/admin/auctions). Không truyền → không có route đấu giá. */
  auctionHub?: AuctionHub;
  /** Đồng hồ cho route đấu giá (test cố định giờ); mặc định Date.now. */
  now?: () => number;
}

export function adminApiRoutes(app: Application, d: AdminDeps) {
  const r = express.Router();
  // Admin và cộng tác viên vào được; route chỉ dành cho admin gắn thêm `adminOnly` (cài đặt AOI, cài đặt chung, cộng tác viên…).
  r.use(d.auth.required, requireStaff, express.json({ limit: "16kb" }));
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
    return { settings: { ...aoiSettings }, limits: AOI_LIMITS, online: s.online, visibleAvg: Math.round(s.visibleAvg * 10) / 10 };
  };

  r.get("/stalls", handle(async (_req, res) => { res.json({ stalls: await listStalls(d.sql) }); }));
  r.post("/stalls", handle(async (req, res) => {
    const input = parseStallInput(req.body, "create");
    const s = await createStall(d.sql, { ...input, name: input.name! });
    await changed();
    res.status(201).json(s);
  }));
  r.patch("/stalls/:id", handle(async (req, res) => {
    let cleared: ClearedBanner | null = null;
    const s = await updateStall(d.sql, parseId(String(req.params.id)), parseStallInput(req.body, "update"), {
      onBannerCleared: (b) => { cleared = b; },
    });
    await changed();
    await dropBanner(cleared);
    res.json(s);
  }));
  r.delete("/stalls/:id", handle(async (req, res) => {
    const cleared = await deleteStall(d.sql, parseId(String(req.params.id)));
    await changed();
    await dropBanner(cleared);
    res.status(204).end();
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
    res.json(await updateUser(d.sql, actor, parseUuid(String(req.params.id)), patch));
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
  r.get("/settings", handle(async (req, res) => {
    const settings: Partial<MarketSettings> = await loadSettings(d.sql);
    if (!isAdmin(req)) delete settings.collaborators;
    res.json({ settings });
  }));
  r.put("/settings", handle(async (req, res) => {
    const patch = parseSettingsInput(req.body);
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
    const settings: Partial<MarketSettings> = await saveSettings(d.sql, patch, (req as AuthedRequest).user.id);
    console.log(`[admin] Cài đặt chợ (${(req as AuthedRequest).user.email}) → ${JSON.stringify(patch)}`);
    await changed();
    if (!isAdmin(req)) delete settings.collaborators;
    res.json({ settings });
  }));

  // Gửi thử webhook Google Chat (Cài đặt): target "auction" (đấu giá) hoặc "market" (webhook chung cho đơn của mọi sạp).
  // Link trong body; để trống thì dùng link đã lưu. Tin tag chính admin đang bấm để thấy tag có hoạt động.
  r.post("/notify/test", adminOnly, handle(async (req, res) => {
    const body = (req.body ?? {}) as { webhook?: unknown; target?: unknown };
    const target = body.target === "market" ? "market" : body.target === "donation" ? "donation" : "auction";
    const p = parseChatWebhook(body.webhook);
    if (!p.ok) throw new ValidationError(p.error);
    const settings = await loadSettings(d.sql);
    const saved = { market: settings.marketWebhook, donation: settings.donationWebhook, auction: settings.auctionWebhook }[target];
    const url = p.value ?? saved;
    if (!url) throw new ValidationError("Chưa có link webhook");
    const mention = await userGoogleId(d.sql, (req as AuthedRequest).user.id);
    const where = { market: "đơn hàng của các sạp", donation: "ủng hộ quỹ", auction: "đấu giá" }[target];
    await sendTest(url, where, settings.gateTitle, mention, d.fetch);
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
    res.json(r2);
  }));

  adminBannerRoutes(r, { sql: d.sql, catalog: d.catalog, images: d.images ?? null, imageBase: d.imageBase ?? "" });
  adminOrderRoutes(r, d.sql);
  adminDonationRoutes(r, { sql: d.sql, onChanged: d.onDonations });
  adminRentRoutes(r, { sql: d.sql, changed });
  if (d.auctionHub) adminAuctionRoutes(r, { sql: d.sql, hub: d.auctionHub, images: d.images ?? null, uploads: d.limits?.auctionUploads, now: d.now });
  app.use("/api/admin", r);
}
