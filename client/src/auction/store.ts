import { api, serverNow } from "../api.ts";
import { formatVnd } from "../../../shared/money.ts";
import {
  EMPTY_AUCTION, LOT_RESULT_LABEL, maxBid as maxBidOf, minBid as minBidOf,
  type AuctionCatalog, type BidState, type AuctionEvent, type AuctionMessage, type AuctionPublic, type LotPublic, type WonLot,
} from "../../../shared/auction.ts";

/**
 * Trạng thái đấu giá phía client: tải một lần khi vào chợ (GET /api/auctions), sau đó cập nhật bằng tin "auction" từ room
 * (server chỉ gửi khi có đổi). Món đã thắng của mình (GET /api/auctions/won) cho giỏ hàng / "Đơn của tôi".
 */

let state: AuctionPublic = EMPTY_AUCTION;
/** seq của bản trạng thái đã áp dụng gần nhất: tin đến muộn (đọc DB trước) có seq nhỏ hơn thì bỏ. */
let lastSeq = -Infinity;
let won: WonLot[] = [];
/** Danh sách đầy đủ lần tải gần nhất (popup "Xem tất cả"); chỉ tải khi mở popup. */
let catalog: AuctionCatalog = { upcoming: [], past: [] };
const listeners = new Set<() => void>();
const eventListeners = new Set<(e: AuctionEvent, s: AuctionPublic) => void>();
const wonListeners = new Set<() => void>();

export const auctionState = () => state;
export const wonLots = () => won;
/** Món thắng chưa thanh toán (đếm vào nút Giỏ, lời nhắc khi vào chợ). */
export const unpaidWonCount = () => won.filter((w) => w.payStatus === "unpaid").length;

export function onAuctionChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function onAuctionEvent(fn: (e: AuctionEvent, s: AuctionPublic) => void): () => void {
  eventListeners.add(fn); return () => { eventListeners.delete(fn); };
}
export function onWonChange(fn: () => void): () => void { wonListeners.add(fn); return () => { wonListeners.delete(fn); }; }

function set(s: AuctionPublic) {
  state = s;
  for (const fn of listeners) fn();
}

/**
 * Có nên áp dụng bản trạng thái mang seq này không (và ghi nhận nếu có). Tin room: phải mới hơn hẳn; GET (vào chợ / vào lại
 * phòng): bằng cũng được (cùng bản, hoặc bản đọc lại khi hết khoảng hiện kết quả). Không có seq (server cũ) → luôn áp dụng.
 */
export function acceptSeq(seq: number | undefined, fromRoom: boolean): boolean {
  if (typeof seq !== "number") return true;
  if (fromRoom ? seq <= lastSeq : seq < lastSeq) return false;
  lastSeq = seq;
  return true;
}

/** Tải trạng thái (vào chợ, vào lại phòng). Lỗi → giữ trạng thái cũ. */
export async function loadAuction(): Promise<AuctionPublic> {
  try {
    const s = await api<AuctionPublic>("/api/auctions", { auth: false });
    if (acceptSeq(s.seq, false)) set(s);
  } catch { /* server cũ / không có đấu giá */ }
  return state;
}

/** Phát tin cho người nghe sự kiện mà không qua room (trang /auction khi phải poll: tự nhận ra thay đổi). */
export function emitAuctionEvent(e: AuctionEvent, s: AuctionPublic) {
  for (const fn of eventListeners) fn(e, s);
}

/** Tải danh sách đầy đủ (mọi món sắp đấu + món đã xong gần nhất). Lỗi → ném ra cho popup báo. */
export async function loadCatalog(): Promise<AuctionCatalog> {
  catalog = await api<AuctionCatalog>("/api/auctions/catalog", { auth: false });
  return catalog;
}

/** Tổng số món sắp đấu (state chỉ gửi kèm 10 món đầu). */
export const upcomingTotal = (s = state) => Math.max(s.upcomingTotal ?? 0, s.upcoming.length);

/** Tin "auction" từ room. Tin cũ hơn bản đang có (seq nhỏ hơn) bị bỏ; tin gộp nhiều việc thì báo từng việc theo thứ tự. */
export function applyAuctionMessage(m: AuctionMessage) {
  if (!m || typeof m !== "object" || !m.state) return;
  if (!acceptSeq(m.seq ?? m.state.seq, true)) return;
  set(m.state);
  const events = Array.isArray(m.events) && m.events.length ? m.events : m.event ? [m.event] : [];
  for (const e of events) for (const fn of eventListeners) fn(e, m.state);
}

/** Món thắng của mình; chưa đăng nhập → rỗng. */
export async function loadWon(loggedIn: boolean): Promise<void> {
  if (!loggedIn) { won = []; } else {
    try { won = (await api<{ lots: WonLot[] }>("/api/auctions/won")).lots; } catch { return; }
  }
  for (const fn of wonListeners) fn();
}

export function replaceWon(w: WonLot) {
  won = won.map((x) => (x.lot.id === w.lot.id ? w : x));
  for (const fn of wonListeners) fn();
}

/** Món có id này trong trạng thái hiện tại (đang đấu / sắp tới / vừa chốt), không có thì trong danh sách đầy đủ đã tải. */
export function findLot(id: number): LotPublic | null {
  const s = state;
  return [s.live, ...s.upcoming, s.lastResult, ...catalog.upcoming, ...catalog.past].find((l) => l?.id === id) ?? null;
}

/** Kết quả một món đã xong: "🏆 Bạn thắng · 1.200.000 đ", "Đã hủy: …", "Không có người trả giá"… */
export function outcomeText(l: LotPublic, meId: string | null): string {
  if (l.status === "cancelled") return `Đã hủy${l.cancelReason ? ": " + l.cancelReason : ""}`;
  if (l.result === "void") return "Kết quả đã hủy (người thắng không thanh toán)";
  if (l.result === "sold") return `🏆 ${l.winner?.id === meId ? "Bạn" : l.winner?.name} thắng · ${vnd(l.finalPrice ?? 0)}`;
  return l.result ? LOT_RESULT_LABEL[l.result] : "Đã kết thúc";
}

/** Đang trong khoảng hiện kết quả (vừa chốt, món kế tiếp chưa mở). */
export const showingResult = (s = state) => !s.live && !!s.lastResult && !!s.resultUntil && Date.parse(s.resultUntil) > serverNow();

/** Món kế tiếp (sắp mở sớm nhất). */
export const nextLot = (s = state) => s.upcoming[0] ?? null;

export class BidError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Trả giá. Lỗi (giá thấp vì vừa có người trả, hết giờ…) → BidError với lý do tiếng Việt. */
export async function placeBid(lotId: number, amount: number): Promise<void> {
  try {
    await api(`/api/auctions/${lotId}/bids`, { method: "POST", body: JSON.stringify({ amount }) });
  } catch (e) {
    const status = (e as { status?: number }).status ?? 0;
    throw new BidError(status === 429 ? "Bạn trả giá quá nhanh, đợi vài giây" : (e as Error).message, status);
  }
}

/** Giá để tính lượt trả. Chỉ món đang đấu mới gọi tới (món đã mở luôn có giá; null chỉ ở món chưa mở). */
const bidState = (l: LotPublic): BidState =>
  ({ startPrice: l.startPrice ?? 0, step: l.step ?? 0, currentPrice: l.currentPrice, bidCount: l.bidCount });
export const minBid = (l: LotPublic) => minBidOf(bidState(l));
export const maxBid = (l: LotPublic) => maxBidOf(bidState(l));

// ---- định dạng ----
export const vnd = formatVnd;
/** Giá món chưa mở đấu giá bị server giấu (null) → "xxxx đ". */
export const HIDDEN_PRICE = "xxxx đ";
export const price = (n: number | null) => (n === null ? HIDDEN_PRICE : vnd(n));
/** Ghi chú cạnh giá bị giấu. */
export const HIDDEN_PRICE_NOTE = "Giá công bố khi bắt đầu đấu giá";

/** "4:05", "1:02:03" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : String(m)) + ":" + String(r).padStart(2, "0");
}

/** Giờ mở của món sắp tới: "sau 3 phút", "20:05", "20:05 · 02/12", "sắp bắt đầu". */
export function startLabel(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso), d = t - serverNow();
  if (d <= 0) return "sắp bắt đầu";
  if (d < 10 * 60_000) return `sau ${clock(d)}`;
  const hm = new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
  const sameDay = new Date(t).toDateString() === new Date(serverNow()).toDateString();
  return sameDay ? hm : `${hm} · ${new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" })}`;
}
