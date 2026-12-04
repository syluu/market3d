import { errMsg, h, openModal } from "./modal.ts";
import { clampToStock, clearCart, getCart, onCartChange, overStock, setQty, stallAcceptsOrders } from "./cart.ts";
import { buyerApi, stallStock } from "./orders/api.ts";
import { accessToken, signInWithGoogle } from "./auth.ts";
import { openPayment } from "./payment.ts";
import { playCashRegister } from "./sfx.ts";
import { invalidateStock } from "./stockCache.ts";
import { formatVnd, MAX_QTY, NOTE_MAX } from "../../shared/orders.ts";
import { onWonChange, wonLots } from "./auction/store.ts";
import { wonRows } from "./auction/payment.ts";

/** Món đấu giá còn hiện trong giỏ: chưa thanh toán hoặc đã báo chuyển khoản (đã thanh toán thì xem ở "Đơn của tôi"). */
const wonInCart = () => wonLots().filter((w) => w.payStatus === "unpaid" || w.payStatus === "claimed");

/**
 * Modal giỏ hàng: mục "Đấu giá đã thắng" (thanh toán riêng từng món, vào tài khoản công ty) ở trên, hàng của một sạp ở dưới
 * (sửa số lượng, ghi chú, đặt hàng → màn hình QR). Không có hàng sạp thì chỉ có mục đấu giá.
 */
export function openCheckout() {
  const first = getCart();
  if (!first && !wonInCart().length) return;
  const m = openModal(first ? `Giỏ hàng · ${first.stallName}` : "Giỏ hàng");
  let stock: Record<number, number> = {};

  const won = h("div", { class: "co-won" });
  const list = h("div", { class: "co-list" });
  const note = h("textarea", { maxLength: NOTE_MAX, rows: 2, placeholder: "Ghi chú cho người bán (không bắt buộc)" });
  const total = h("b");
  const err = h("p", { class: "err" });
  const stockNote = h("p", { class: "co-stock-note", role: "status" });
  // Sạp của giỏ chưa nhận đặt hàng online (giỏ có từ trước, hoặc người bán vừa xóa tài khoản nhận tiền): báo, khóa nút đặt.
  const closedNote = h("p", { class: "co-closed hidden", role: "status" }, "Sạp này chưa nhận đặt hàng online nên chưa đặt được các món trong giỏ. ",
    h("button", { type: "button", class: "co-clear", onclick: () => clearCart() }, "Bỏ giỏ này"));
  const submit = h("button", { type: "button", class: "primary", disabled: true }, "…"); // chờ biết đã đăng nhập chưa
  const stallPart = h("div", { class: "co-stall" }, list, h("label", { class: "co-note" }, "Ghi chú", note),
    h("div", { class: "co-total" }, "Tổng tạm tính: ", total), stockNote, closedNote, err, h("div", { class: "pay-actions" }, submit));
  m.body.append(won, stallPart);

  const renderWon = () => {
    const list = wonInCart();
    won.replaceChildren(...(list.length ? [h("h3", {}, "Đấu giá đã thắng"), ...wonRows(list, () => m.close())] : []));
  };

  /** Đã biết đăng nhập chưa (nút mới bấm được), đang gửi đơn, và giỏ có dòng vượt số còn trong kho. */
  let loggedIn: boolean | null = null;
  let busy = false;
  let over = false;
  let closed = false;
  const syncSubmit = () => { submit.disabled = loggedIn === null || busy || closed || (loggedIn && over); };

  const render = () => {
    renderWon();
    const c = getCart();
    stallPart.hidden = !c;
    if (!c) { if (!wonInCart().length) m.close(); return; }
    list.replaceChildren(...c.items.map((it) => {
      const left = stock[it.productId];
      const hint = left === undefined ? "" : left === 0 ? " · Hết hàng" : ` · Còn ${left}`;
      return h("div", { class: "co-row" + (left !== undefined && it.qty > left ? " over" : "") },
        h("span", { class: "co-name" }, it.name, h("small", {}, formatVnd(it.price) + hint)),
        h("button", { type: "button", "aria-label": `Bớt ${it.name}`, onclick: () => setQty(it.productId, it.qty - 1) }, "−"),
        h("span", { class: "co-qty" }, String(it.qty)),
        h("button", {
          type: "button", "aria-label": `Thêm ${it.name}`,
          disabled: it.qty >= Math.min(MAX_QTY, left ?? MAX_QTY),
          onclick: () => setQty(it.productId, it.qty + 1),
        }, "+"));
    }));
    total.textContent = formatVnd(c.items.reduce((s, i) => s + i.price * i.qty, 0));
    over = overStock(c.items, stock);
    closed = !stallAcceptsOrders(c.stallId);
    closedNote.classList.toggle("hidden", !closed);
    if (over) stockNote.textContent = "Có món vượt số còn lại — bớt số lượng hoặc bỏ món hết hàng để đặt.";
    else if (stockNote.dataset.kind !== "clamped") stockNote.textContent = "";
    syncSubmit();
  };

  /** Tồn kho mới: giảm các dòng về số còn lại (báo cho người mua) rồi vẽ lại. */
  const applyStock = (s: Record<number, number>) => {
    stock = s;
    if (clampToStock(stock)) {
      stockNote.dataset.kind = "clamped";
      stockNote.textContent = "Đã giảm số lượng theo số hàng còn lại.";
    }
    render();
  };

  const place = async () => {
    const c = getCart();
    if (!c || over || !stallAcceptsOrders(c.stallId)) return;
    busy = true;
    syncSubmit();
    err.textContent = "";
    try {
      const order = await buyerApi.create(c.stallId, c.items.map((i) => ({ productId: i.productId, qty: i.qty })), note.value);
      invalidateStock(c.stallId);
      clearCart();      // giỏ rỗng → modal giỏ tự đóng
      playCashRegister(); // người mua nghe ngay; người đứng gần sạp nghe qua room ("purchase")
      openPayment(order);
    } catch (e) {
      err.textContent = errMsg(e);
      invalidateStock(c.stallId);
      applyStock(await stallStock(c.stallId).catch(() => stock));
    } finally {
      busy = false;
      syncSubmit();
    }
  };

  void accessToken().then((t) => {
    submit.textContent = t ? "Đặt hàng & lấy mã QR" : "Đăng nhập Google để mua";
    submit.onclick = t ? () => { void place(); } : () => { void signInWithGoogle(); };
    loggedIn = !!t;
    syncSubmit();
  });
  m.onClose(onCartChange(render));
  m.onClose(onWonChange(render));
  render();
  if (first) void stallStock(first.stallId).then(applyStock, () => {});
}
