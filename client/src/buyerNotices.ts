import { api } from "./api.ts";
import { onCartChange } from "./cart.ts";
import { showToast, type ToastItem } from "./orderToast.ts";
import { openMyOrders } from "./myOrders.ts";
import { loadWon, onWonChange, wonLots } from "./auction/store.ts";
import { openAuctionPayment } from "./auction/payment.ts";
import { ORDER_STATUS_LABEL, type OrderView } from "../../shared/orders.ts";
import { PAY_STATUS_LABEL } from "../../shared/auction.ts";
import { formatVnd } from "../../shared/notify.ts";
import { BUYER_ORDERS_REFRESH, type UserNotice } from "../../shared/userNotice.ts";

/**
 * Thông báo cho người mua / người thắng đấu giá đang ở trong chợ:
 *  - tin "notice" của room (người bán / admin đổi trạng thái đơn, admin đổi thanh toán / hủy kết quả / mời mua món đấu giá)
 *    → popup trên cùng (orderToast.ts), bấm để xem đơn / thanh toán;
 *  - vào chợ còn món đấu giá đã thắng chưa thanh toán → popup nhắc (mỗi tài khoản một lần mỗi lần tải trang);
 *  - chip "🧾 Đơn chờ (N)" trên thanh trên cùng: đơn của mình đang chờ chuyển khoản / chờ người bán xác nhận → "Đơn của tôi".
 */

/** Chip tự tải lại số đơn chờ mỗi chừng này ms khi đang có đơn chờ (người bán xác nhận / từ chối ở trang khác). */
const REFRESH_MS = 60_000;

const openWon = (lotId: number) => { void loadWon(true).then(() => openAuctionPayment(lotId)); };
const openOrders = () => { void openMyOrders(); };

/** Popup cho một tin "notice". */
export function noticeToast(n: UserNotice): ToastItem {
  if (n.kind === "order") {
    const key = "bo" + n.orderId;
    const open = openOrders;
    switch (n.status) {
      case "paid":
        return { key, tone: "paid", open, title: `✅ Đơn ${n.code} đã được người bán xác nhận`, body: `Sạp ${n.stall} đã nhận tiền. Bấm để xem đơn của bạn.` };
      case "completed":
        return { key, tone: "paid", open, title: `📦 Đơn ${n.code} đã giao xong`, body: `Sạp ${n.stall} · Cảm ơn bạn đã mua hàng!` };
      case "cancelled":
        return { key, tone: "new", open, title: `❌ Đơn ${n.code} đã bị người bán hủy`, body: n.reason ? `Lý do: ${n.reason}` : `Sạp ${n.stall}. Bấm để xem đơn của bạn.` };
      default:
        return { key, tone: "info", open, title: `🧾 Đơn ${n.code}: ${ORDER_STATUS_LABEL[n.status] ?? n.status}`, body: `Sạp ${n.stall}. Bấm để xem đơn của bạn.` };
    }
  }
  const key = "ba" + n.lotId;
  const money = n.amount !== null ? ` (${formatVnd(n.amount)})` : "";
  if (n.event === "void") {
    return { key, tone: "new", open: openOrders, title: `⚠️ Kết quả đấu giá "${n.title}" đã bị hủy`,
      body: "Món này không còn trong giỏ của bạn vì chưa thanh toán. Có nhầm lẫn thì liên hệ ban tổ chức." };
  }
  if (n.event === "offer") {
    return { key, tone: "new", open: () => openWon(n.lotId), title: `🎉 Bạn được mời mua "${n.title}"`,
      body: `Người thắng trước không thanh toán — bạn mua được với giá bạn đã trả${money}. Bấm để thanh toán.` };
  }
  switch (n.payStatus) {
    case "paid":
      return { key, tone: "paid", open: () => openWon(n.lotId), title: `✅ Đã nhận tiền món đấu giá "${n.title}"`, body: `Admin đã xác nhận thanh toán${money}. Cảm ơn bạn!` };
    case "delivered":
      return { key, tone: "paid", open: () => openWon(n.lotId), title: `📦 Món đấu giá "${n.title}" đã giao`, body: "Cảm ơn bạn đã tham gia đấu giá!" };
    default:
      return { key, tone: "info", open: () => openWon(n.lotId), title: `🔨 "${n.title}": ${n.payStatus ? PAY_STATUS_LABEL[n.payStatus] : "đã cập nhật"}`,
        body: "Admin vừa cập nhật trạng thái thanh toán. Bấm để xem." };
  }
}

/** Tin "notice" của room (server chỉ gửi cho đúng tài khoản). */
export function applyUserNotice(n: UserNotice): void {
  if (!n || typeof n !== "object" || (n.kind !== "order" && n.kind !== "auction")) return;
  showToast(noticeToast(n));
  if (n.kind === "auction") void loadWon(true); // giỏ / "Đơn của tôi" thấy trạng thái mới
  else dispatchEvent(new Event(BUYER_ORDERS_REFRESH)); // chip "Đơn chờ" (và nơi khác đang mở danh sách đơn) tải lại
}

// ---- chip "Đơn chờ" + lời nhắc món đấu giá chưa thanh toán ----
let meId: () => string | null = () => null;
let chip: HTMLButtonElement | null = null;
let openCount = 0;
let loadSeq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Tài khoản đã được nhắc món đấu giá chưa thanh toán (một lần mỗi lần tải trang). */
let remindedFor: string | null = null;

/** Lời nhắc khi vào chợ còn món đấu giá đã thắng chưa thanh toán. null = không cần nhắc. */
export function wonReminder(unpaid: { lotId: number }[]): ToastItem | null {
  if (!unpaid.length) return null;
  const one = unpaid.length === 1 ? unpaid[0].lotId : null;
  return {
    key: "won-unpaid", tone: "new", title: `🔨 Bạn có ${unpaid.length} món đấu giá đã thắng chưa thanh toán`,
    body: one !== null ? "Bấm để xem mã chuyển khoản." : "Bấm để xem và thanh toán.",
    open: one !== null ? () => openAuctionPayment(one) : openOrders,
  };
}

function paintChip() {
  if (!chip) return;
  chip.textContent = `🧾 Đơn chờ (${openCount})`;
  chip.classList.toggle("hidden", openCount === 0 || !meId());
}

/** Tải lại số đơn đang chờ của mình (chờ chuyển khoản / chờ người bán xác nhận). */
export async function refreshOpenOrders(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  const n = ++loadSeq;
  if (!chip || !meId()) { openCount = 0; paintChip(); return; }
  try {
    const { orders } = await api<{ orders: OrderView[] }>("/api/orders");
    if (n !== loadSeq) return;
    openCount = orders.filter((o) => o.status === "pending" || o.status === "claimed").length;
  } catch { if (n !== loadSeq) return; /* giữ số cũ */ }
  paintChip();
  if (openCount > 0) timer = setTimeout(() => { void refreshOpenOrders(); }, REFRESH_MS);
}

/** Đăng nhập / đổi tài khoản (main.ts gọi trong renderUserBox). Gọi trước mountBuyerNotices thì không làm gì. */
export function syncBuyerNotices(): void {
  if (!chip) return;
  void refreshOpenOrders();
}

/** Gắn chip "Đơn chờ" ngay trước `anchor` (nút Giỏ) và lời nhắc món đấu giá chưa thanh toán. Gọi một lần. */
export function mountBuyerNotices(opts: { meId: () => string | null; anchor: HTMLElement }): void {
  if (chip) return;
  meId = opts.meId;
  chip = document.createElement("button");
  chip.type = "button";
  chip.className = opts.anchor.className.replace(/\bhidden\b/g, "").trim() + " open-orders-chip hidden";
  chip.title = "Đơn của bạn đang chờ chuyển khoản / chờ người bán xác nhận";
  chip.addEventListener("click", openOrders);
  opts.anchor.before(chip);
  // Đặt hàng xong thì giỏ được xóa → có đơn mới đang chờ.
  onCartChange(() => { void refreshOpenOrders(); });
  addEventListener(BUYER_ORDERS_REFRESH, () => { void refreshOpenOrders(); });
  addEventListener("focus", () => { if (meId()) void refreshOpenOrders(); });
  onWonChange(() => {
    const id = meId();
    if (!id || remindedFor === id) return;
    remindedFor = id;
    const t = wonReminder(wonLots().filter((w) => w.payStatus === "unpaid").map((w) => ({ lotId: w.lot.id })));
    if (t) showToast(t);
  });
  void refreshOpenOrders();
}
