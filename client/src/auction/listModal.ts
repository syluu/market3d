import { serverNow } from "../api.ts";
import { errMsg, h, openModal } from "../modal.ts";
import { thumbPath } from "../../../shared/seller.ts";
import type { AuctionCatalog, LotPublic } from "../../../shared/auction.ts";
import { auctionCtx, openLot } from "./lotModal.ts";
import {
  auctionState, clock, HIDDEN_PRICE_NOTE, loadCatalog, onAuctionChange, onAuctionEvent, outcomeText, price, startLabel,
} from "./store.ts";

export type ListTab = "upcoming" | "past";

/** Giờ mở đầy đủ: "20:05 · 03/12". */
function fullTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso), tz = "Asia/Ho_Chi_Minh";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: tz })
    + " · " + d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: tz });
}

/**
 * Popup "Danh sách đấu giá" (nút "Xem tất cả" ở bảng đấu giá): tab Sắp đấu (món đang đấu ở đầu + mọi món đã lên lịch, theo giờ
 * mở) và tab Đã xong (món đã chốt / hủy gần nhất). Bấm một món → popup món đó, có nút quay lại danh sách.
 * Tải lại khi có món mở / chốt / hủy / admin sửa; giá món đang đấu và nhãn "sau 3:05" cập nhật mỗi giây.
 */
export function openAuctionList(tab: ListTab = "upcoming") {
  const m = openModal("Danh sách đấu giá");
  m.body.classList.add("al-modal");
  let data: AuctionCatalog | null = null;
  let error = "";

  const tabBtn = (t: ListTab) => h("button", { type: "button", role: "tab", onclick: () => { tab = t; draw(); } });
  const tabs = { upcoming: tabBtn("upcoming"), past: tabBtn("past") };
  const liveBox = h("div", { class: "al-live" });
  const list = h("div", { class: "al-list", role: "tabpanel" });
  const pageLink = h("a", { class: "al-page-link", href: "/auction/", target: "_blank", rel: "noopener" }, "Mở trang đấu giá ↗");
  m.body.append(h("div", { class: "al-tabs", role: "tablist" }, tabs.upcoming, tabs.past), liveBox, list);
  if (!location.pathname.startsWith("/auction")) m.body.append(pageLink); // trên trang /auction thì liên kết trỏ về chính nó

  const open = (id: number) => openLot(id, { back: () => openAuctionList(tab) });
  const thumb = (l: LotPublic) => l.images[0]
    ? h("img", { src: auctionCtx().imageBase + thumbPath(l.images[0]), alt: "", loading: "lazy" })
    : h("span", { class: "al-noimg" }, "🔨");

  /** Nhãn giờ mở của từng dòng sắp đấu, cập nhật mỗi giây mà không dựng lại dòng (không nháy ảnh). */
  let clocks: { when: HTMLElement; at: HTMLElement; iso: string | null }[] = [];
  /** "sau 3:05" / "sắp bắt đầu" kèm giờ đầy đủ; còn lại nhãn đã là giờ ("10:02", "10:02 · 04/12") thì thôi. */
  const setClock = (c: (typeof clocks)[number]) => {
    const label = startLabel(c.iso);
    c.when.textContent = label;
    c.at.textContent = /^(sau|sắp)/.test(label) ? fullTime(c.iso) : "";
  };

  const upcomingRow = (l: LotPublic, i: number) => {
    const when = h("b", { class: "al-when" }), at = h("small", {});
    const c = { when, at, iso: l.startsAt };
    setClock(c);
    clocks.push(c);
    return h("button", { type: "button", class: "al-row", onclick: () => open(l.id) },
      h("span", { class: "al-no" }, String(i + 1)), thumb(l),
      h("span", { class: "al-text" },
        h("span", { class: "al-title" }, l.title),
        h("span", { class: "al-sub" }, when, at),
        h("span", { class: "al-sub", title: l.startPrice === null ? HIDDEN_PRICE_NOTE : "" },
          h("small", {}, "Khởi điểm ", h("b", {}, price(l.startPrice))), h("small", {}, "Bước ", price(l.step)))));
  };

  const pastRow = (l: LotPublic) =>
    h("button", { type: "button", class: "al-row" + (l.result === "sold" ? " sold" : ""), onclick: () => open(l.id) },
      thumb(l),
      h("span", { class: "al-text" },
        h("span", { class: "al-title" }, l.title),
        h("span", { class: "al-sub" }, h("b", { class: "al-out" }, outcomeText(l, auctionCtx().meId()))),
        h("span", { class: "al-sub" }, h("small", {}, l.endedAt ? fullTime(l.endedAt) : ""),
          l.bidCount ? h("small", {}, `${l.bidCount} lượt trả`) : "")));

  /** Món đang đấu ở đầu tab Sắp đấu; dựng lại mỗi giây / mỗi lượt trả (chỉ một dòng). */
  function drawLive() {
    const l = auctionState().live;
    if (tab !== "upcoming" || !l) { liveBox.replaceChildren(); return; }
    const left = Date.parse(l.endsAt!) - serverNow();
    const me = auctionCtx().meId();
    liveBox.replaceChildren(h("button", { type: "button", class: "al-row live", onclick: () => open(l.id) },
      h("span", { class: "al-no" }, "●"), thumb(l),
      h("span", { class: "al-text" },
        h("span", { class: "al-title" }, "Đang đấu: " + l.title),
        h("span", { class: "al-sub" }, h("b", {}, price(l.currentPrice ?? l.startPrice)),
          h("span", { class: "ab-clock" + (left <= 60_000 ? " hot" : "") }, "⏱ " + clock(left))),
        h("span", { class: "al-sub" }, h("small", {},
          l.leader ? (l.leader.id === me ? "Bạn đang dẫn" : "Đang dẫn: " + l.leader.name) : "Chưa có ai trả")))));
  }

  function draw() {
    const up = data?.upcoming ?? [], past = data?.past ?? [];
    tabs.upcoming.textContent = `Sắp đấu${data ? ` (${up.length})` : ""}`;
    tabs.past.textContent = `Đã xong${data ? ` (${past.length})` : ""}`;
    for (const t of ["upcoming", "past"] as const) {
      tabs[t].classList.toggle("on", tab === t);
      tabs[t].setAttribute("aria-selected", String(tab === t));
    }
    drawLive();
    clocks = [];
    if (!data) { list.replaceChildren(h("p", { class: error ? "err" : "muted" }, error || "Đang tải…")); return; }
    const rows = tab === "upcoming" ? up.map(upcomingRow) : past.map(pastRow);
    list.replaceChildren(...(rows.length ? rows : [h("p", { class: "muted al-empty" },
      tab === "upcoming" ? "Chưa có món nào được lên lịch đấu giá." : "Chưa có món nào đấu giá xong.")]));
  }

  async function reload() {
    try { data = await loadCatalog(); error = ""; } catch (e) { if (!data) error = errMsg(e); }
    draw();
  }

  // Danh sách chỉ đổi khi món mở / chốt / hủy hoặc admin sửa (không tải lại theo từng lượt trả).
  let pending: ReturnType<typeof setTimeout> | undefined;
  m.onClose(onAuctionEvent((e) => {
    if (e.type === "bid") return;
    clearTimeout(pending);
    pending = setTimeout(() => void reload(), 300);
  }));
  m.onClose(onAuctionChange(drawLive));
  const timer = setInterval(() => {
    drawLive();
    for (const c of clocks) setClock(c);
  }, 1000);
  m.onClose(() => { clearInterval(timer); clearTimeout(pending); });

  draw();
  void reload();
}
