import "./toast.css";
import { formatVnd, type OrderNoticeMsg } from "../../shared/notify.ts";

/**
 * Popup báo đơn cho chủ sạp, xếp chồng ở trên cùng giữa màn hình (kiểu thông báo điện thoại).
 * Giữ nguyên tới khi người bán bấm ×, vuốt ngang, hoặc bấm vào (→ mở ngăn kéo Quản lý sạp, tab Đơn hàng).
 * Cùng một đơn: thông báo mới thay thông báo cũ (đơn mới → người mua báo đã chuyển khoản).
 */

/** Hiện tối đa chừng này popup; còn lại gộp thành một dòng "+N thông báo khác". */
const MAX_VISIBLE = 3;
/** Vuốt quá chừng này px (hoặc nhanh) thì tắt. */
const SWIPE_PX = 80;

export interface ToastItem {
  /** Khóa gộp: cùng khóa thì thay nội dung, không thêm popup. */
  key: string;
  tone: "new" | "paid" | "info" | "auction" | "shout";
  title: string;
  body: string;
  /** Bấm vào popup này: mặc định mở danh sách đơn của người bán (configureOrderToasts); popup của người mua tự đặt. */
  open?: () => void;
}

let root: HTMLDivElement | null = null;
let items: ToastItem[] = [];
let onOpen: () => void = () => {};

/** Bấm vào popup: mở danh sách đơn (main.ts truyền hàm mở ngăn kéo). */
export function configureOrderToasts(open: () => void): void {
  onOpen = open;
}

export function noticeToToast(m: OrderNoticeMsg): ToastItem {
  const what = `${m.qty} món · ${formatVnd(m.total)}`;
  return m.kind === "claimed"
    ? { key: "o" + m.orderId, tone: "paid", title: `💸 ${m.buyer} báo đã chuyển khoản`, body: `Đơn ${m.code} · ${what} — kiểm tra app ngân hàng rồi bấm "Đã nhận tiền"` }
    : { key: "o" + m.orderId, tone: "new", title: `🛒 Đơn mới từ ${m.buyer}`, body: `Đơn ${m.code} · ${what} — chờ người mua chuyển khoản` };
}

export function showToast(t: ToastItem): void {
  items = [t, ...items.filter((x) => x.key !== t.key)];
  paint();
}

export function clearToasts(): void {
  items = [];
  paint();
}

/** Tắt một popup theo khóa (popup tự hết hạn, ví dụ "Đang đấu giá"). */
export function dismissToast(key: string): void {
  if (items.some((x) => x.key === key)) dismiss(key);
}

function dismiss(key: string) {
  items = items.filter((x) => x.key !== key);
  paint();
}

function open() {
  clearToasts();
  onOpen();
}

/** Bấm một popup: popup có hành động riêng (người mua) thì chỉ tắt popup đó rồi chạy; còn lại như cũ (mở đơn của sạp). */
function openOne(t: ToastItem) {
  if (!t.open) { open(); return; }
  dismiss(t.key);
  t.open();
}

function paint() {
  if (!items.length) { root?.remove(); root = null; return; }
  if (!root) {
    root = document.createElement("div");
    root.className = "otoast-root";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Thông báo đơn hàng");
    document.body.append(root);
  }
  root.replaceChildren(...items.slice(0, MAX_VISIBLE).map(card));
  const more = items.length - MAX_VISIBLE;
  if (more > 0) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "otoast-more";
    b.textContent = `+${more} thông báo khác — xem đơn hàng`;
    // Các popup bị gộp đều là của người mua (có hành động riêng) → mở cái đầu tiên; còn lại như cũ (đơn của sạp).
    const extra = items.slice(MAX_VISIBLE);
    b.addEventListener("click", () => { if (extra.every((x) => x.open)) { clearToasts(); extra[0].open!(); } else open(); });
    root.append(b);
  }
}

function card(t: ToastItem): HTMLElement {
  const el = document.createElement("div");
  el.className = `otoast otoast-${t.tone}`;
  el.setAttribute("role", "status");
  el.tabIndex = 0;
  el.title = t.open ? "Bấm để xem · vuốt ngang hoặc × để tắt" : "Bấm để xem đơn hàng · vuốt ngang hoặc × để tắt";
  const text = document.createElement("div");
  text.className = "otoast-text";
  const b = document.createElement("b");
  b.textContent = t.title;
  const s = document.createElement("span");
  s.textContent = t.body;
  text.append(b, s);
  const x = document.createElement("button");
  x.type = "button";
  x.className = "otoast-x";
  x.setAttribute("aria-label", "Tắt thông báo");
  x.textContent = "×";
  x.addEventListener("click", (e) => { e.stopPropagation(); dismiss(t.key); });
  el.append(text, x);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openOne(t); }
    else if (e.key === "Delete" || e.key === "Backspace" || e.key === "Escape") { e.stopPropagation(); dismiss(t.key); }
  });
  swipe(el, () => dismiss(t.key), () => openOne(t));
  return el;
}

/** Kéo ngang để tắt; chạm / bấm không kéo thì mở. */
function swipe(el: HTMLElement, gone: () => void, tap: () => void) {
  let id = -1, x0 = 0, y0 = 0, t0 = 0, dx = 0, moved = false;
  el.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".otoast-x") || e.button !== 0) return;
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); dx = 0; moved = false;
    el.setPointerCapture(id);
    el.style.transition = "none";
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id) return;
    dx = e.clientX - x0;
    if (!moved && Math.hypot(dx, e.clientY - y0) > 6) moved = true;
    if (!moved) return;
    el.style.transform = `translateX(${dx}px)`;
    el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 240));
  });
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== id) return;
    id = -1;
    el.style.transition = "";
    const fast = Math.abs(dx) / Math.max(1, performance.now() - t0) > 0.6; // px/ms
    if (!cancelled && moved && (Math.abs(dx) > SWIPE_PX || (fast && Math.abs(dx) > 30))) {
      el.style.transform = `translateX(${Math.sign(dx) * (el.offsetWidth + 40)}px)`;
      el.style.opacity = "0";
      setTimeout(gone, 160);
      return;
    }
    el.style.transform = "";
    el.style.opacity = "";
    if (!cancelled && !moved) tap();
  };
  el.addEventListener("pointerup", (e) => end(e, false));
  el.addEventListener("pointercancel", (e) => end(e, true));
}
