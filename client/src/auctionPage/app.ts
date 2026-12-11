import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "../admin/html.ts";
import { serverNow } from "../api.ts";
import { loginName, signIn } from "../auth.ts";
import { openLot } from "../auction/lotModal.ts";
import { openAuctionList } from "../auction/listModal.ts";
import { wonRows } from "../auction/payment.ts";
import {
  auctionState, clock, HIDDEN_PRICE_NOTE, onAuctionChange, onWonChange, outcomeText, price, showingResult, startLabel,
  upcomingTotal, vnd, wonLots,
} from "../auction/store.ts";
import { thumbPath } from "../../../shared/seller.ts";
import { UPCOMING_MAX, type LotPublic, type MySubmission } from "../../../shared/auction.ts";
import { SubmitForm } from "./submitForm.ts";
import { MySubmissions } from "./mySubmissions.ts";

/** Dựng lại khi trạng thái / món thắng đổi, và mỗi giây (đồng hồ, nhãn "sau 3:05") theo giờ server. */
function useAuctionData() {
  const [, bump] = useState(0);
  useEffect(() => {
    const re = () => bump((n) => n + 1);
    const offs = [onAuctionChange(re), onWonChange(re)];
    const timer = setInterval(re, 1000);
    return () => { offs.forEach((f) => f()); clearInterval(timer); };
  }, []);
}

const Thumb = (p: { lot: LotPublic; imageBase: string; big?: boolean }) => p.lot.images[0]
  ? html`<img class=${p.big ? "ap-img big" : "ap-img"} src=${p.imageBase + thumbPath(p.lot.images[0])} alt="" />`
  : html`<span class=${p.big ? "ap-img big none" : "ap-img none"}>🔨</span>`;

function LiveCard(p: { lot: LotPublic; imageBase: string; meId: string | null }) {
  const l = p.lot;
  const left = Date.parse(l.endsAt ?? "") - serverNow();
  const mine = !!p.meId && l.leader?.id === p.meId;
  return html`<article class="ap-card live">
    <${Thumb} lot=${l} imageBase=${p.imageBase} big />
    <div class="ap-main">
      <h3>${l.title}</h3>
      <div class="ap-priceline">
        <b class="ap-price">${price(l.currentPrice ?? l.startPrice)}</b>
        <span class=${"ap-clock" + (left <= 60_000 ? " hot" : "")}>⏱ ${clock(left)}</span>
      </div>
      <p class="ap-meta">
        ${l.leader ? (mine ? "Bạn đang dẫn" : `${l.leader.name} đang dẫn`) : "Chưa có ai trả giá"} · ${l.bidCount} lượt
        ${l.reserveMet === true ? " · ✓ Đạt giá sàn" : l.reserveMet === false ? " · Chưa đạt giá sàn" : ""}
      </p>
      ${l.recentBids.length ? html`<p class="ap-bids">Lượt trả gần nhất: ${l.recentBids.map((b) => `${b.name} ${vnd(b.amount)}`).join(" · ")}</p>` : null}
      <div class="ap-actions">
        ${p.meId
          ? html`<button class="ap-bid" onClick=${() => openLot(l.id)}>Trả giá</button>`
          : html`<button class="ap-bid" onClick=${() => { void signIn(); }}>Đăng nhập ${loginName()} để trả giá</button>`}
        <button class="ap-ghost" onClick=${() => openLot(l.id)}>Chi tiết</button>
      </div>
    </div>
  </article>`;
}

const Row = (p: { lot: LotPublic; imageBase: string; sub: string; subTitle?: string }) => html`
  <button class="ap-row" onClick=${() => openLot(p.lot.id)}>
    <${Thumb} lot=${p.lot} imageBase=${p.imageBase} />
    <span class="ap-text"><b>${p.lot.title}</b><small title=${p.subTitle ?? ""}>${p.sub}</small></span>
  </button>`;

/** Khung chứa các phần tử DOM do store/payment dựng (wonRows). */
function WonList() {
  const box = useRef<HTMLDivElement>(null);
  const list = wonLots();
  // wonRows không phụ thuộc thời gian: chỉ dựng lại khi danh sách đổi (App dựng lại mỗi giây).
  useEffect(() => { box.current?.replaceChildren(...wonRows(list)); }, [list]);
  return html`<div ref=${box}></div>`;
}

/** Đăng ký món + "Món tôi đăng ký" (chỉ người đã đăng nhập). 403 từ server (không đủ quyền) → ẩn nút, hiện lý do một lần. */
function Submissions(p: { imageBase: string }) {
  const [form, setForm] = useState<MySubmission | "new" | null>(null);
  const [rev, setRev] = useState(0);
  const [denied, setDenied] = useState("");
  const [notice, setNotice] = useState("");
  /** Chưa biết thì cho hiện (server vẫn chặn bằng 403); /mine báo không đủ quyền thì ẩn cả nút lẫn mục. */
  const [canSubmit, setCanSubmit] = useState(true);
  const deny = (msg: string) => { setDenied(msg); setForm(null); };
  const changed = () => { setForm(null); setNotice(""); setRev((n) => n + 1); };
  const stale = (msg: string) => { setForm(null); setNotice(msg); setRev((n) => n + 1); };
  const open = (f: MySubmission | "new") => { setNotice(""); setForm(f); };
  return html`
    ${canSubmit || denied ? html`<section id="ap-submit">
      <h2>Đăng ký món</h2>
      ${denied ? html`<p class="ap-err" role="alert">${denied}</p>`
        : form ? html`<${SubmitForm} key=${form === "new" ? "new" : form.id} lot=${form === "new" ? null : form} imageBase=${p.imageBase}
            onDone=${changed} onCancel=${() => setForm(null)} onDenied=${deny} onStale=${stale} />`
        : html`<button class="ap-ghost" onClick=${() => open("new")}>+ Đăng ký món</button>`}
    </section>` : null}
    <section id="ap-mine">
      <h2>Món tôi đăng ký</h2>
      <${MySubmissions} imageBase=${p.imageBase} rev=${rev} notice=${notice} onEdit=${open} onChanged=${changed} onDenied=${deny} onCanSubmit=${setCanSubmit} />
    </section>`;
}

/** Trang /auction: xem và trả giá (popup món / danh sách / thanh toán dùng lại của chợ). */
export function App(p: { imageBase: string; meId: string | null }) {
  useAuctionData();
  const s = auctionState();
  const won = wonLots();
  const result = showingResult(s) ? s.lastResult : null;

  return html`<div class="ap-wrap">
    <header class="ap-top">
      <h1>🔨 Đấu giá thiện nguyện</h1>
      <nav>
        <a class="ap-ghost" href="/">Vào chợ 3D</a>
        ${p.meId ? null : html`<button class="ap-ghost" onClick=${() => { void signIn(); }}>Đăng nhập ${loginName()}</button>`}
      </nav>
    </header>

    <section>
      <h2>Đang đấu</h2>
      ${s.live ? html`<${LiveCard} lot=${s.live} imageBase=${p.imageBase} meId=${p.meId} />` : html`<p class="ap-empty">Hiện chưa có món nào đang đấu giá.</p>`}
      ${result ? html`<button class="ap-result" onClick=${() => openLot(result.id)}>${result.title}: ${outcomeText(result, p.meId)}</button>` : null}
    </section>

    <section>
      <h2>Sắp đấu${upcomingTotal(s) ? ` (${upcomingTotal(s)})` : ""}</h2>
      ${s.upcoming.length
        ? s.upcoming.slice(0, UPCOMING_MAX).map((l) => html`<${Row} key=${l.id} lot=${l} imageBase=${p.imageBase}
            sub=${`${startLabel(l.startsAt)} · Khởi điểm ${price(l.startPrice)}`} subTitle=${l.startPrice === null ? HIDDEN_PRICE_NOTE : ""} />`)
        : html`<p class="ap-empty">Chưa có món nào được lên lịch.</p>`}
      ${s.upcoming.length ? html`<button class="ap-ghost" onClick=${() => openAuctionList("upcoming")}>Xem tất cả</button>` : null}
    </section>

    <section>
      <h2>Đã xong</h2>
      <button class="ap-ghost" onClick=${() => openAuctionList("past")}>Xem các món đã đấu giá xong</button>
    </section>

    ${p.meId ? html`<section>
      <h2>Món tôi thắng${won.length ? ` (${won.length})` : ""}</h2>
      ${won.length ? html`<${WonList} />` : html`<p class="ap-empty">Bạn chưa thắng món nào.</p>`}
    </section>` : null}

    ${p.meId ? html`<${Submissions} imageBase=${p.imageBase} />` : null}
  </div>`;
}
