import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { serverNow } from "./api.ts";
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

export function copyBtn(value: string) {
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

  void drawQr(canvas, qrBox, () => vietQrPayload({ bin: p.bank, account: p.account, amount: order.total, content: order.code }));

  let busy = false;   // đang gửi claim/cancel: nút khoá, poll không ghi đè
  let seq = 0;        // tăng mỗi khi một thao tác bắt đầu/kết thúc → bỏ kết quả poll gửi trước đó
  let stopped = false;
  let shown = "";     // trạng thái đang hiển thị (status + hết hạn tại máy) → chỉ dựng lại khi đổi
  let tick: ReturnType<typeof setInterval> | undefined;
  let poll: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { stopped = true; clearInterval(tick); clearTimeout(poll); };
  m.onClose(stop);

  const expiredHere = () => order.status === "pending" && Date.parse(order.expiresAt) <= serverNow();
  const setBusy = (b: boolean) => {
    busy = b;
    for (const btn of actions.querySelectorAll("button")) btn.disabled = b;
  };

  const act = async (fn: () => Promise<OrderView>) => {
    if (busy) return;
    setBusy(true);
    seq++;
    try { order = await fn(); net.textContent = ""; } catch (e) { net.textContent = errMsg(e); }
    seq++;
    setBusy(false);
    render();
  };

  /** Dựng lại trạng thái, khung QR và nút — chỉ khi trạng thái hiển thị thật sự đổi. */
  function render() {
    const expired = expiredHere();
    const key = `${order.status}|${expired}`;
    if (key !== shown) {
      shown = key;
      status.textContent = expired ? statusText({ ...order, status: "expired" }) : statusText(order);
      status.className = "pay-status " + (expired ? "expired" : order.status);
      qrBox.hidden = order.status !== "pending" || expired;
      actions.replaceChildren(...buttons(order.status === "pending" && !expired));
      if (busy) setBusy(true);
    }
    renderCountdown();
    if (!OPEN.includes(order.status)) stop();
  }

  function buttons(payable: boolean): HTMLElement[] {
    if (!payable) return [h("button", { type: "button", onclick: () => m.close() }, "Đóng")];
    return [
      h("button", { type: "button", class: "primary", onclick: () => act(() => buyerApi.claim(order.id)) }, "Tôi đã chuyển khoản"),
      h("button", { type: "button", class: "danger", onclick: () => { if (confirm("Huỷ đơn này?")) void act(() => buyerApi.cancel(order.id)); } }, "Huỷ đơn"),
    ];
  }

  /** Chạy mỗi giây: chỉ cập nhật chữ đếm ngược; hết giờ tại máy thì dựng lại một lần. */
  function renderCountdown() {
    if (order.status === "pending" && `${order.status}|${expiredHere()}` !== shown) { render(); return; }
    countdown.textContent = order.status === "pending" && !expiredHere()
      ? `Giữ hàng còn ${mmss(Date.parse(order.expiresAt) - serverNow())}` : "";
  }

  /** Hỏi lại server; lần sau chỉ hẹn khi lần này xong (không chồng request). */
  function schedulePoll() {
    if (stopped) return;
    poll = setTimeout(async () => {
      const sent = seq;
      try {
        const o = await buyerApi.get(order.id);
        if (!busy && sent === seq) { order = o; net.textContent = ""; render(); }
      } catch { net.textContent = "Mất kết nối, đang thử lại…"; }
      schedulePoll();
    }, POLL_MS);
  }

  render();
  if (OPEN.includes(order.status)) {
    tick = setInterval(renderCountdown, 1000);
    schedulePoll();
  }
}

/** Vẽ mã VietQR (thư viện qrcode chỉ tải khi cần); lỗi thì ẩn canvas, vẫn để thông tin chuyển khoản bên dưới. */
export async function drawQr(canvas: HTMLCanvasElement, box: HTMLElement, payload: () => string) {
  const fail = () => {
    canvas.hidden = true;
    box.prepend(h("p", { class: "err" }, "Không tạo được mã QR — chuyển khoản theo thông tin bên dưới."));
  };
  const width = matchMedia("(max-width: 400px)").matches ? 200 : 240;
  try {
    const { toCanvas } = await import("qrcode");
    await toCanvas(canvas, payload(), { width, margin: 2, errorCorrectionLevel: "M" });
  } catch { fail(); }
}
