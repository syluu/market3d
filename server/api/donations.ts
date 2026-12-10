import express, { type Application, type Request, type Router } from "express";
import { bidDeniedMessage, canBid, requireRole, type Auth, type AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseId, ValidationError } from "../validate.ts";
import { loadSettings } from "../settings.ts";
import { RateLimiter, rateLimit } from "../rateLimit.ts";
import { handle } from "./handle.ts";
import { setAudit } from "../admin/audit.ts";
import { chatLink, notifyChat, plain, publicOrigin, type FetchFn } from "../notify/chat.ts";
import {
  cancelDonation, claimDonation, createDonation, createManualDonation, decideDonation, deleteDonation, listAdmin, listMine, loadBoard, parseDonationInput, parseManualDonation, parseRejectReason,
} from "../donations/donations.ts";
import { DONATION_FILTERS, type AdminDonation, type DonationBoard, type DonationFilter, type DonationMsg, type DonationView } from "../../shared/donations.ts";
import { formatVnd } from "../../shared/notify.ts";

export interface DonationDeps {
  auth: Auth;
  sql: Sql;
  /** Bảng vinh danh đổi (admin xác nhận / từ chối): room gửi cho mọi người. */
  onChanged?: (m: DonationMsg) => void;
  fetch?: FetchFn;
  /** Test truyền giới hạn riêng. Mặc định 10 lần tạo mã / phút mỗi người. */
  limits?: { create?: RateLimiter };
}

const userOf = (req: Request) => (req as AuthedRequest).user;
const idOf = (req: Request) => parseId(String(req.params.id));

// Memo 2 giây cho bảng vinh danh công khai (nhiều người mở chợ cùng lúc không đập DB); đổi thì xóa.
let boardCache: { at: number; board: Promise<DonationBoard> } | null = null;
export function invalidateBoard() { boardCache = null; }
function cachedBoard(sql: Sql): Promise<DonationBoard> {
  if (boardCache && Date.now() - boardCache.at < 2000) return boardCache.board;
  const board = loadSettings(sql).then((s) => loadBoard(sql, s.donation));
  boardCache = { at: Date.now(), board };
  board.catch(() => { if (boardCache?.board === board) boardCache = null; });
  return board;
}

function donationText(v: DonationView, email: string, origin: string): string {
  return [
    `♥ *Ủng hộ ${v.code} cần kiểm tra chuyển khoản*`,
    `${v.anonymous ? `${plain(v.name)} (${email}) — muốn *ẩn danh* trên bảng vinh danh` : `*${plain(v.name)}* (${email})`} báo đã chuyển *${formatVnd(v.amount)}* (nội dung: ${v.code}).`,
    `Kiểm tra tài khoản quỹ rồi xác nhận ở tab Ủng hộ: ${chatLink(origin, "/admin/", "Quản trị chợ")}`,
  ].join("\n");
}

/** Route công khai (bảng vinh danh) và của người đã đăng nhập (tạo mã, xem lượt của mình, báo đã chuyển). */
export function donationApiRoutes(app: Application, d: DonationDeps) {
  app.get("/api/donations/board", handle(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await cachedBoard(d.sql));
  }));

  const r = express.Router();
  r.use(d.auth.required, express.json({ limit: "4kb" }));
  const createLimit = rateLimit(d.limits?.create ?? new RateLimiter(10));
  r.post("/", createLimit, handle(async (req, res) => {
    if (!canBid(userOf(req).email)) { res.status(403).json({ error: bidDeniedMessage() }); return; }
    const s = await loadSettings(d.sql);
    if (!s.donation.enabled) throw new ValidationError("Ủng hộ quỹ đang tắt");
    res.status(201).json(await createDonation(d.sql, userOf(req), parseDonationInput(req.body), s.donation.payment));
  }));
  r.get("/mine", handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ donations: await listMine(d.sql, userOf(req).id, (await loadSettings(d.sql)).donation.payment) });
  }));
  r.post("/:id/claim", handle(async (req, res) => {
    const s = await loadSettings(d.sql);
    const { view, changed } = await claimDonation(d.sql, userOf(req).id, idOf(req), s.donation.payment);
    if (changed) notifyChat(s.donationWebhook, donationText(view, userOf(req).email, publicOrigin(req)), d.fetch);
    res.json(view);
  }));
  // Tự hủy mã chưa chuyển (nhả chỗ trong giới hạn DONATION_OPEN_MAX lượt đang mở). Mã chờ quá 48 giờ cũng tự hủy (khi đọc / tạo).
  r.post("/:id/cancel", handle(async (req, res) => {
    res.json(await cancelDonation(d.sql, userOf(req).id, idOf(req), (await loadSettings(d.sql)).donation.payment));
  }));
  app.use("/api/donations", r);
}

/** Gắn vào router /api/admin (đã có auth.required + requireStaff + express.json): admin và cộng tác viên xác nhận. */
export function adminDonationRoutes(r: Router, d: { sql: Sql; onChanged?: (m: DonationMsg) => void }) {
  r.get("/donations", handle(async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const status = typeof q.status === "string" && q.status in DONATION_FILTERS ? (q.status as DonationFilter) : "open";
    const search = typeof q.q === "string" ? q.q.trim().slice(0, 80) : "";
    res.json({ donations: await listAdmin(d.sql, status, search), board: await loadBoard(d.sql, (await loadSettings(d.sql)).donation, true) });
  }));
  // Bảng vinh danh đổi → room gửi cho mọi người (kèm lời cảm ơn khi có lượt vừa được xác nhận).
  const broadcast = async (row: AdminDonation, thanks: boolean) => {
    invalidateBoard();
    const vis = (await loadSettings(d.sql)).donation;
    const board = await loadBoard(d.sql, vis);
    const thank = { name: row.anonymous ? null : row.name, amount: vis.showAmounts ? row.amount : null };
    d.onChanged?.({ board, ...(thanks ? { thank } : {}) });
  };
  // Thêm tay (người chuyển qua QR mà không tạo mã trong chợ): vào thẳng "Đã xác nhận".
  r.post("/donations", handle(async (req, res) => {
    const row = await createManualDonation(d.sql, parseManualDonation(req.body), userOf(req).id);
    await broadcast(row, true);
    res.status(201).json(row);
  }));
  const decide = (action: "confirm" | "reject") => handle(async (req, res) => {
    const reason = action === "reject" ? parseRejectReason(req.body) : "";
    const row = await decideDonation(d.sql, idOf(req), action, userOf(req).id, reason);
    await broadcast(row, action === "confirm");
    res.json(row);
  });
  // Xóa hẳn (dọn dữ liệu thử): chỉ admin, mọi trạng thái; lượt đã xác nhận thì bảng vinh danh cập nhật (không có lời cảm ơn).
  r.delete("/donations/:id", requireRole("admin"), handle(async (req, res) => {
    const row = await deleteDonation(d.sql, idOf(req));
    setAudit(res, { target: row.code, detail: { name: row.name, email: row.email, amount: row.amount, status: row.status } });
    if (row.status === "confirmed") await broadcast(row, false);
    res.status(204).end();
  }));
  r.post("/donations/:id/confirm", decide("confirm"));
  r.post("/donations/:id/reject", decide("reject"));
}
