/**
 * Đấu giá: luật thuần (không I/O) + kiểu dữ liệu dùng chung server / client.
 * Thiết kế: docs/superpowers/specs/2026-11-29-auction-design.md.
 */
import { parsePaymentInfo, type PaymentInfo } from "./orders.ts";
import { formatVnd } from "./money.ts";

export const LOT_TITLE_MAX = 80;
export const LOT_DESC_MAX = 1000;
export const LOT_IMAGES_MAX = 5;
export const PRICE_MAX = 1_000_000_000;
export const STEP_MIN = 1_000;
export const STEP_MAX = 100_000_000;
/** Một lần trả tối đa giá hiện tại (hoặc khởi điểm) + chừng này bước: chặn gõ nhầm thừa số 0. */
export const BID_MAX_STEPS = 100;
export const DURATION_SEC = { min: 30, max: 86_400, default: 300 } as const;
export const EXTEND_SEC = { max: 600, default: 60 } as const;
export const RESULT_SEC = { min: 10, max: 120, default: 20 } as const;
export const CHAIN_GAP_SEC = { min: 10, max: 600, default: 30 } as const;
export const CANCEL_REASON_MAX = 200;
/** Số món chờ duyệt tối đa mỗi người dùng được có cùng lúc. */
export const SUBMIT_PENDING_MAX = 10;
/** Lý do admin từ chối một món đăng ký. */
export const REJECT_REASON_MAX = 200;
/** Lý do hủy kết quả (người thắng không thanh toán): bắt buộc, tối đa chừng này ký tự. */
export const VOID_REASON_MAX = 200;
/**
 * Lượt trả server NHẬN trước giờ kết thúc vẫn hợp lệ dù xử lý xong muộn hơn (đăng nhập, chờ kết nối DB…): bộ lập lịch chỉ chốt
 * món khi đã quá giờ kết thúc chừng này ms, để lượt trả bấm giây cuối không bị báo "Phiên đã kết thúc".
 */
export const BID_GRACE_MS = 3000;
/** Số lượt trả gần nhất gửi kèm trạng thái công khai. */
export const RECENT_BIDS = 5;
/** Số món "sắp đấu giá" trong trạng thái công khai. */
export const UPCOMING_MAX = 10;
/** Danh sách đầy đủ (GET /api/auctions/catalog): tối đa chừng này món sắp đấu và món đã đấu xong gần nhất. */
export const CATALOG_UPCOMING_MAX = 200;
export const CATALOG_PAST_MAX = 30;

export const AUCTION_DIR = "auction/";
export const AUCTION_IMAGE_RE = /^auction\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

export type LotStatus = "pending" | "rejected" | "draft" | "scheduled" | "live" | "ended" | "cancelled";
/** void = admin hủy kết quả vì người thắng không thanh toán (không còn người thắng; đấu lại / mời người giá cao kế tiếp được). */
export type LotResult = "sold" | "no_bids" | "reserve_not_met" | "void";
export const PAY_STATUSES = ["unpaid", "claimed", "paid", "delivered"] as const;
export type PayStatus = (typeof PAY_STATUSES)[number];

export const LOT_STATUS_LABEL: Record<LotStatus, string> = {
  pending: "Chờ duyệt", rejected: "Bị từ chối", draft: "Nháp", scheduled: "Sắp đấu giá", live: "Đang đấu giá", ended: "Đã kết thúc", cancelled: "Đã hủy",
};
export const LOT_RESULT_LABEL: Record<LotResult, string> = {
  sold: "Đã bán", no_bids: "Không có người trả giá", reserve_not_met: "Chưa đạt giá sàn", void: "Kết quả đã hủy",
};
export const PAY_STATUS_LABEL: Record<PayStatus, string> = {
  unpaid: "Chưa thanh toán", claimed: "Báo đã chuyển khoản", paid: "Đã thanh toán", delivered: "Đã giao",
};

// ---------------------------------------------------------------- luật

/** Phần trạng thái của món mà luật trả giá cần. currentPrice = null khi chưa ai trả. */
export interface BidState { startPrice: number; step: number; currentPrice: number | null; bidCount: number }

/** Giá thấp nhất được trả lúc này: lần đầu = khởi điểm, sau đó = giá hiện tại + 1 bước. */
export function minBid(s: BidState): number {
  return s.bidCount === 0 || s.currentPrice === null ? s.startPrice : s.currentPrice + s.step;
}

/** Giá cao nhất được trả trong một lần. */
export function maxBid(s: BidState): number {
  return Math.min(PRICE_MAX, (s.currentPrice ?? s.startPrice) + s.step * BID_MAX_STEPS);
}

/** Kiểm tra số tiền trả: null = hợp lệ; còn lại là lý do (tiếng Việt). `low` = thấp hơn giá tối thiểu (có thể do vừa có người trả). */
export function checkBid(s: BidState, amount: unknown): { ok: true } | { ok: false; error: string; low?: boolean } {
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) return { ok: false, error: "Số tiền không hợp lệ" };
  const min = minBid(s);
  if (amount < min) return { ok: false, low: true, error: `Giá thấp nhất bây giờ là ${vnd(min)}` };
  const max = maxBid(s);
  if (amount > max) return { ok: false, error: `Mỗi lần trả tối đa ${vnd(max)}` };
  return { ok: true };
}

/**
 * Giờ kết thúc sau một lần trả lúc nowMs: còn ≤ windowSec thì cộng thêm extendSec (cộng dồn: còn 40 s, cộng 60 s → 100 s).
 * windowSec = 0 hoặc extendSec = 0 → không cộng.
 */
export function extendEnd(endsAtMs: number, nowMs: number, windowSec: number, extendSec: number): number {
  if (windowSec <= 0 || extendSec <= 0) return endsAtMs;
  return endsAtMs - nowMs <= windowSec * 1000 ? endsAtMs + extendSec * 1000 : endsAtMs;
}

/** Kết quả khi hết giờ. Đúng bằng giá sàn là đạt. */
export function closeResult(s: { bidCount: number; currentPrice: number | null; reservePrice: number | null }): LotResult {
  if (s.bidCount === 0 || s.currentPrice === null) return "no_bids";
  if (s.reservePrice !== null && s.currentPrice < s.reservePrice) return "reserve_not_met";
  return "sold";
}

/**
 * Giờ mở thực tế của một món đã lên lịch: không sớm hơn giờ hẹn, và không sớm hơn lúc món trước chốt + khoảng hiện kết quả
 * (để màn hình kịp hiện người thắng và món tiếp theo).
 */
export function effectiveStart(startsAtMs: number, lastEndedAtMs: number | null, resultSec: number): number {
  return lastEndedAtMs === null ? startsAtMs : Math.max(startsAtMs, lastEndedAtMs + resultSec * 1000);
}

/** Bước giá gợi ý theo giá khởi điểm (admin vẫn sửa được). */
export function suggestStep(price: number): number {
  if (price < 100_000) return 5_000;
  if (price < 500_000) return 10_000;
  if (price < 2_000_000) return 50_000;
  if (price < 10_000_000) return 100_000;
  return 500_000;
}

/** Nội dung chuyển khoản của món đấu giá. */
export const payCode = (lotId: number) => `DG${lotId}`;

const vnd = formatVnd;

// ---------------------------------------------------------------- input của admin

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface LotInput {
  title: string;
  description: string;
  images: string[];
  startPrice: number;
  step: number;
  /** null = không đặt giá sàn */
  reservePrice: number | null;
  durationSec: number;
  extendWindowSec: number;
  extendSec: number;
}

// Ký tự điều khiển, ký tự định hướng / vô hình hay dùng để giả chữ.
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

function text(v: unknown, what: string, max: number, opts: { multiline?: boolean; required?: boolean }): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: `${what} phải là chuỗi` };
  if (BAD_CHARS.test(v)) return { ok: false, error: `${what} có ký tự không hợp lệ` };
  let t = v.normalize("NFC");
  t = opts.multiline
    ? t.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
    : t.replace(/\s+/g, " ").trim();
  if (opts.required && !t) return { ok: false, error: `Cần nhập ${what.toLowerCase()}` };
  if ([...t].length > max) return { ok: false, error: `${what} tối đa ${max} ký tự` };
  return { ok: true, value: t };
}

function int(v: unknown, what: string, min: number, max: number): ParseResult<number> {
  if (typeof v !== "number" || !Number.isInteger(v)) return { ok: false, error: `${what} phải là số nguyên` };
  if (v < min || v > max) return { ok: false, error: `${what} phải từ ${min.toLocaleString("vi-VN")} đến ${max.toLocaleString("vi-VN")}` };
  return { ok: true, value: v };
}

const LOT_KEYS: (keyof LotInput)[] = [
  "title", "description", "images", "startPrice", "step", "reservePrice", "durationSec", "extendWindowSec", "extendSec",
];

/** Kiểm tra món admin gửi lên (tạo: đủ trường; sửa: chỉ các trường gửi kèm). Giá sàn (nếu có) không thấp hơn giá khởi điểm. */
export function parseLotInput(body: unknown, mode: "create" | "update"): ParseResult<Partial<LotInput>> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body phải là JSON object" };
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!(LOT_KEYS as string[]).includes(k)) return { ok: false, error: `Không có trường "${k.slice(0, 40)}"` };
  const out: Partial<LotInput> = {};
  const has = (k: keyof LotInput) => b[k] !== undefined;
  const need = (k: keyof LotInput) => mode === "create" && !has(k);

  if (need("title")) return { ok: false, error: "Cần nhập tên" };
  if (has("title")) { const r = text(b.title, "Tên", LOT_TITLE_MAX, { required: true }); if (!r.ok) return r; out.title = r.value; }
  if (has("description")) { const r = text(b.description, "Mô tả", LOT_DESC_MAX, { multiline: true }); if (!r.ok) return r; out.description = r.value; }
  else if (mode === "create") out.description = "";
  if (has("images")) {
    const v = b.images;
    if (!Array.isArray(v) || v.length > LOT_IMAGES_MAX) return { ok: false, error: `Tối đa ${LOT_IMAGES_MAX} ảnh` };
    if (!v.every((p) => typeof p === "string" && AUCTION_IMAGE_RE.test(p))) return { ok: false, error: "Đường dẫn ảnh không hợp lệ" };
    if (new Set(v).size !== v.length) return { ok: false, error: "Ảnh bị trùng" };
    out.images = v as string[];
  } else if (mode === "create") out.images = [];
  if (need("startPrice")) return { ok: false, error: "Cần nhập giá khởi điểm" };
  if (has("startPrice")) { const r = int(b.startPrice, "Giá khởi điểm", 0, PRICE_MAX); if (!r.ok) return r; out.startPrice = r.value; }
  if (need("step")) return { ok: false, error: "Cần nhập bước giá" };
  if (has("step")) { const r = int(b.step, "Bước giá", STEP_MIN, STEP_MAX); if (!r.ok) return r; out.step = r.value; }
  if (b.reservePrice === null) out.reservePrice = null;
  else if (has("reservePrice")) { const r = int(b.reservePrice, "Giá sàn", 0, PRICE_MAX); if (!r.ok) return r; out.reservePrice = r.value; }
  else if (mode === "create") out.reservePrice = null;
  if (has("durationSec")) { const r = int(b.durationSec, "Thời lượng (giây)", DURATION_SEC.min, DURATION_SEC.max); if (!r.ok) return r; out.durationSec = r.value; }
  else if (mode === "create") out.durationSec = DURATION_SEC.default;
  if (has("extendWindowSec")) { const r = int(b.extendWindowSec, "Cửa sổ cộng giờ (giây)", 0, EXTEND_SEC.max); if (!r.ok) return r; out.extendWindowSec = r.value; }
  else if (mode === "create") out.extendWindowSec = EXTEND_SEC.default;
  if (has("extendSec")) { const r = int(b.extendSec, "Thời gian cộng thêm (giây)", 0, EXTEND_SEC.max); if (!r.ok) return r; out.extendSec = r.value; }
  else if (mode === "create") out.extendSec = EXTEND_SEC.default;
  if (mode === "update" && !Object.keys(out).length) return { ok: false, error: "Không có gì để sửa" };
  return { ok: true, value: out };
}

/** Giá sàn phải ≥ giá khởi điểm (kiểm tra sau khi ghép với bản đã lưu khi sửa một phần). */
export function reserveProblem(startPrice: number, reservePrice: number | null): string | null {
  return reservePrice !== null && reservePrice < startPrice ? "Giá sàn không được thấp hơn giá khởi điểm" : null;
}

// ---------------------------------------------------------------- món người dùng đăng ký

/** Phần người dùng tự khai khi đăng ký món; bước giá, giá sàn, thời lượng do hệ thống đặt (submissionDefaults), admin chỉnh sau. */
export interface SubmissionInput {
  title: string;
  description: string;
  images: string[];
  startPrice: number;
  /** Tài khoản nhận lại phần giá khởi điểm; null = chưa khai */
  payout: PaymentInfo | null;
}

const SUBMISSION_KEYS: (keyof SubmissionInput)[] = ["title", "description", "images", "startPrice", "payout"];

/** Kiểm tra món người dùng đăng ký (tạo: cần tên, 1–5 ảnh, giá khởi điểm; sửa: chỉ các trường gửi kèm). Khóa lạ → lỗi. */
export function parseSubmissionInput(body: unknown, mode: "create" | "update"): ParseResult<Partial<SubmissionInput>> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body phải là JSON object" };
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!(SUBMISSION_KEYS as string[]).includes(k)) return { ok: false, error: `Không có trường "${k.slice(0, 40)}"` };
  const out: Partial<SubmissionInput> = {};
  const has = (k: keyof SubmissionInput) => b[k] !== undefined;
  const need = (k: keyof SubmissionInput) => mode === "create" && !has(k);

  if (need("title")) return { ok: false, error: "Cần nhập tên" };
  if (has("title")) { const r = text(b.title, "Tên", LOT_TITLE_MAX, { required: true }); if (!r.ok) return r; out.title = r.value; }
  if (has("description")) { const r = text(b.description, "Mô tả", LOT_DESC_MAX, { multiline: true }); if (!r.ok) return r; out.description = r.value; }
  else if (mode === "create") out.description = "";
  if (need("images")) return { ok: false, error: "Cần ít nhất 1 ảnh" };
  if (has("images")) {
    const v = b.images;
    if (!Array.isArray(v) || v.length < 1 || v.length > LOT_IMAGES_MAX) return { ok: false, error: `Cần từ 1 đến ${LOT_IMAGES_MAX} ảnh` };
    if (!v.every((p) => typeof p === "string" && AUCTION_IMAGE_RE.test(p))) return { ok: false, error: "Đường dẫn ảnh không hợp lệ" };
    if (new Set(v).size !== v.length) return { ok: false, error: "Ảnh bị trùng" };
    out.images = v as string[];
  }
  if (need("startPrice")) return { ok: false, error: "Cần nhập giá khởi điểm" };
  if (has("startPrice")) { const r = int(b.startPrice, "Giá khởi điểm", 0, PRICE_MAX); if (!r.ok) return r; out.startPrice = r.value; }
  if (b.payout === null) out.payout = null;
  else if (has("payout")) { const r = parsePaymentInfo(b.payout, "Tài khoản nhận tiền"); if (!r.ok) return r; out.payout = r.value; }
  else if (mode === "create") out.payout = null;
  if (mode === "update" && !Object.keys(out).length) return { ok: false, error: "Không có gì để sửa" };
  return { ok: true, value: out };
}

/** Thông số đấu giá mặc định cho món người dùng đăng ký: bước giá gợi ý, không giá sàn, thời lượng / cộng giờ mặc định. */
export function submissionDefaults(startPrice: number): Pick<LotInput, "step" | "reservePrice" | "durationSec" | "extendWindowSec" | "extendSec"> {
  return {
    step: suggestStep(startPrice), reservePrice: null,
    durationSec: DURATION_SEC.default, extendWindowSec: EXTEND_SEC.default, extendSec: EXTEND_SEC.default,
  };
}

/** Chia tiền món người dùng đăng ký: người đăng nhận lại tối đa giá khởi điểm, phần vượt là tiền từ thiện. */
export function ownerSplit(finalPrice: number, startPrice: number): { owner: number; charity: number } {
  const owner = Math.min(startPrice, finalPrice);
  return { owner, charity: finalPrice - owner };
}

/** Món của tôi (người đăng ký) như chính họ thấy. */
export interface MySubmission {
  id: number;
  title: string;
  description: string;
  images: string[];
  startPrice: number;
  payout: PaymentInfo | null;
  status: LotStatus;
  rejectReason: string | null;
  startsAt: string | null;
  result: LotResult | null;
  finalPrice: number | null;
  payStatus: PayStatus | null;
  ownerPaidAt: string | null;
  submittedAt: string;
}

// ---------------------------------------------------------------- dữ liệu gửi ra

export interface PersonRef { id: string; name: string }
export interface BidView { name: string; amount: number; at: string }

/** Một món như mọi người thấy. KHÔNG có giá sàn (chỉ reserveMet); món chưa mở không có cả giá khởi điểm / bước giá. */
export interface LotPublic {
  id: number;
  title: string;
  description: string;
  images: string[];
  /** null = món chưa mở đấu giá: giá khởi điểm / bước giá giữ kín tới lúc bắt đầu (giao diện hiện "xxxx đ") */
  startPrice: number | null;
  step: number | null;
  durationSec: number;
  extendWindowSec: number;
  extendSec: number;
  status: LotStatus;
  startsAt: string | null;
  endsAt: string | null;
  endedAt: string | null;
  currentPrice: number | null;
  bidCount: number;
  leader: PersonRef | null;
  /** null = món không đặt giá sàn */
  reserveMet: boolean | null;
  recentBids: BidView[];
  result: LotResult | null;
  cancelReason: string | null;
  winner: PersonRef | null;
  finalPrice: number | null;
}

export interface AuctionPublic {
  live: LotPublic | null;
  /** scheduled, theo giờ hẹn rồi thứ tự admin xếp */
  upcoming: LotPublic[];
  /** tổng số món sắp đấu (upcoming chỉ gửi UPCOMING_MAX món đầu); server cũ không có → dùng upcoming.length */
  upcomingTotal?: number;
  /** món vừa chốt / hủy khi đang live gần nhất (để hiện người thắng) */
  lastResult: LotPublic | null;
  /** ISO: tới lúc này màn hình còn hiện kết quả; null = không còn */
  resultUntil: string | null;
  /**
   * Số thứ tự của bản trạng thái (tăng dần, bắt đầu từ giờ server khởi động tính bằng ms). Client bỏ tin có seq ≤ tin đã áp
   * dụng (tin đọc DB trước đến muộn hơn). Server cũ không có → luôn áp dụng.
   */
  seq?: number;
}

export const EMPTY_AUCTION: AuctionPublic = { live: null, upcoming: [], upcomingTotal: 0, lastResult: null, resultUntil: null };

/** Danh sách đấu giá đầy đủ cho người xem (popup "Xem tất cả"). Không có lượt trả kèm theo. */
export interface AuctionCatalog {
  /** scheduled, cùng thứ tự với AuctionPublic.upcoming, tối đa CATALOG_UPCOMING_MAX */
  upcoming: LotPublic[];
  /** đã chốt hoặc bị hủy khi đang đấu, mới nhất trước, tối đa CATALOG_PAST_MAX */
  past: LotPublic[];
}

/** Việc vừa xảy ra (để client ghi vào khung chat, mở popup chúc mừng…). Kết quả chốt nằm ở state.lastResult. */
export type AuctionEvent =
  | { type: "bid"; lotId: number; name: string; amount: number; extended: boolean }
  | { type: "start"; lotId: number; title: string }
  | { type: "end"; lotId: number }
  | { type: "cancel"; lotId: number }
  | { type: "update" };

/**
 * Tin "auction" server gửi vào mọi room mỗi khi đấu giá đổi (~1–2 KB, chỉ khi có đổi). Nhiều lần đổi sát nhau được gộp làm một
 * tin: events = mọi việc đã xảy ra theo thứ tự, event = việc cuối cùng (client cũ chỉ đọc event). seq = state.seq.
 */
export interface AuctionMessage { state: AuctionPublic; event: AuctionEvent; events?: AuctionEvent[]; seq?: number }

/** Món người dùng đã thắng (giỏ hàng / "Đơn của tôi"). */
export interface WonLot {
  lot: LotPublic;
  payStatus: PayStatus;
  payCode: string;
  /** Tài khoản công ty nhận tiền; null = admin chưa cài */
  payment: PaymentInfo | null;
}

/** Món như admin thấy: đủ thông tin (giá sàn, giờ hẹn, người thắng, thanh toán). */
export interface AdminLot extends LotPublic {
  /** admin luôn thấy giá, kể cả món chưa mở */
  startPrice: number;
  step: number;
  reservePrice: number | null;
  sort: number;
  startedAt: string | null;
  winnerEmail: string | null;
  payStatus: PayStatus | null;
  payCode: string | null;
  claimedAt: string | null;
  paidAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  /** Hủy kết quả (người thắng không thanh toán): lý do, lúc hủy, số người thắng đã bị hủy của món này. */
  voidReason: string | null;
  voidedAt: string | null;
  voidCount: number;
  /** Món do người dùng đăng ký (null nếu admin tạo). */
  submittedBy: { id: string; name: string; email: string } | null;
  ownerPayout: PaymentInfo | null;
  rejectReason: string | null;
  submittedAt: string | null;
  ownerPaidAt: string | null;
}

export interface AdminBidView { id: number; userId: string; name: string; email: string; amount: number; at: string }
