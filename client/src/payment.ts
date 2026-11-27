import { toCanvas } from "qrcode";
import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { vietQrPayload } from "../../shared/vietqr.ts";
import { bankName, formatVnd, type OrderStatus, type OrderView } from "../../shared/orders.ts";

const POLL_MS = 5000;
const OPEN: OrderStatus[] = ["pending", "claimed"];

const statusText = (o: OrderView): string => ({
  pending: "Quét mã bằng app ngân hàng để chuyển khoản. Chuyển xong nhớ bấm “Tôi đã chuyển khoản”.",
  claimed: "Đang chờ người bán xác nhận đã nhận tiền…",
  paid: "Đã thanh toán ✓ Người bán sẽ giao hàng cho bạn.",
  completed: "Đã giao ✓ Cảm ơn bạn!",
  cancelled: `Đơn đã huỷ${o.cancelReason ? `: ${o.cancelReason}` : ""}.`,
  expired: "Đơn đã hết hạn giữ hàng. Nếu bạn đã lỡ chuyển tiền, hãy liên hệ người bán để được hoàn tiền.",
})[o.status];

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function copyBtn(value: string) {
  const b = h("button", { type: "button", class: "copy" }, "Sao chép");
  b.addEventListener("click", () => {
    navigator.clipboard.writeText(value).then(() => {
      b.textContent = "Đã chép";
      setTimeout(() => { b.textContent = "Sao chép"; }, 1500);
    }, () => {});
  });
  return b;
}

/** Màn hình thanh toán / trạng thái của một đơn. Hỏi lại server mỗi 5 giây khi đơn còn mở. */
export function openPayment(initial: OrderView) {
  let order = initial;
  const m = openModal(`Đơn ${order.code} · ${order.stall.name}`);

  const status = h("p", { class: "pay-status" });
  const countdown = h("p", { class: "pay-countdown" });
  const net = h("p", { class: "err" });
  const actions = h("div", { class: "pay-actions" });
  const canvas = h("canvas", { class: "qr", "aria-label": "Mã VietQR chuyển khoản" });
  const p = order.payment;
  const qrBox = h("div", { class: "pay-qr" },
    canvas,
    h("div", { class: "pay-rows" },
      h("div", { class: "pay-row" }, h("span", {}, "Ngân hàng"), h("b", {}, bankName(p.bank))),
      h("div", { class: "pay-row" }, h("span", {}, "Số tài khoản"), h("b", {}, p.account), copyBtn(p.account)),
      h("div", { class: "pay-row" }, h("span", {}, "Chủ tài khoản"), h("b", {}, p.name)),
      h("div", { class: "pay-row" }, h("span", {}, "Số tiền"), h("b", {}, formatVnd(order.total)), copyBtn(String(order.total))),
      h("div", { class: "pay-row" }, h("span", {}, "Nội dung"), h("b", {}, order.code), copyBtn(order.code)),
    ));
  const items = h("div", { class: "pay-items" },
    ...order.items.map((i) => h("div", {}, `${i.name} × ${i.qty}`, h("span", {}, formatVnd(i.price * i.qty)))),
    h("div", { class: "pay-total" }, "Tổng", h("b", {}, formatVnd(order.total))));
  m.body.append(status, qrBox, countdown, items, net, actions);

  void toCanvas(canvas, vietQrPayload({ bin: p.bank, account: p.account, amount: order.total, content: order.code }),
    { width: 240, margin: 2, errorCorrectionLevel: "M" });

  let tick: ReturnType<typeof setInterval> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  const stop = () => { clearInterval(tick); clearInterval(poll); };
  m.onClose(stop);

  const act = async (fn: () => Promise<OrderView>) => {
    for (const b of actions.querySelectorAll("button")) b.disabled = true;
    try { order = await fn(); net.textContent = ""; } catch (e) { net.textContent = errMsg(e); }
    update();
  };

  function update() {
    const expired = order.status === "pending" && Date.parse(order.expiresAt) <= Date.now();
    status.textContent = expired ? statusText({ ...order, status: "expired" }) : statusText(order);
    status.className = "pay-status " + (expired ? "expired" : order.status);
    qrBox.hidden = order.status !== "pending" || expired;
    countdown.textContent = order.status === "pending" && !expired
      ? `Giữ hàng còn ${mmss(Date.parse(order.expiresAt) - Date.now())}` : "";
    const close = h("button", { type: "button", onclick: () => m.close() }, "Đóng");
    if (order.status === "pending" && !expired) {
      actions.replaceChildren(
        h("button", { type: "button", class: "primary", onclick: () => act(() => buyerApi.claim(order.id)) }, "Tôi đã chuyển khoản"),
        h("button", { type: "button", class: "danger", onclick: () => { if (confirm("Huỷ đơn này?")) void act(() => buyerApi.cancel(order.id)); } }, "Huỷ đơn"),
      );
    } else {
      actions.replaceChildren(close);
    }
    if (!OPEN.includes(order.status)) stop();
  }

  update();
  if (OPEN.includes(order.status)) {
    tick = setInterval(update, 1000);
    poll = setInterval(async () => {
      try { order = await buyerApi.get(order.id); net.textContent = ""; }
      catch { net.textContent = "Mất kết nối, đang thử lại…"; }
      update();
    }, POLL_MS);
  }
}
