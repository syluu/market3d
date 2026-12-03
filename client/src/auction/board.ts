import { serverNow } from "../api.ts";
import { h } from "../modal.ts";
import { thumbPath } from "../../../shared/seller.ts";
import type { LotPublic } from "../../../shared/auction.ts";
import { auctionCtx, openLot } from "./lotModal.ts";
import { openAuctionList } from "./listModal.ts";
import {
  auctionState, BidError, clock, HIDDEN_PRICE_NOTE, minBid, onAuctionChange, placeBid, price, showingResult, startLabel, upcomingTotal, vnd,
} from "./store.ts";

/**
 * Bảng đấu giá góc phải (dưới bảng Độ mượt): món đang đấu (giá, người dẫn, đồng hồ) + các món sắp tới; trong khoảng hiện kết
 * quả là người thắng. Bấm vào món → popup xem / trả giá; nút cuối bảng → popup danh sách đầy đủ (listModal.ts). Luôn hiện để
 * người chơi ghé xem lúc nào cũng được: không có gì đang đấu / sắp tới thì chỉ còn dòng báo + nút xem danh sách (món đã xong).
 * Màn hẹp: thu thành nút 🔨.
 */
/** Bảng đấu giá trong cột góc phải (index.html #rightCol), dưới bảng Độ mượt và box thông báo. */
export function mountAuctionBoard(column: HTMLElement): { refresh: () => void } {
  const list = h("div", { class: "ab-list" });
  const chip = h("button", { type: "button", class: "ab-chip", "aria-expanded": "false", title: "Đấu giá" }, "🔨");
  const head = h("div", { class: "ab-head" }, h("span", {}, "🔨 Đấu giá"),
    h("button", { type: "button", class: "ab-min", "aria-label": "Thu gọn", onclick: () => setOpen(false) }, "–"));
  const all = h("button", { type: "button", class: "ab-all", onclick: () => openAuctionList() });
  const box = h("aside", { class: "ab hidden", "aria-label": "Đấu giá" }, head, list, all);
  const root = h("div", { class: "ab-root" }, chip, box);
  column.append(root);

  let open = !matchMedia("(max-width: 560px)").matches;
  function setOpen(v: boolean) { open = v; chip.setAttribute("aria-expanded", String(v)); refresh(); }
  chip.addEventListener("click", () => setOpen(!open));

  const row = (l: LotPublic, live: boolean) => {
    const img = l.images[0] ? h("img", { src: auctionCtx().imageBase + thumbPath(l.images[0]), alt: "" }) : h("span", { class: "ab-noimg" }, "🔨");
    const me = auctionCtx().meId();
    let sub: Node;
    if (live) {
      const left = Date.parse(l.endsAt!) - serverNow();
      sub = h("span", { class: "ab-sub" },
        h("b", {}, price(l.currentPrice ?? l.startPrice)),
        h("span", { class: "ab-clock" + (left <= 60_000 ? " hot" : "") }, clock(left)),
        l.leader ? h("small", {}, l.leader.id === me ? "Bạn đang dẫn" : l.leader.name) : h("small", {}, "Chưa có ai trả"));
    } else {
      sub = h("span", { class: "ab-sub" }, h("small", {}, startLabel(l.startsAt)), h("small", { title: l.startPrice === null ? HIDDEN_PRICE_NOTE : "" }, "Khởi điểm " + price(l.startPrice)));
    }
    return h("button", { type: "button", class: "ab-row" + (live ? " live" : ""), onclick: () => openLot(l.id) },
      img, h("span", { class: "ab-text" }, h("span", { class: "ab-title" }, live ? "● " + l.title : l.title), sub));
  };

  function refresh() {
    const s = auctionState();
    const result = showingResult(s) ? s.lastResult : null;
    root.classList.toggle("is-live", !!s.live);
    box.classList.toggle("hidden", !open);
    if (!open) return;
    const me = auctionCtx().meId();
    const rows: Node[] = [];
    if (s.live) rows.push(row(s.live, true));
    if (result) {
      rows.push(h("button", { type: "button", class: "ab-result", onclick: () => openLot(result.id) },
        result.result === "sold"
          ? `🏆 ${result.winner?.id === me ? "Bạn" : result.winner?.name} thắng "${result.title}" · ${vnd(result.finalPrice!)}`
          : `"${result.title}": ${result.status === "cancelled" ? "đã hủy" : result.result === "reserve_not_met" ? "chưa đạt giá sàn" : "không có người trả giá"}`));
    }
    const shown = s.upcoming.slice(0, s.live ? 3 : 5);
    for (const l of shown) rows.push(row(l, false));
    if (!rows.length) rows.push(h("p", { class: "ab-empty" }, "Chưa có phiên đấu giá nào sắp diễn ra."));
    list.replaceChildren(...rows);
    const total = upcomingTotal(s), more = total - shown.length;
    all.textContent = more > 0 ? `Xem tất cả · còn ${more} món sắp đấu` : "Xem danh sách đấu giá";
  }

  onAuctionChange(refresh);
  setInterval(refresh, 1000); // đồng hồ + nhãn "sau 3:05"
  addEventListener("resize", refresh);
  refresh();
  return { refresh };
}

/**
 * Thanh trả giá nhanh khi đứng gần sân khấu (sân trước + sân khấu) và có món đang đấu: tên, giá, đồng hồ, "+1 bước" (bấm hai lần
 * trong 3 giây mới gửi), "Trả giá khác…" (popup).
 */
export function mountQuickBid(): { setNear: (near: boolean) => void } {
  const title = h("span", { class: "qb-title" });
  const priceEl = h("b", { class: "qb-price" });
  const time = h("span", { class: "qb-clock" });
  const plus = h("button", { type: "button", class: "primary qb-plus" });
  const more = h("button", { type: "button", class: "qb-more" }, "Trả giá khác…");
  const msg = h("small", { class: "qb-msg" });
  const bar = h("div", { class: "qb hidden", role: "group", "aria-label": "Trả giá nhanh" },
    h("div", { class: "qb-info" }, title, h("span", {}, priceEl, " · ", time)), plus, more, msg);
  document.body.append(bar);

  let near = false;
  let armed: { amount: number; until: number } | null = null;
  let busy = false;

  plus.addEventListener("click", async () => {
    const lot = auctionState().live;
    if (!lot || busy) return;
    if (!auctionCtx().meId()) { auctionCtx().signIn(); return; }
    const amount = minBid(lot);
    if (!armed || armed.amount !== amount || Date.now() > armed.until) {
      armed = { amount, until: Date.now() + 3000 };
      msg.textContent = "";
      draw();
      return;
    }
    armed = null;
    busy = true;
    draw();
    try { await placeBid(lot.id, amount); msg.textContent = `Đã trả ${vnd(amount)}`; }
    catch (e) { msg.textContent = e instanceof BidError ? e.message : String(e); }
    busy = false;
    draw();
  });
  more.addEventListener("click", () => { const l = auctionState().live; if (l) openLot(l.id); });

  function draw() {
    const lot = auctionState().live;
    const show = near && !!lot && !document.body.classList.contains("customizing");
    bar.classList.toggle("hidden", !show);
    if (!show || !lot) return;
    const left = Date.parse(lot.endsAt!) - serverNow();
    title.textContent = lot.title;
    priceEl.textContent = lot.currentPrice !== null ? price(lot.currentPrice) : `Khởi điểm ${price(lot.startPrice)}`;
    time.textContent = "⏱ " + clock(left);
    time.classList.toggle("hot", left <= 60_000);
    const amount = minBid(lot);
    if (armed && (armed.amount !== amount || Date.now() > armed.until)) armed = null;
    plus.disabled = busy;
    plus.textContent = !auctionCtx().meId() ? "Đăng nhập để trả giá"
      : armed ? `Bấm lần nữa: trả ${vnd(amount)}` : lot.bidCount ? `+1 bước · ${vnd(amount)}` : `Trả ${vnd(amount)}`;
    plus.classList.toggle("armed", !!armed);
  }

  onAuctionChange(draw);
  setInterval(draw, 500);
  return { setNear: (v: boolean) => { if (v !== near) { near = v; draw(); } } };
}

/** Câu ghi vào khung chat khi chốt (dùng cả cho thông báo của bảng). */
export function resultLine(l: LotPublic, meId: string | null): string {
  if (l.status === "cancelled") return `🔨 "${l.title}" đã bị hủy${l.cancelReason ? `: ${l.cancelReason}` : ""}`;
  if (l.result === "sold") return `🏆 ${l.winner?.id === meId ? "Bạn" : l.winner?.name} thắng "${l.title}" với ${vnd(l.finalPrice!)}`;
  if (l.result === "reserve_not_met") return `🔨 "${l.title}": chưa đạt giá sàn, không bán`;
  return `🔨 "${l.title}": không có người trả giá`;
}

