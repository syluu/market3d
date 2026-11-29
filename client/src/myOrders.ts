import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { openPayment } from "./payment.ts";
import { ORDER_STATUS_LABEL, formatVnd, formatVnTime } from "../../shared/orders.ts";
import { loadWon, wonLots } from "./auction/store.ts";
import { wonRows } from "./auction/payment.ts";

/** Đơn của tôi: món đấu giá đã thắng (kèm trạng thái thanh toán) và đơn hàng của các sạp. */
export async function openMyOrders() {
  const m = openModal("Đơn của tôi");
  const won = h("div", { class: "co-won" });
  const box = h("div", { class: "my-orders" }, h("p", { class: "muted" }, "Đang tải…"));
  m.body.append(won, box);
  void loadWon(true).then(() => {
    const list = wonLots();
    won.replaceChildren(...(list.length ? [h("h3", {}, "Đấu giá đã thắng"), ...wonRows(list, () => m.close()), h("h3", {}, "Đơn hàng")] : []));
  });
  try {
    const orders = await buyerApi.list();
    if (!orders.length) { box.replaceChildren(h("p", { class: "muted" }, "Bạn chưa có đơn nào.")); return; }
    box.replaceChildren(...orders.map((o) => h("button", { type: "button", class: "my-order " + o.status, onclick: () => openPayment(o) },
      h("b", {}, o.code),
      h("span", {}, `${o.stall.code} · ${o.stall.name}`),
      h("span", {}, formatVnd(o.total)),
      h("small", {}, `${ORDER_STATUS_LABEL[o.status]} · ${formatVnTime(o.createdAt)}`))));
  } catch (e) {
    box.replaceChildren(h("p", { class: "err" }, errMsg(e)));
  }
}
