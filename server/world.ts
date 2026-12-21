import { BOUNDS, MIN_ROWS, boundsForRows, type Bounds } from "../shared/config.ts";
import { walkArea, type Walk } from "../shared/stage.ts";
import type { Auth } from "./auth.ts";
import { SellerHeartbeats } from "./presence.ts";
import type { AuctionMessage } from "../shared/auction.ts";
import type { OrderNoticeMsg } from "../shared/notify.ts";
import type { DonationMsg } from "../shared/donations.ts";
import type { ShoutMsg } from "../shared/shout.ts";
import type { UserNotice } from "../shared/userNotice.ts";
import { DEFAULT_BOTS, DEFAULT_GAMES, type BotSettings, type GameToggles } from "../shared/settings.ts";

/** Sạp đã có người bán: ô (để tính ghế) và user id của người bán. Chỉ ở server, không gửi ra ngoài. */
export interface StallOwner { slot: number; userId: string }

/**
 * Trạng thái thế giới dùng chung cho mọi room; bounds (lối đi giữa chợ) và walk (lối đi + sân trước + bậc + sàn sân khấu,
 * shared/stage.ts) cập nhật khi catalog đổi số hàng.
 * auth/allowGuests do server/index.ts đặt lúc khởi động (room kiểm tra đăng nhập khi vào).
 */
export const world: {
  bounds: Bounds;
  /** Vùng đi được (shared/stage.ts Walk: các hình chữ nhật trừ các khối). Luôn là cùng một object (sửa tại chỗ). */
  walk: Walk;
  auth: Auth | null; allowGuests: boolean; stallOwners: Map<number, StallOwner>;
  /** Người bán đang mở trang /seller (POST /api/seller/presence). */
  sellerHeartbeats: SellerHeartbeats;
  /** Số hàng sạp của dãy (theo catalog). */
  rows: number;
  /** Bot dạo chợ (cài đặt admin, nạp cùng catalog): room thêm / bớt bot cho khớp ở nhịp kế tiếp. */
  bots: BotSettings;
  /** Trò chơi đang bật (cài đặt công khai, nạp cùng catalog): room từ chối vào chơi trò đang tắt. */
  games: GameToggles;
} = {
  bounds: { ...BOUNDS }, walk: walkArea(MIN_ROWS), auth: null, allowGuests: false, stallOwners: new Map(), sellerHeartbeats: new SellerHeartbeats(),
  rows: MIN_ROWS, bots: { ...DEFAULT_BOTS }, games: { ...DEFAULT_GAMES },
};

export function setRows(rows: number) {
  world.rows = rows;
  Object.assign(world.bounds, boundsForRows(rows));
  Object.assign(world.walk, walkArea(rows));
}

/** Cập nhật chủ sạp (sau mỗi lần nạp catalog). Trả true nếu nội dung đổi → room cần đồng bộ lại người bán. */
export function setStallOwners(next: Map<number, StallOwner>): boolean {
  const cur = world.stallOwners;
  const same = cur.size === next.size &&
    [...next].every(([id, o]) => cur.get(id)?.slot === o.slot && cur.get(id)?.userId === o.userId);
  world.stallOwners = next;
  return !same;
}

const catalogListeners = new Set<() => void>();

/** Room đăng ký để được báo khi catalog (sạp) đổi. Trả về hàm hủy đăng ký. */
export function onCatalogChanged(fn: () => void): () => void {
  catalogListeners.add(fn);
  return () => { catalogListeners.delete(fn); };
}

export function catalogChanged() {
  for (const fn of catalogListeners) fn();
}

const presenceListeners = new Set<() => void>();

/** Room đăng ký để được báo khi một người bán vừa online ở trang /seller. Trả về hàm hủy đăng ký. */
export function onSellerOnline(fn: () => void): () => void {
  presenceListeners.add(fn);
  return () => { presenceListeners.delete(fn); };
}

/** Trang /seller vừa ping: ghi lại; nếu sạp vừa chuyển sang online thì báo room cập nhật presence ngay. */
export function sellerPing(stallId: number, userId: string): void {
  if (world.sellerHeartbeats.touch(stallId, userId)) for (const fn of presenceListeners) fn();
}

const auctionListeners = new Set<(msg: AuctionMessage) => void>();

/** Room đăng ký để được báo khi đấu giá đổi (trả giá, mở, chốt, admin sửa). Trả về hàm hủy đăng ký. */
export function onAuctionChanged(fn: (msg: AuctionMessage) => void): () => void {
  auctionListeners.add(fn);
  return () => { auctionListeners.delete(fn); };
}

export function auctionChanged(msg: AuctionMessage) {
  for (const fn of auctionListeners) fn(msg);
}

/** Ô (slot) của từng sạp theo catalog hiện tại (mọi sạp, kể cả chưa có người bán): để biết sạp ở đâu khi có đơn. */
export const stallSlots = new Map<number, number>();
export function setStallSlots(stalls: readonly { id: number; slot: number }[]) {
  stallSlots.clear();
  for (const s of stalls) stallSlots.set(s.id, s.slot);
}

export interface Purchase { stallId: number; buyerId: string }
const purchaseListeners = new Set<(p: Purchase) => void>();

/** Room đăng ký để được báo khi có người đặt mua ở một sạp (phát tiếng thanh toán cho người đứng gần). */
export function onPurchase(fn: (p: Purchase) => void): () => void {
  purchaseListeners.add(fn);
  return () => { purchaseListeners.delete(fn); };
}

export function purchased(p: Purchase) {
  for (const fn of purchaseListeners) fn(p);
}

// ---- Đơn của sạp (mới / người mua báo đã chuyển khoản) → room báo chủ sạp đang ở trong chợ (popup) ----
const noticeListeners = new Set<(m: OrderNoticeMsg) => void>();

export function onOrderNotice(fn: (m: OrderNoticeMsg) => void): () => void {
  noticeListeners.add(fn);
  return () => { noticeListeners.delete(fn); };
}

export function orderNotice(m: OrderNoticeMsg) {
  for (const fn of noticeListeners) fn(m);
}

// ---- Ủng hộ: bảng vinh danh đổi (admin xác nhận / từ chối) → room gửi cho mọi người ----
const donationListeners = new Set<(m: DonationMsg) => void>();

export function onDonationsChanged(fn: (m: DonationMsg) => void): () => void {
  donationListeners.add(fn);
  return () => { donationListeners.delete(fn); };
}

export function donationsChanged(m: DonationMsg) {
  for (const fn of donationListeners) fn(m);
}

// ---- Thông báo tức thì: admin / cộng tác viên phát → room gửi cho mọi người đang trong chợ ----
const shoutListeners = new Set<(m: ShoutMsg) => void>();

export function onShout(fn: (m: ShoutMsg) => void): () => void {
  shoutListeners.add(fn);
  return () => { shoutListeners.delete(fn); };
}

export function shout(m: ShoutMsg) {
  for (const fn of shoutListeners) fn(m);
}

// ---- Đổi tên hiển thị (PATCH /api/me) → room đổi tên nhân vật đang ở trong chợ ngay ----
const renameListeners = new Set<(userId: string, name: string) => void>();

export function onRenamed(fn: (userId: string, name: string) => void): () => void {
  renameListeners.add(fn);
  return () => { renameListeners.delete(fn); };
}

export function renamed(userId: string, name: string) {
  for (const fn of renameListeners) fn(userId, name);
}

// ---- Tin riêng cho một tài khoản (đơn của người mua đổi trạng thái, thanh toán đấu giá…) → room gửi "notice" cho các phiên của họ ----
const userNoticeListeners = new Set<(userId: string, m: UserNotice) => void>();

export function onUserNotice(fn: (userId: string, m: UserNotice) => void): () => void {
  userNoticeListeners.add(fn);
  return () => { userNoticeListeners.delete(fn); };
}

export function userNotice(userId: string, m: UserNotice) {
  for (const fn of userNoticeListeners) fn(userId, m);
}
