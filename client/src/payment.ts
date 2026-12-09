import { copyText, errMsg, h, openModal } from "./modal.ts";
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
  cancelled: `Đơn đã hủy${o.cancelReason ? `: ${o.cancelReason}` : ""}.`,
  expired: "Đơn đã hết hạn giữ hàng. Nếu bạn đã lỡ chuyển tiền, hãy liên hệ người bán để được hoàn tiền.",
})[o.status];

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Nút "Sao chép" cạnh một dòng thông tin chuyển khoản. Chép không được thì báo để người dùng tự chọn và chép. */
export function copyBtn(value: string) {
  const b = h("button", { type: "button", class: "copy" }, "Sao chép");
  let note: HTMLElement | null = null;
  b.addEventListener("click", async () => {
    const ok = await copyText(value);
    note?.remove();
    note = null;
    if (ok) {
      b.textContent = "Đã chép";
      setTimeout(() => { b.textContent = "Sao chép"; }, 1500);
      return;
    }
    note = h("small", { class: "copy-err", role: "status" }, "Không sao chép được, hãy chọn và sao chép tay");
    b.parentElement?.append(note);
  });
  return b;
}

/**
 * Liên hệ người bán: tên + email (chép được) + nút mở Google Chat, để người mua hỏi giao hàng / hoàn tiền.
 * Google Chat không có link mở thẳng hội thoại theo email, nên chép email rồi dán vào "Tin nhắn mới".
 */
export function sellerContact(o: Pick<OrderView, "seller">): HTMLElement[] {
  if (!o.seller) return [];
  const { name, email } = o.seller;
  return [h("div", { class: "pay-seller" },
    h("div", { class: "pay-row" }, h("span", {}, "Người bán"), h("b", {}, name || email)),
    h("div", { class: "pay-row" }, h("span", {}, "Email"), h("b", { class: "pay-acct" }, email), copyBtn(email)),
    h("div", { class: "pay-seller-actions" },
      h("a", { class: "btn", href: "https://chat.google.com/", target: "_blank", rel: "noopener" }, "💬 Mở Google Chat"),
      h("a", { class: "btn", href: `mailto:${email}` }, "✉️ Gửi email")),
    h("small", { class: "muted" }, "Chép email rồi dán vào “Tin nhắn mới” trong Google Chat để nhắn người bán."))];
}

/** Màn hình thanh toán / trạng thái của một đơn. Hỏi lại server mỗi 5 giây khi đơn còn mở. */
export function openPayment(initial: OrderView) {
  let order = initial;
  const m = openModal(`Đơn ${order.code} · ${order.stall.name}`, { closeOnBackdrop: false });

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
      h("div", { class: "pay-row" }, h("span", {}, "Số tài khoản"), h("b", { class: "pay-acct" }, p.account), copyBtn(p.account)),
      h("div", { class: "pay-row" }, h("span", {}, "Chủ tài khoản"), h("b", {}, p.name)),
      h("div", { class: "pay-row" }, h("span", {}, "Số tiền"), h("b", {}, formatVnd(order.total)), copyBtn(String(order.total))),
      h("div", { class: "pay-row" }, h("span", {}, "Nội dung"), h("b", {}, order.code), copyBtn(order.code)),
    ));
  const items = h("div", { class: "pay-items" },
    ...order.items.map((i) => h("div", {}, `${i.name} × ${i.qty}`, h("span", {}, formatVnd(i.price * i.qty)))),
    h("div", { class: "pay-total" }, "Tổng", h("b", {}, formatVnd(order.total))));
  m.body.append(status, qrBox, countdown, items, ...sellerContact(order), net, actions);

  void drawQr(canvas, qrBox, () => vietQrPayload({ bin: p.bank, account: p.account, amount: order.total, content: order.code }), `qr-${order.code}.png`);

  let busy = false;   // đang gửi claim/cancel: nút khóa, poll không ghi đè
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
      h("button", { type: "button", class: "danger", onclick: () => { if (confirm("Hủy đơn này?")) void act(() => buyerApi.cancel(order.id)); } }, "Hủy đơn"),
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

/**
 * Vẽ mã VietQR (thư viện qrcode chỉ tải khi cần); lỗi thì ẩn canvas, vẫn để thông tin chuyển khoản bên dưới.
 * Vẽ xong thêm nút "Lưu ảnh QR" + dòng hướng dẫn ngay dưới mã: người mua đang xem trên chính điện thoại không quét được mã
 * trên màn hình mình, nên lưu ảnh rồi chọn ảnh đó trong app ngân hàng. Dùng chung cho đơn hàng, đấu giá và ủng hộ.
 */
export async function drawQr(canvas: HTMLCanvasElement, box: HTMLElement, payload: () => string, fileName = "ma-qr-chuyen-khoan.png") {
  const fail = () => {
    canvas.hidden = true;
    box.prepend(h("p", { class: "err" }, "Không tạo được mã QR — chuyển khoản theo thông tin bên dưới."));
  };
  const width = matchMedia("(max-width: 400px)").matches ? 200 : 240;
  try {
    const { toCanvas } = await import("qrcode");
    await toCanvas(canvas, payload(), { width, margin: 2, errorCorrectionLevel: "M" });
  } catch { fail(); return; }
  if (canvas.parentElement) canvas.after(qrSaveControls(canvas, fileName)); // modal đã vẽ lại trong lúc chờ → bỏ
}

/** Nút "Lưu ảnh QR" + dòng hướng dẫn quét từ ảnh (gắn dưới canvas mã QR đã vẽ). */
export function qrSaveControls(canvas: HTMLCanvasElement, fileName = "ma-qr-chuyen-khoan.png"): HTMLElement {
  const msg = h("small", { class: "qr-save-msg", role: "status" });
  const btn = h("button", { type: "button", class: "qr-save" }, "Lưu ảnh QR");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    msg.textContent = "";
    try {
      const r = await saveQrImage(canvas, fileName);
      if (r === "downloaded") msg.textContent = "Đã tải ảnh mã QR về máy.";
    } catch {
      msg.textContent = "Không lưu được ảnh — hãy chụp màn hình mã QR.";
    } finally {
      btn.disabled = false;
    }
  });
  return h("div", { class: "qr-save-box" }, btn,
    h("small", { class: "qr-save-hint" }, "Mở app ngân hàng → Quét QR → chọn ảnh vừa lưu"), msg);
}

/**
 * Lưu ảnh mã QR: điện thoại có Web Share kèm file → bảng chia sẻ (chọn "Lưu ảnh"); không có → tải file PNG.
 * Người dùng tự đóng bảng chia sẻ thì không coi là lỗi.
 */
export async function saveQrImage(canvas: HTMLCanvasElement, fileName: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("toBlob"))), "image/png"));
  const file = typeof File === "function" ? new File([blob], fileName, { type: "image/png" }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Mã QR chuyển khoản" });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
      // Chia sẻ lỗi (webview chặn…): tải file như máy tính.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: fileName });
  a.style.display = "none";
  document.body.append(a); // Firefox cũ chỉ tải khi thẻ <a> nằm trong DOM
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
