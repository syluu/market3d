import { api } from "./api.ts";
import { loginName } from "./auth.ts";
import { errMsg, h, openModal } from "./modal.ts";
import { copyBtn, drawQr } from "./payment.ts";
import { slideImageUrl } from "./stageScreen.ts";
import { vietQrPayload } from "../../shared/vietqr.ts";
import { bankName } from "../../shared/orders.ts";
import { formatVnd } from "../../shared/notify.ts";
import type { Donation } from "../../shared/settings.ts";
import {
  ANON_NAME, DONATION_MAX, DONATION_MIN, DONATION_PENDING_TTL_HOURS, DONATION_PRESETS, DONATION_STATUS_LABEL, EMPTY_BOARD, boardName,
  type DonationBoard, type DonationMsg, type DonationView,
} from "../../shared/donations.ts";

/**
 * Ủng hộ quỹ phía người chơi: bảng vinh danh (cột góc phải), popup hòm công đức (chọn số tiền, ẩn danh, mã VietQR riêng,
 * báo đã chuyển, lượt ủng hộ của mình) và lời cảm ơn khi admin xác nhận (tin "donations" của room).
 */

// ---- Trạng thái bảng vinh danh ----
let board: DonationBoard = EMPTY_BOARD;
const listeners = new Set<(b: DonationBoard) => void>();
export const donationBoard = () => board;
export function onBoardChange(fn: (b: DonationBoard) => void) { listeners.add(fn); }
function setBoard(b: DonationBoard) { board = b; for (const fn of listeners) fn(b); }

/** Tải bảng vinh danh (lúc vào chợ / admin vừa bật hòm). Lỗi thì giữ bảng cũ. */
export async function loadDonationBoard(): Promise<void> {
  try { setBoard(await api<DonationBoard>("/api/donations/board", { auth: false })); } catch (e) { console.warn("[donations] Không tải được bảng vinh danh:", e); }
}

/** "Lan · 200.000 đ" (hoặc chỉ tên khi admin ẩn số tiền từng lượt). */
export const donorLabel = (name: string | null, amount: number | null) => boardName(name) + (amount !== null ? ` · ${formatVnd(amount)}` : "");

/** Tin room: bảng mới; có lượt vừa xác nhận thì trả về câu cảm ơn (cho khung chat và chữ chạy). */
export function applyDonationMsg(m: DonationMsg): { name: string; text: string } | null {
  setBoard(m.board);
  if (!m.thank) return null;
  const name = boardName(m.thank.name);
  return { name, text: `♥ Cảm ơn ${name} đã ủng hộ${m.thank.amount !== null ? ` ${formatVnd(m.thank.amount)}` : ""} cho quỹ thiện nguyện!` };
}

/** Chữ chạy lặp liên tục trên thanh trên cùng: chừng này lượt gần nhất. */
export const TICKER_RECENT = 10;

/** Nội dung chữ chạy: lời cảm ơn + 10 lượt gần nhất (null = chưa có ai → ẩn chữ chạy). */
export function tickerText(b: DonationBoard): string | null {
  if (!b.recent.length) return null;
  const sep = "\u2003✦\u2003";
  return "♥ Cảm ơn các nhà hảo tâm:\u2003" + b.recent.slice(0, TICKER_RECENT).map((r) => donorLabel(r.name, r.amount)).join(sep);
}

/** Slide cảm ơn cho màn hình LED sân khấu (null = chưa có ai). */
export function honorSlide(b: DonationBoard): { image: string; title: string; caption: string } | null {
  if (!b.count) return null;
  const names = b.recent.slice(0, 6).map((r) => donorLabel(r.name, r.amount)).join(" · ");
  const sum = b.total !== null ? `Đã quyên góp ${formatVnd(b.total)}${b.goal > 0 ? ` / ${formatVnd(b.goal)}` : ""} — ` : "";
  return { image: "", title: "♥ Cảm ơn các nhà hảo tâm", caption: `${sum}${names}` };
}

// ---- Bảng vinh danh góc phải ----
export function mountDonationBoard(column: HTMLElement, open: () => void): { setEnabled(on: boolean): void; flash(name: string): void } {
  const chip = h("button", { type: "button", class: "ab-chip dn-chip", "aria-expanded": "false", title: "Quỹ thiện nguyện" }, "♥");
  const body = h("div", { class: "dn-body" });
  const head = h("div", { class: "ab-head" }, h("span", {}, "♥ Quỹ thiện nguyện"),
    h("button", { type: "button", class: "ab-min", "aria-label": "Thu gọn", onclick: () => setOpen(false) }, "–"));
  const box = h("aside", { class: "ab dn", "aria-label": "Quỹ thiện nguyện" }, head, body);
  const root = h("div", { class: "ab-root dn-root hidden" }, chip, box);
  column.append(root);
  let enabled = false, isOpen = !matchMedia("(max-width: 560px)").matches, fresh = "";
  function setOpen(v: boolean) { isOpen = v; chip.setAttribute("aria-expanded", String(v)); paint(); }
  chip.addEventListener("click", () => setOpen(!isOpen));

  function paint() {
    root.classList.toggle("hidden", !enabled);
    box.classList.toggle("hidden", !isOpen);
    if (!enabled || !isOpen) return;
    const b = board;
    const rows: Node[] = [];
    if (b.total !== null) rows.push(h("div", { class: "dn-total" }, "Đã quyên góp ", h("b", {}, formatVnd(b.total))));
    if (b.total !== null && b.goal > 0) {
      const pct = Math.min(100, Math.round((b.total / b.goal) * 100));
      const bar = h("div", { class: "dn-bar", role: "progressbar", "aria-valuenow": String(pct), "aria-valuemin": "0", "aria-valuemax": "100" });
      bar.append(h("span", { style: `width:${pct}%` }));
      rows.push(bar, h("small", { class: "dn-goal" }, `${pct}% mục tiêu ${formatVnd(b.goal)}`));
    }
    rows.push(h("small", { class: "dn-count" }, b.count ? `${b.count} lượt ủng hộ` : "Hãy là người đầu tiên ủng hộ ♥"));
    if (b.recent.length) {
      rows.push(h("ul", { class: "dn-list" }, ...b.recent.slice(0, 6).map((r, i) =>
        h("li", { class: i === 0 && fresh && boardName(r.name) === fresh ? "fresh" : "" }, "♥ ", donorLabel(r.name, r.amount)))));
    }
    rows.push(h("button", { type: "button", class: "dn-give", onclick: open }, "Ủng hộ ngay"));
    body.replaceChildren(...rows);
  }
  onBoardChange(paint);
  return {
    setEnabled(on) { enabled = on; paint(); },
    flash(name) { fresh = name; paint(); setTimeout(() => { if (fresh === name) { fresh = ""; paint(); } }, 6000); },
  };
}

// ---- Popup hòm công đức ----
export interface DonateCtx {
  /** Tên đang dùng trong chợ (null = chưa đăng nhập). */
  myName: () => string | null;
  signIn: () => void;
}

const amountText = (n: number) => formatVnd(n);

/** Bấm vào hòm công đức. Có tài khoản quỹ → ủng hộ có tên trên bảng vinh danh; chỉ có ảnh QR → như cũ. */
export function openDonationPopup(d: Donation, imageBase: string, ctx: DonateCtx) {
  const m = openModal(d.title, { closeOnBackdrop: false });
  m.body.classList.add("donation");
  if (d.message) m.body.append(h("p", { class: "donation-msg" }, d.message));
  if (!d.payment) {
    const url = slideImageUrl(d.image, imageBase);
    if (url) m.body.append(h("a", { href: url, target: "_blank", rel: "noopener", class: "donation-qr", title: "Mở ảnh gốc" }, h("img", { src: url, alt: "Mã QR ủng hộ" })));
    m.body.append(h("p", { class: "muted donation-note" }, "Quét mã QR bằng app ngân hàng / ví điện tử để ủng hộ. Xin cảm ơn tấm lòng của bạn!"));
    return;
  }
  const payment = d.payment;
  const view = h("div", { class: "dn-view" });
  const mine = h("div", { class: "dn-mine" });
  m.body.append(view, mine);

  if (!ctx.myName()) {
    view.append(
      h("p", {}, "Đăng nhập để ủng hộ và có tên trên ", h("b", {}, "bảng vinh danh"), " (hoặc chọn ẩn danh)."),
      h("div", { class: "pay-actions" }, h("button", { type: "button", class: "primary", onclick: () => { m.close(); ctx.signIn(); } }, `Đăng nhập ${loginName()}`)));
    return;
  }

  /** Bước 1: chọn số tiền, ẩn danh → tạo mã. */
  const showForm = () => {
    let amount: number = DONATION_PRESETS[1];
    let anon = false;
    const err = h("p", { class: "err" });
    const custom = h("input", { type: "number", min: String(DONATION_MIN), max: String(DONATION_MAX), step: "1000", placeholder: "Số khác (đồng)", class: "dn-custom", inputmode: "numeric" });
    const chips = h("div", { class: "dn-chips" });
    const who = h("b", {});
    const paintForm = () => {
      chips.replaceChildren(...DONATION_PRESETS.map((v) => h("button", {
        type: "button", class: "dn-amt" + (v === amount && !custom.value ? " on" : ""),
        onclick: () => { amount = v; custom.value = ""; paintForm(); },
      }, amountText(v))));
      who.textContent = anon ? ANON_NAME : ctx.myName() ?? "";
    };
    custom.addEventListener("input", () => { const v = Number(custom.value); if (v) amount = v; paintForm(); });
    const anonBox = h("input", { type: "checkbox" });
    anonBox.addEventListener("change", () => { anon = anonBox.checked; paintForm(); });
    const go = h("button", { type: "button", class: "primary" }, "Tạo mã QR ủng hộ");
    go.addEventListener("click", async () => {
      if (!Number.isInteger(amount) || amount < DONATION_MIN || amount > DONATION_MAX) {
        err.textContent = `Số tiền từ ${amountText(DONATION_MIN)} đến ${amountText(DONATION_MAX)}`; return;
      }
      go.disabled = true;
      try {
        const dv = await api<DonationView>("/api/donations", { method: "POST", body: JSON.stringify({ amount, anonymous: anon }) });
        showPay(dv);
        void loadMine();
      } catch (e) { err.textContent = errMsg(e); go.disabled = false; }
    });
    paintForm();
    view.replaceChildren(
      h("p", { class: "dn-label" }, "Số tiền ủng hộ"), chips, custom,
      h("label", { class: "dn-anon" }, anonBox, " Ẩn danh trên bảng vinh danh"),
      h("p", { class: "muted dn-who" }, "Tên trên bảng vinh danh: ", who),
      err, h("div", { class: "pay-actions" }, go));
  };

  /** Bước 2: mã VietQR (số tiền + nội dung UH…) và nút báo đã chuyển. */
  const showPay = (dv: DonationView) => {
    const err = h("p", { class: "err" });
    const closed = dv.status === "rejected" || dv.status === "cancelled";
    const status = h("p", { class: "pay-status " + (dv.status === "confirmed" ? "paid" : dv.status === "claimed" ? "claimed" : closed ? "cancelled" : "") },
      dv.status === "pending" ? `Quét mã bằng app ngân hàng để chuyển khoản, chuyển xong bấm “Tôi đã chuyển khoản”. Mã chưa chuyển tự hủy sau ${DONATION_PENDING_TTL_HOURS} giờ.`
        : dv.status === "claimed" ? "Đã báo chuyển khoản — ban tổ chức sẽ xác nhận sớm. Cảm ơn bạn ♥"
          : dv.status === "confirmed" ? "Đã xác nhận — tên bạn đã lên bảng vinh danh. Cảm ơn bạn ♥"
            : dv.status === "cancelled" ? `Mã đã hủy${dv.rejectReason ? `: ${dv.rejectReason}` : ""}`
              : `Không được xác nhận${dv.rejectReason ? `: ${dv.rejectReason}` : ""}`);
    const box = h("div", { class: "pay-qr" });
    if (dv.status === "pending") {
      const canvas = h("canvas", { class: "qr", "aria-label": "Mã VietQR ủng hộ" });
      box.append(canvas, h("div", { class: "pay-rows" },
        h("div", { class: "pay-row" }, h("span", {}, "Ngân hàng"), h("b", {}, bankName(payment.bank))),
        h("div", { class: "pay-row" }, h("span", {}, "Số tài khoản"), h("b", { class: "pay-acct" }, payment.account), copyBtn(payment.account)),
        h("div", { class: "pay-row" }, h("span", {}, "Chủ tài khoản"), h("b", {}, payment.name)),
        h("div", { class: "pay-row" }, h("span", {}, "Số tiền"), h("b", {}, amountText(dv.amount)), copyBtn(String(dv.amount))),
        h("div", { class: "pay-row" }, h("span", {}, "Nội dung"), h("b", {}, dv.code), copyBtn(dv.code))));
      void drawQr(canvas, box, () => vietQrPayload({ bin: payment.bank, account: payment.account, amount: dv.amount, content: dv.code }));
    }
    const actions = h("div", { class: "pay-actions" });
    if (dv.status === "pending") {
      const claim = h("button", { type: "button", class: "primary" }, "Tôi đã chuyển khoản");
      claim.addEventListener("click", async () => {
        claim.disabled = true;
        try { showPay(await api<DonationView>(`/api/donations/${dv.id}/claim`, { method: "POST", body: "{}" })); void loadMine(); }
        catch (e) { err.textContent = errMsg(e); claim.disabled = false; }
      });
      // Tạo nhầm / đổi ý: hủy mã chưa chuyển để nhả chỗ (mỗi người giữ tối đa vài mã chờ).
      const cancel = h("button", { type: "button", class: "danger" }, "Hủy mã này");
      cancel.addEventListener("click", async () => {
        if (!confirm(`Hủy mã ${dv.code}? Đừng chuyển khoản bằng mã này nữa.`)) return;
        cancel.disabled = true;
        try { showPay(await api<DonationView>(`/api/donations/${dv.id}/cancel`, { method: "POST", body: "{}" })); void loadMine(); }
        catch (e) { err.textContent = errMsg(e); cancel.disabled = false; }
      });
      actions.append(claim, cancel);
    }
    actions.append(h("button", { type: "button", onclick: showForm }, dv.status === "pending" ? "Để sau" : "Ủng hộ thêm"));
    view.replaceChildren(
      h("p", {}, h("b", {}, amountText(dv.amount)), " · ", dv.anonymous ? ANON_NAME : dv.name, h("small", { class: "muted" }, ` · ${dv.code}`)),
      status, box, err, actions);
  };

  /** Lượt ủng hộ của mình: bấm lượt chưa chuyển để mở lại mã QR. */
  const loadMine = async () => {
    try {
      const { donations } = await api<{ donations: DonationView[] }>("/api/donations/mine");
      if (!donations.length) { mine.replaceChildren(); return; }
      mine.replaceChildren(h("p", { class: "dn-label" }, "Lượt ủng hộ của bạn"), ...donations.slice(0, 6).map((x) =>
        h("button", { type: "button", class: "dn-mine-row", onclick: () => showPay(x) },
          h("span", {}, x.code, " · ", amountText(x.amount)), h("small", { class: "muted" }, DONATION_STATUS_LABEL[x.status]))));
    } catch { /* bỏ qua: chỉ là danh sách phụ */ }
  };
  showForm();
  void loadMine();
}
