import { api, serverNow } from "../api.ts";
import { EMPTY_AUCTION, minBid, type AuctionEvent, type AuctionMessage, type AuctionPublic, type LotPublic, type WonLot } from "../../../shared/auction.ts";

/**
 * Trạng thái đấu giá phía client: tải một lần khi vào chợ (GET /api/auctions), sau đó cập nhật bằng tin "auction" từ room
 * (server chỉ gửi khi có đổi). Món đã thắng của mình (GET /api/auctions/won) cho giỏ hàng / "Đơn của tôi".
 */

let state: AuctionPublic = EMPTY_AUCTION;
let won: WonLot[] = [];
const listeners = new Set<() => void>();
const eventListeners = new Set<(e: AuctionEvent, s: AuctionPublic) => void>();
const wonListeners = new Set<() => void>();

export const auctionState = () => state;
export const wonLots = () => won;
/** Món thắng chưa thanh toán (đếm vào nút Giỏ). */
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

/** Tải trạng thái (vào chợ, vào lại phòng). Lỗi → giữ trạng thái cũ. */
export async function loadAuction(): Promise<void> {
  try { set(await api<AuctionPublic>("/api/auctions", { auth: false })); } catch { /* server cũ / không có đấu giá */ }
}

/** Tin "auction" từ room. */
export function applyAuctionMessage(m: AuctionMessage) {
  if (!m || typeof m !== "object" || !m.state) return;
  set(m.state);
  if (m.event) for (const fn of eventListeners) fn(m.event, m.state);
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

/** Món có id này trong trạng thái hiện tại (đang đấu / sắp tới / vừa chốt). */
export function findLot(id: number): LotPublic | null {
  const s = state;
  return [s.live, ...s.upcoming, s.lastResult].find((l) => l?.id === id) ?? null;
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

export { minBid };

// ---- định dạng ----
export const vnd = (n: number) => n.toLocaleString("vi-VN") + " đ";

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
