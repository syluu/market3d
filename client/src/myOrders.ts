import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { openPayment } from "./payment.ts";
import { ORDER_STATUS_LABEL, formatVnd, formatVnTime } from "../../shared/orders.ts";

export async function openMyOrders() {
  const m = openModal("Đơn của tôi");
  const box = h("div", { class: "my-orders" }, h("p", { class: "muted" }, "Đang tải…"));
  m.body.append(box);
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
