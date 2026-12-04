import { api } from "../api.ts";
import { errMsg, h, openModal } from "../modal.ts";
import { copyBtn, drawQr } from "../payment.ts";
import { vietQrPayload } from "../../../shared/vietqr.ts";
import { bankName } from "../../../shared/orders.ts";
import { PAY_STATUS_LABEL, type LotPublic, type WonLot } from "../../../shared/auction.ts";
import { replaceWon, vnd, wonLots } from "./store.ts";

const STATUS_TEXT: Record<WonLot["payStatus"], string> = {
  unpaid: "Quét mã bằng app ngân hàng để chuyển khoản. Chuyển xong nhớ bấm “Tôi đã chuyển khoản”.",
  claimed: "Đã báo chuyển khoản — đang chờ admin kiểm tra.",
  paid: "Đã thanh toán ✓",
  delivered: "Đã giao ✓ Cảm ơn bạn!",
};

/** Thanh toán một món đấu giá đã thắng: VietQR vào tài khoản công ty, nội dung DG…; không có hạn. */
export function openAuctionPayment(lotId: number) {
  const w = wonLots().find((x) => x.lot.id === lotId);
  if (!w) return;
  const m = openModal(`Đấu giá · ${w.lot.title}`, { closeOnBackdrop: false });
  const status = h("p", { class: "pay-status" });
  const err = h("p", { class: "err" });
  const actions = h("div", { class: "pay-actions" });
  const box = h("div", { class: "pay-qr" });
  m.body.append(h("p", {}, h("span", { class: "badge-auction" }, "🔨 Đấu giá"), " ", h("b", {}, w.lot.title)), status, box, err, actions);

  let cur = w;
  const draw = () => {
    status.textContent = STATUS_TEXT[cur.payStatus];
    status.className = "pay-status " + (cur.payStatus === "unpaid" ? "pending" : cur.payStatus === "claimed" ? "claimed" : "paid");
    const p = cur.payment;
    const amount = cur.lot.finalPrice ?? 0;
    if (cur.payStatus !== "unpaid") box.replaceChildren();
    else if (!p) box.replaceChildren(h("p", { class: "err" }, "Admin chưa cài tài khoản nhận tiền đấu giá. Bạn có thể thanh toán sau."));
    else {
      const canvas = h("canvas", { class: "qr", "aria-label": "Mã VietQR chuyển khoản" });
      box.replaceChildren(canvas, h("div", { class: "pay-rows" },
        h("div", { class: "pay-row" }, h("span", {}, "Ngân hàng"), h("b", {}, bankName(p.bank))),
        h("div", { class: "pay-row" }, h("span", {}, "Số tài khoản"), h("b", { class: "pay-acct" }, p.account), copyBtn(p.account)),
        h("div", { class: "pay-row" }, h("span", {}, "Chủ tài khoản"), h("b", {}, p.name)),
        h("div", { class: "pay-row" }, h("span", {}, "Số tiền"), h("b", {}, vnd(amount)), copyBtn(String(amount))),
        h("div", { class: "pay-row" }, h("span", {}, "Nội dung"), h("b", {}, cur.payCode), copyBtn(cur.payCode))));
      void drawQr(canvas, box, () => vietQrPayload({ bin: p.bank, account: p.account, amount, content: cur.payCode }));
    }
    const close = h("button", { type: "button", onclick: () => m.close() }, cur.payStatus === "unpaid" ? "Để sau" : "Đóng");
    if (cur.payStatus === "unpaid" && p) {
      const claim = h("button", { type: "button", class: "primary" }, "Tôi đã chuyển khoản");
      claim.addEventListener("click", async () => {
        claim.disabled = true;
        try {
          cur = await api<WonLot>(`/api/auctions/${cur.lot.id}/claim`, { method: "POST", body: "{}" });
          replaceWon(cur);
          err.textContent = "";
          draw();
        } catch (e) { err.textContent = errMsg(e); claim.disabled = false; }
      });
      actions.replaceChildren(claim, close);
    } else actions.replaceChildren(close);
  };
  draw();
}

/** Danh sách "Đấu giá đã thắng" (giỏ hàng, Đơn của tôi): mỗi món một dòng có badge + trạng thái + nút Thanh toán / Xem. */
export function wonRows(list: WonLot[], onOpen?: () => void): HTMLElement[] {
  return list.map((w) => h("div", { class: "won-row" },
    h("span", { class: "won-name" }, h("span", { class: "badge-auction" }, "🔨 Đấu giá"), " ", w.lot.title,
      h("small", {}, `${vnd(w.lot.finalPrice ?? 0)} · ${PAY_STATUS_LABEL[w.payStatus]}`)),
    h("button", { type: "button", class: w.payStatus === "unpaid" ? "primary" : "", onclick: () => { onOpen?.(); openAuctionPayment(w.lot.id); } },
      w.payStatus === "unpaid" ? "Thanh toán" : "Xem")));
}

/** Popup chúc mừng khi mình vừa thắng. */
export function openWinModal(lot: LotPublic) {
  const m = openModal("🏆 Chúc mừng!");
  m.body.append(
    h("p", { class: "win-text" }, "Bạn đã thắng ", h("b", {}, lot.title), " với giá ", h("b", {}, vnd(lot.finalPrice ?? 0)), "."),
    h("p", { class: "muted" }, "Món này đã nằm trong Giỏ (mục Đấu giá đã thắng). Bạn có thể thanh toán ngay hoặc để sau."),
    h("div", { class: "pay-actions" },
      h("button", { type: "button", class: "primary", onclick: () => { m.close(); openAuctionPayment(lot.id); } }, "Thanh toán ngay"),
      h("button", { type: "button", onclick: () => m.close() }, "Để sau")));
}
