import { api, serverNow } from "../api.ts";
import { loginName } from "../auth.ts";
import { errMsg, h, openModal } from "../modal.ts";
import { thumbPath } from "../../../shared/seller.ts";
import { LOT_RESULT_LABEL, type BidView, type LotPublic } from "../../../shared/auction.ts";
import {
  BidError, clock, findLot, HIDDEN_PRICE_NOTE, maxBid, minBid, onAuctionChange, placeBid, price, startLabel, vnd,
} from "./store.ts";

/** Phần chợ mà giao diện đấu giá cần (main.ts truyền vào một lần). */
export interface AuctionUiCtx {
  imageBase: string;
  /** id người đang đăng nhập; null = khách */
  meId: () => string | null;
  signIn: () => void;
}

let ctx: AuctionUiCtx = { imageBase: "", meId: () => null, signIn: () => {} };
export function configureAuctionUi(c: AuctionUiCtx) { ctx = c; }
export const auctionCtx = () => ctx;

/** Câu hỏi lại trước khi gửi; mình đang dẫn thì nhắc rõ là đang tự nâng giá của chính mình. */
export function confirmBidText(lot: LotPublic, amount: number, meId: string | null): string {
  if (meId && lot.leader?.id === meId && lot.currentPrice !== null) {
    return `Bạn đang dẫn với ${vnd(lot.currentPrice)}. Vẫn nâng lên ${vnd(amount)}?`;
  }
  return `Trả ${vnd(amount)} cho "${lot.title}"?`;
}

/**
 * Popup một món: ảnh, mô tả, giá khởi điểm / bước giá, giá hiện tại + người dẫn + đồng hồ, lượt trả gần nhất, nút trả giá.
 * Cập nhật theo tin "auction" (giá, người dẫn, giờ kết thúc); món sắp tới chỉ xem.
 */
export function openLot(lotId: number, opts: { back?: () => void } = {}) {
  const first = findLot(lotId);
  const m = openModal(first?.title ?? "Đấu giá");
  m.body.classList.add("lot-modal");
  // Mở từ danh sách đấu giá: nút quay lại (openModal đóng popup đang mở nên danh sách được mở lại).
  if (opts.back) m.body.append(h("button", { type: "button", class: "lot-back", onclick: opts.back }, "← Danh sách đấu giá"));
  let lot: LotPublic | null = first;
  let history: BidView[] = first?.recentBids ?? [];
  let imgIdx = 0;
  let busy = false;
  /** Số tiền đang chờ xác nhận (hàng "✓ Xác nhận trả …" / "Hủy" thay chỗ các nút trả giá); null = không. */
  let pending: number | null = null;
  /** Chữ đang gõ trong ô tự nhập: giữ lại khi ô được dựng lại (sau khi hủy xác nhận, giá đổi…). */
  let typed = "";

  const gallery = h("div", { class: "lot-gallery" });
  const info = h("div", { class: "lot-info" });
  const status = h("div", { class: "lot-status" });
  const bids = h("ol", { class: "lot-bids" });
  const actions = h("div", { class: "lot-actions" });
  const msg = h("p", { class: "err" });
  m.body.append(gallery, info, status, actions, msg, h("h3", {}, "Lượt trả giá"), bids);

  const drawGallery = () => {
    if (!lot || !lot.images.length) { gallery.replaceChildren(); return; }
    const main = h("img", { class: "lot-main", src: ctx.imageBase + lot.images[imgIdx], alt: lot.title });
    const thumbs = lot.images.length > 1 ? h("div", { class: "lot-thumbs" }, ...lot.images.map((p, i) =>
      h("button", { type: "button", class: i === imgIdx ? "on" : "", "aria-label": `Ảnh ${i + 1}`, onclick: () => { imgIdx = i; drawGallery(); } },
        h("img", { src: ctx.imageBase + thumbPath(p), alt: "" })))) : null;
    gallery.replaceChildren(main, thumbs ?? "");
  };

  const drawInfo = () => {
    if (!lot) return;
    info.replaceChildren(
      lot.description ? h("p", { class: "lot-desc" }, lot.description) : "",
      h("div", { class: "lot-facts" },
        h("span", {}, "Khởi điểm ", h("b", {}, price(lot.startPrice))),
        h("span", {}, "Bước giá ", h("b", {}, price(lot.step))),
        lot.startPrice === null ? h("span", { class: "lot-hidden" }, "🔒 " + HIDDEN_PRICE_NOTE) : "",
        lot.extendWindowSec > 0 && lot.extendSec > 0
          ? h("span", {}, `Trả giá khi còn ≤ ${lot.extendWindowSec} giây → cộng thêm ${lot.extendSec} giây`) : ""),
    );
  };

  const drawStatus = () => {
    if (!lot) { status.replaceChildren(h("p", { class: "muted" }, "Không tìm thấy món này.")); return; }
    const me = ctx.meId();
    const reserve = lot.reserveMet === null ? "" : h("span", { class: lot.reserveMet ? "ok" : "warn" }, lot.reserveMet ? "Đã đạt giá sàn" : "Chưa đạt giá sàn");
    if (lot.status === "live") {
      const left = Date.parse(lot.endsAt!) - serverNow();
      status.replaceChildren(
        h("div", { class: "lot-price" }, lot.currentPrice !== null ? vnd(lot.currentPrice) : "Chưa có ai trả"),
        h("div", { class: "lot-meta" },
          lot.leader ? h("span", {}, lot.leader.id === me ? "🏅 Bạn đang dẫn" : `Đang dẫn: ${lot.leader.name}`) : "",
          h("span", { class: "lot-clock" + (left <= 60_000 ? " hot" : "") }, "⏱ " + clock(left)),
          reserve));
    } else if (lot.status === "scheduled") {
      status.replaceChildren(h("div", { class: "lot-meta" }, h("span", {}, "Mở đấu giá: " + startLabel(lot.startsAt))));
    } else {
      const res = lot.status === "cancelled" ? `Đã hủy${lot.cancelReason ? ": " + lot.cancelReason : ""}`
        : lot.result === "sold" ? `🏆 ${lot.winner?.id === me ? "Bạn" : lot.winner?.name} thắng với ${vnd(lot.finalPrice!)}`
        : lot.result === "void" ? "Kết quả đã hủy (người thắng không thanh toán)"
        : lot.result ? LOT_RESULT_LABEL[lot.result] : "Đã kết thúc";
      status.replaceChildren(h("div", { class: "lot-meta" }, h("b", {}, res)));
    }
  };

  const drawBids = () => {
    bids.replaceChildren(...(history.length
      ? history.slice(0, 10).map((b) => h("li", {}, h("span", {}, b.name), h("b", {}, vnd(b.amount)),
        h("small", {}, new Date(b.at).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }))))
      : [h("li", { class: "muted" }, "Chưa có lượt trả nào")]));
  };

  /** Bấm nút trả giá: chưa gửi, hiện hàng xác nhận (bấm nhầm là mất tiền thật). */
  const ask = (amount: number) => {
    if (!lot || busy) return;
    pending = amount;
    msg.textContent = "";
    drawActions();
    actions.querySelector<HTMLButtonElement>(".lot-ok")?.focus();
  };

  const send = async (amount: number) => {
    if (!lot || busy) return;
    pending = null;
    busy = true;
    msg.textContent = "";
    drawActions();
    try {
      await placeBid(lot.id, amount);
      typed = "";
      msg.className = "ok";
      msg.textContent = `Đã trả ${vnd(amount)}`;
    } catch (e) {
      msg.className = "err";
      msg.textContent = e instanceof BidError ? e.message : errMsg(e);
    }
    busy = false;
    drawActions();
  };

  let actionsKey = "";
  const drawActions = () => {
    // Chỉ dựng lại khi giá tối thiểu / trạng thái đổi: không làm mất chữ đang gõ trong ô tự nhập mỗi giây.
    // Giá vừa đổi làm số đang chờ xác nhận không còn hợp lệ → bỏ, báo người dùng chọn lại.
    if (pending !== null && (!lot || lot.status !== "live" || pending < minBid(lot))) {
      pending = null;
      if (lot?.status === "live") { msg.className = "err"; msg.textContent = `Giá vừa đổi, cần trả ít nhất ${vnd(minBid(lot))}. Chọn lại nhé.`; }
    }
    const key = lot ? `${lot.status}|${lot.currentPrice}|${lot.bidCount}|${busy}|${ctx.meId()}|${pending}|${lot.leader?.id}` : "none";
    if (key === actionsKey) return;
    actionsKey = key;
    if (!lot || lot.status !== "live") { actions.replaceChildren(); return; }
    if (!ctx.meId()) {
      actions.replaceChildren(h("button", { type: "button", class: "primary", onclick: () => ctx.signIn() }, `Đăng nhập ${loginName()} để trả giá`));
      return;
    }
    if (pending !== null) {
      const amount = pending;
      actions.replaceChildren(h("div", { class: "lot-confirm", role: "alertdialog", "aria-label": "Xác nhận trả giá" },
        h("p", {}, confirmBidText(lot, amount, ctx.meId())),
        h("div", { class: "lot-confirm-btns" },
          h("button", { type: "button", class: "lot-ok", onclick: () => { void send(amount); } }, `✓ Xác nhận trả ${vnd(amount)}`),
          h("button", { type: "button", onclick: () => { pending = null; drawActions(); } }, "Hủy"))));
      return;
    }
    const min = minBid(lot);
    const steps = [0, 1, 4].map((k) => min + k * (lot!.step ?? 0)).filter((v) => v <= maxBid(lot!));
    const input = h("input", { type: "text", inputMode: "numeric", placeholder: `≥ ${vnd(min)}`, "aria-label": "Số tiền tự nhập", value: typed });
    input.addEventListener("input", () => { typed = input.value; });
    actions.replaceChildren(
      h("div", { class: "lot-quick" }, ...steps.map((v, i) => h("button", {
        type: "button", class: i === 0 ? "primary" : "", disabled: busy, onclick: () => ask(v),
      }, i === 0 ? (lot!.bidCount ? `+1 bước · ${vnd(v)}` : `Trả giá khởi điểm · ${vnd(v)}`) : `+${i === 1 ? 2 : 5} bước · ${vnd(v)}`))),
      h("form", { class: "lot-custom", onsubmit: (e: Event) => {
        e.preventDefault();
        const v = Number(input.value.replace(/[.,\s]/g, ""));
        if (!Number.isInteger(v) || v <= 0) { msg.className = "err"; msg.textContent = "Nhập số tiền, ví dụ 1.250.000"; return; }
        ask(v);
      } }, input, h("button", { type: "submit", disabled: busy }, "Trả giá")),
    );
  };

  const drawAll = () => { drawGallery(); drawInfo(); drawStatus(); drawBids(); drawActions(); };

  // Lượt trả đầy đủ hơn (50 lượt) từ server; món không có trong trạng thái (vd. đã cũ) cũng lấy được.
  void api<LotPublic>(`/api/auctions/${lotId}`, { auth: false }).then((l) => {
    lot = { ...l, ...(findLot(lotId) ?? {}) };
    history = l.recentBids;
    drawAll();
  }, () => { if (!lot) drawStatus(); });

  m.onClose(onAuctionChange(() => {
    const fresh = findLot(lotId);
    if (!fresh) return;
    const prevTitle = lot?.title;
    lot = fresh;
    // Lượt trả mới nhất đứng đầu recentBids: ghép vào lịch sử đang có.
    const seen = new Set(history.map((b) => b.at + b.amount));
    history = [...fresh.recentBids.filter((b) => !seen.has(b.at + b.amount)), ...history];
    if (prevTitle !== fresh.title) drawGallery();
    drawInfo(); drawStatus(); drawBids(); drawActions();
  }));
  const timer = setInterval(drawStatus, 1000);
  m.onClose(() => clearInterval(timer));
  drawAll();
}
