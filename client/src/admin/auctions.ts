import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api, serverNow } from "../api.ts";
import { uploadAuctionImage } from "../ui/upload.ts";
import { thumbPath } from "../../../shared/seller.ts";
import { BANKS, bankName, formatVnd, formatVnTime, type PaymentInfo } from "../../../shared/orders.ts";
import {
  DURATION_SEC, EXTEND_SEC, LOT_DESC_MAX, LOT_IMAGES_MAX, LOT_RESULT_LABEL, LOT_STATUS_LABEL, LOT_TITLE_MAX, ownerSplit,
  PAY_STATUSES, PAY_STATUS_LABEL, REJECT_REASON_MAX, STEP_MIN, suggestStep, type AdminBidView, type AdminLot, type PayStatus,
} from "../../../shared/auction.ts";

/**
 * Tab Đấu giá (admin): danh sách món riêng (không liên quan hàng của sạp). Món lên lịch tự chạy đúng giờ, mỗi lúc một món;
 * "Bắt đầu ngay" = đặt giờ bắt đầu là bây giờ. Kết quả & thanh toán của người thắng ở cuối tab.
 */

interface Draft {
  id: number | null;
  title: string; description: string; images: string[];
  startPrice: string; step: string; reservePrice: string;
  durationMin: string; extendWindowSec: string; extendSec: string;
  /** datetime-local (giờ máy); rỗng = để nháp */
  startsAt: string;
}

const newDraft = (): Draft => ({
  id: null, title: "", description: "", images: [], startPrice: "", step: "", reservePrice: "",
  durationMin: String(DURATION_SEC.default / 60), extendWindowSec: String(EXTEND_SEC.default), extendSec: String(EXTEND_SEC.default),
  startsAt: "",
});

/** ISO → giá trị cho <input type="datetime-local"> theo giờ máy. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const fromLot = (l: AdminLot): Draft => ({
  id: l.id, title: l.title, description: l.description, images: [...l.images],
  startPrice: String(l.startPrice), step: String(l.step), reservePrice: l.reservePrice === null ? "" : String(l.reservePrice),
  durationMin: String(Math.round((l.durationSec / 60) * 100) / 100), extendWindowSec: String(l.extendWindowSec), extendSec: String(l.extendSec),
  startsAt: l.status === "scheduled" ? toLocalInput(l.startsAt) : "",
});

/** Số tiền gõ tay: bỏ dấu chấm / phẩy / khoảng trắng ("1.200.000" → 1200000). */
const money = (s: string) => Number(s.replace(/[.,\s]/g, ""));

function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : String(m)) + ":" + String(r).padStart(2, "0");
}

function LotForm(p: { draft: Draft; imageBase: string; pending?: boolean; onDone: () => void; onCancel: () => void }) {
  const [d, setD] = useState(p.draft);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [upload, setUpload] = useState<number | null>(null);
  const set = (x: Partial<Draft>) => setD((cur) => ({ ...cur, ...x }));

  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, LOT_IMAGES_MAX - d.images.length);
    input.value = "";
    for (const f of files) {
      setUpload(0);
      try {
        const path = await uploadAuctionImage(f, (x) => setUpload(Math.round(x * 100)));
        setD((cur) => ({ ...cur, images: [...cur.images, path] }));
      } catch (er) { setErr(`Không tải được ảnh: ${errMsg(er)}`); }
    }
    setUpload(null);
  };
  const move = (i: number, dir: -1 | 1) => {
    const n = [...d.images];
    [n[i], n[i + dir]] = [n[i + dir], n[i]];
    set({ images: n });
  };

  const save = async (e: Event) => {
    e.preventDefault();
    setErr("");
    const body = {
      title: d.title, description: d.description, images: d.images,
      startPrice: money(d.startPrice), step: money(d.step),
      reservePrice: d.reservePrice.trim() ? money(d.reservePrice) : null,
      durationSec: Math.round(Number(d.durationMin) * 60),
      extendWindowSec: Number(d.extendWindowSec), extendSec: Number(d.extendSec),
    };
    setBusy(true);
    try {
      const lot = d.id === null
        ? await api<AdminLot>("/api/admin/auctions", { method: "POST", body: JSON.stringify(body) })
        : await api<AdminLot>(`/api/admin/auctions/${d.id}`, { method: "PATCH", body: JSON.stringify(body) });
      // Đã tạo: lần Lưu sau (nếu bước lên lịch dưới đây lỗi) là sửa, không tạo trùng.
      if (d.id === null) setD((cur) => ({ ...cur, id: lot.id }));
      if (!p.pending && d.startsAt) {
        const t = new Date(d.startsAt);
        if (!Number.isFinite(t.getTime())) throw new Error("Giờ bắt đầu không hợp lệ");
        await api(`/api/admin/auctions/${lot.id}/schedule`, { method: "POST", body: JSON.stringify({ startsAt: t.toISOString() }) });
      } else if (!p.pending && lot.status === "scheduled") {
        await api(`/api/admin/auctions/${lot.id}/unschedule`, { method: "POST", body: "{}" });
      }
      p.onDone();
    } catch (er) { setErr(errMsg(er)); }
    setBusy(false);
  };

  const start = money(d.startPrice);
  return html`
    <form class="card wide" onSubmit=${save}>
      <h3>${d.id === null ? "Thêm món đấu giá" : "Sửa món đấu giá"}</h3>
      <div class="field">Ảnh <small class="muted">(tối đa ${LOT_IMAGES_MAX}, ảnh đầu hiện trên màn hình sân khấu)</small>
        <div class="images">
          ${d.images.map((path, i) => html`<figure key=${path} class="thumb">
            <img src=${p.imageBase + thumbPath(path)} alt="" />
            <div class="thumb-act">
              <button type="button" disabled=${i === 0} aria-label="Lên trước" onClick=${() => move(i, -1)}>‹</button>
              <button type="button" disabled=${i === d.images.length - 1} aria-label="Ra sau" onClick=${() => move(i, 1)}>›</button>
              <button type="button" class="danger" aria-label="Bỏ ảnh" onClick=${() => set({ images: d.images.filter((x) => x !== path) })}>✕</button>
            </div>
          </figure>`)}
          ${upload !== null && html`<figure class="thumb job"><progress max="100" value=${upload}></progress><small class="muted">${upload}%</small></figure>`}
        </div>
        ${d.images.length < LOT_IMAGES_MAX && upload === null && html`<label class="pick">+ Thêm ảnh
          <input type="file" accept="image/*" multiple hidden onChange=${pick} /></label>`}
      </div>
      <label>Tên <input required maxLength=${LOT_TITLE_MAX} value=${d.title} onInput=${(e: Event) => set({ title: val(e) })} /></label>
      <label>Mô tả <textarea rows="3" maxLength=${LOT_DESC_MAX} value=${d.description} onInput=${(e: Event) => set({ description: val(e) })}></textarea></label>
      <div class="row2">
        <label>Giá khởi điểm (đ) <input required inputmode="numeric" value=${d.startPrice}
          onInput=${(e: Event) => set({ startPrice: val(e) })}
          onBlur=${() => { if (!d.step && Number.isFinite(start) && start > 0) set({ step: String(suggestStep(start)) }); }} /></label>
        <label>Bước giá (đ) <input required inputmode="numeric" value=${d.step} placeholder=${`≥ ${STEP_MIN.toLocaleString("vi-VN")}`}
          onInput=${(e: Event) => set({ step: val(e) })} /></label>
        <label>Giá sàn ẩn (đ) <small class="muted">(không bắt buộc, không ai thấy số này)</small>
          <input inputmode="numeric" value=${d.reservePrice} onInput=${(e: Event) => set({ reservePrice: val(e) })} /></label>
        <label>Thời lượng (phút) <input required type="number" min="0.5" max="1440" step="0.5" value=${d.durationMin}
          onInput=${(e: Event) => set({ durationMin: val(e) })} /></label>
        <label>Cộng giờ khi còn ≤ (giây) <input required type="number" min="0" max=${EXTEND_SEC.max} value=${d.extendWindowSec}
          onInput=${(e: Event) => set({ extendWindowSec: val(e) })} /></label>
        <label>…thì cộng thêm (giây) <input required type="number" min="0" max=${EXTEND_SEC.max} value=${d.extendSec}
          onInput=${(e: Event) => set({ extendSec: val(e) })} /></label>
      </div>
      ${!p.pending && html`<label>Giờ bắt đầu <small class="muted">(để trống = lưu nháp; món tự chạy đúng giờ)</small>
        <input type="datetime-local" value=${d.startsAt} onInput=${(e: Event) => set({ startsAt: val(e) })} /></label>`}
      <p class="muted"><small>Ví dụ cộng giờ 60 / 60: còn 40 giây mà có người trả giá thì còn 1 phút 40 giây. Đặt 0 để tắt.</small></p>
      <div class="row">
        <button class="primary" disabled=${busy || upload !== null}>${busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" onClick=${p.onCancel}>Hủy</button>
      </div>
      ${err && html`<p class="err">${err}</p>`}
    </form>`;
}

/** Admin sửa / xóa tài khoản nhận tiền của chủ món (bất cứ lúc nào, kể cả sau khi bán). */
function PayoutEditor(p: { lot: AdminLot; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<PaymentInfo>({ bank: BANKS[0].bin, account: "", name: "" });
  const put = (payout: PaymentInfo | null) =>
    p.run(async () => {
      await api(`/api/admin/auctions/${p.lot.id}/owner-payout`, { method: "PUT", body: JSON.stringify({ payout }) });
      setOpen(false);
    });
  if (!open) return html`<button type="button" disabled=${p.busy}
    onClick=${() => { setF(p.lot.ownerPayout ?? { bank: BANKS[0].bin, account: "", name: "" }); setOpen(true); }}>Sửa tài khoản nhận tiền</button>`;
  return html`<div class="row">
    <select aria-label="Ngân hàng" value=${f.bank} onChange=${(e: Event) => setF({ ...f, bank: val(e) })}>
      ${BANKS.map((b) => html`<option value=${b.bin}>${b.name}</option>`)}
    </select>
    <input aria-label="Số tài khoản" inputmode="numeric" placeholder="Số tài khoản" value=${f.account} onInput=${(e: Event) => setF({ ...f, account: val(e) })} />
    <input aria-label="Tên chủ tài khoản" placeholder="Tên chủ tài khoản" value=${f.name} onInput=${(e: Event) => setF({ ...f, name: val(e) })} />
    <button type="button" class="primary" disabled=${p.busy} onClick=${() => { void put(f); }}>Lưu</button>
    ${p.lot.ownerPayout && html`<button type="button" class="danger" disabled=${p.busy}
      onClick=${() => { if (confirm("Xóa tài khoản nhận tiền của chủ món?")) void put(null); }}>Xóa tài khoản</button>`}
    <button type="button" onClick=${() => setOpen(false)}>Đóng</button>
  </div>`;
}

function Bids(p: { lotId: number }) {
  const [bids, setBids] = useState<AdminBidView[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ bids: AdminBidView[] }>(`/api/admin/auctions/${p.lotId}/bids`).then((r) => setBids(r.bids), (e) => setErr(errMsg(e)));
  }, [p.lotId]);
  if (!bids) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;
  if (!bids.length) return html`<p class="muted">Chưa có lượt trả giá.</p>`;
  return html`<table><thead><tr><th>Giờ</th><th>Người trả</th><th>Số tiền</th></tr></thead><tbody>
    ${bids.map((b) => html`<tr key=${b.id}><td>${formatVnTime(b.at)}</td><td>${b.name}<br /><small class="muted">${b.email}</small></td><td>${formatVnd(b.amount)}</td></tr>`)}
  </tbody></table>`;
}

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadResults(lots: AdminLot[]) {
  const rows = [["Mã", "Món", "Người thắng", "Email", "Giá", "Thanh toán", "Chốt lúc",
    "Chủ món", "Email chủ món", "Trả chủ món", "Quyên góp", "Đã trả chủ món lúc"]];
  for (const l of lots) {
    const split = l.submittedBy && l.finalPrice !== null ? ownerSplit(l.finalPrice, l.startPrice) : null;
    rows.push([l.payCode ?? "", l.title, l.winner?.name ?? "", l.winnerEmail ?? "", String(l.finalPrice ?? ""),
      l.payStatus ? PAY_STATUS_LABEL[l.payStatus] : "", l.endedAt ? formatVnTime(l.endedAt) : "",
      l.submittedBy?.name ?? "", l.submittedBy?.email ?? "", split ? String(split.owner) : "", split ? String(split.charity) : "",
      l.ownerPaidAt ? formatVnTime(l.ownerPaidAt) : ""]);
  }
  const blob = new Blob(["﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dau-gia-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function AuctionsTab(p: { imageBase: string }) {
  const [lots, setLots] = useState<AdminLot[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [showRejected, setShowRejected] = useState(false);
  /** Món chờ duyệt đang nhập lý do từ chối */
  const [rejecting, setRejecting] = useState<{ id: number; reason: string } | null>(null);
  const [, setTick] = useState(0);
  const seq = useRef(0);

  const load = async () => {
    const n = ++seq.current;
    try {
      const r = await api<{ lots: AdminLot[] }>("/api/admin/auctions");
      if (n === seq.current) { setLots(r.lots); setErr(""); }
    } catch (e) { if (n === seq.current) setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, []);
  // Có món đang đấu / sắp tới giờ: tải lại mỗi 3 giây (giá, người dẫn, chuyển trạng thái), đồng hồ chạy mỗi giây.
  const active = !!lots?.some((l) => l.status === "live" || (l.status === "scheduled" && Date.parse(l.startsAt!) - serverNow() < 60_000));
  useEffect(() => {
    if (!active) return;
    const a = setInterval(() => { void load(); }, 3000);
    const b = setInterval(() => setTick((x) => x + 1), 1000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [active]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr("");
    try { await fn(); await load(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const post = (id: number, action: string, body: object = {}) =>
    run(() => api(`/api/admin/auctions/${id}/${action}`, { method: "POST", body: JSON.stringify(body) }));

  if (!lots) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;

  const live = lots.filter((l) => l.status === "live");
  const queue = lots.filter((l) => l.status === "draft" || l.status === "scheduled"); // theo sort
  const scheduled = queue.filter((l) => l.status === "scheduled").sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!) || a.sort - b.sort);
  const drafts = queue.filter((l) => l.status === "draft");
  const done = lots.filter((l) => l.status === "ended" || l.status === "cancelled")
    .sort((a, b) => Date.parse(b.endedAt ?? b.createdAt) - Date.parse(a.endedAt ?? a.createdAt));
  const pending = lots.filter((l) => l.status === "pending")
    .sort((a, b) => Date.parse(a.submittedAt ?? a.createdAt) - Date.parse(b.submittedAt ?? b.createdAt));
  const rejected = lots.filter((l) => l.status === "rejected")
    .sort((a, b) => Date.parse(b.submittedAt ?? b.createdAt) - Date.parse(a.submittedAt ?? a.createdAt));
  const sold = done.filter((l) => l.winner);
  const shownDone = unpaidOnly ? sold.filter((l) => l.payStatus === "unpaid" || l.payStatus === "claimed") : done;

  const reorder = (list: AdminLot[], i: number, d: -1 | 1) => {
    const ids = list.map((l) => l.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    void run(() => api("/api/admin/auctions/order", { method: "PUT", body: JSON.stringify({ ids }) }));
  };
  const startNow = (l: AdminLot) => {
    if (confirm(`Bắt đầu đấu giá "${l.title}" ngay bây giờ?${live.length ? " (Món đang đấu chốt xong thì món này mới mở.)" : ""}`)) void post(l.id, "schedule", { startsAt: "now" });
  };
  const cancel = (l: AdminLot) => {
    const reason = prompt(l.status === "live"
      ? `Hủy phiên đang đấu "${l.title}"? Không có người thắng. Lý do (người chơi sẽ thấy, có thể để trống):`
      : `Hủy món "${l.title}"? Lý do (có thể để trống):`, "");
    if (reason !== null) void post(l.id, "cancel", { reason });
  };
  const remove = (l: AdminLot) => {
    const msg = l.winner
      ? `Xóa hẳn "${l.title}"? Món này đã có người thắng (${l.winner.name}, ${formatVnd(l.finalPrice ?? 0)}).\n`
        + "Món và mọi lượt trả giá bị xóa vĩnh viễn, rời giỏ của người thắng (không gửi thông báo). Chỉ nên dùng để dọn dữ liệu thử."
      : `Xóa hẳn "${l.title}"${l.bidCount ? ` cùng ${l.bidCount} lượt trả giá` : ""}? Không khôi phục được.`;
    if (confirm(msg)) void run(() => api(`/api/admin/auctions/${l.id}`, { method: "DELETE" }));
  };
  const setPay = (l: AdminLot, status: PayStatus) =>
    run(() => api(`/api/admin/auctions/${l.id}/pay`, { method: "PUT", body: JSON.stringify({ status }) }));
  /** Người thắng không thanh toán: hủy kết quả (bắt buộc lý do) → sau đó Đấu lại hoặc Mời người giá cao thứ hai. */
  const voidResult = (l: AdminLot) => {
    const reason = prompt(`Hủy kết quả "${l.title}" vì ${l.winner?.name ?? "người thắng"} không thanh toán?\n`
      + "Món sẽ rời giỏ của họ (họ nhận được thông báo). Sau đó bạn có thể Đấu lại hoặc Mời người giá cao thứ hai.\n\n"
      + "Lý do (bắt buộc, chỉ admin thấy):", "Không thanh toán");
    if (reason === null) return;
    if (!reason.trim()) { setErr("Cần nhập lý do hủy kết quả"); return; }
    void post(l.id, "void", { reason });
  };
  const offer = (l: AdminLot) => {
    if (confirm(`Mời người trả giá cao nhất còn lại của "${l.title}" mua với giá cao nhất họ đã trả?\n`
      + "(Không tính những người thắng đã bị hủy.) Họ thành người thắng mới, chờ thanh toán với cùng mã chuyển khoản.")) void post(l.id, "offer");
  };

  const approve = (l: AdminLot) => {
    if (confirm(`Duyệt "${l.title}"? Món chuyển về Nháp để bạn lên lịch đấu giá.`)) void post(l.id, "approve");
  };
  const submitReject = () => {
    if (!rejecting) return;
    const reason = rejecting.reason.trim();
    if (!reason) { setErr("Cần nhập lý do từ chối"); return; }
    void run(async () => {
      await api(`/api/admin/auctions/${rejecting.id}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
      setRejecting(null);
    });
  };
  const setOwnerPaid = (l: AdminLot, paid: boolean) =>
    run(() => api(`/api/admin/auctions/${l.id}/owner-paid`, { method: "PUT", body: JSON.stringify({ paid }) }));
  const owner = (l: AdminLot) => l.submittedBy && html`<small class="muted">Của: ${l.submittedBy.name} (${l.submittedBy.email})</small><br />`;
  const payoutText = (l: AdminLot) => l.ownerPayout
    ? `${bankName(l.ownerPayout.bank)} · ${l.ownerPayout.account} · ${l.ownerPayout.name}`
    : "chưa có tài khoản, liên hệ chủ món";
  const ownerPay = (l: AdminLot) => {
    if (!l.submittedBy || !l.winner || l.finalPrice === null) return null;
    const split = ownerSplit(l.finalPrice, l.startPrice);
    const paidOk = l.payStatus === "paid" || l.payStatus === "delivered";
    return html`<br /><small class="muted">Trả chủ món: ${formatVnd(split.owner)} → ${payoutText(l)}<br />
      Quyên góp: ${formatVnd(split.charity)}${l.ownerPaidAt ? html`<br /><span class="ok">Đã trả chủ món ${formatVnTime(l.ownerPaidAt)}</span>` : ""}</small>
      <br /><${PayoutEditor} lot=${l} busy=${busy} run=${run} />
      ${paidOk && html`<br /><button disabled=${busy} onClick=${() => { void setOwnerPaid(l, !l.ownerPaidAt); }}>
        ${l.ownerPaidAt ? "Bỏ đánh dấu" : "Đã trả chủ món"}</button>`}`;
  };

  const thumb = (l: AdminLot) => l.images[0]
    ? html`<img class="lot-thumb" src=${p.imageBase + thumbPath(l.images[0])} alt="" />`
    : html`<span class="lot-thumb noimg"></span>`;
  const prices = (l: AdminLot) => html`<small class="muted">Khởi điểm ${formatVnd(l.startPrice)} · bước ${formatVnd(l.step)}
    ${l.reservePrice !== null ? html` · sàn ${formatVnd(l.reservePrice)}` : ""} · ${Math.round(l.durationSec / 6) / 10} phút</small>`;
  const bidsToggle = (l: AdminLot) => l.bidCount > 0 && html`<button type="button" onClick=${() => setOpen(open === l.id ? null : l.id)}>
    ${open === l.id ? "Ẩn" : "Lượt trả"} (${l.bidCount})</button>`;

  return html`
    <div class="bar">
      <span><b>${live.length ? "🔴 Đang đấu giá" : "Không có món nào đang đấu"}</b> · ${scheduled.length} sắp tới · ${drafts.length} nháp</span>
      <span class="grow"></span>
      <button class="primary" disabled=${busy || draft !== null} onClick=${() => setDraft(newDraft())}>+ Thêm món</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${draft && html`<${LotForm} draft=${draft} imageBase=${p.imageBase} pending=${draft.id !== null && lots.some((l) => l.id === draft.id && l.status === "pending")}
      onDone=${() => { setDraft(null); void load(); }} onCancel=${() => setDraft(null)} />`}

    ${live.map((l) => html`<div class="card wide lot-live" key=${l.id}>
      <div class="lot-row">${thumb(l)}
        <div class="grow"><b>${l.title}</b><br />${owner(l)}
          <span class="lot-price">${l.currentPrice !== null ? formatVnd(l.currentPrice) : "Chưa có ai trả"}</span>
          ${l.leader && html` · ${l.leader.name}`} · ${l.bidCount} lượt
          ${l.reservePrice !== null && html` · <span class=${l.reserveMet ? "ok" : "err"}>${l.reserveMet ? "đã đạt" : "chưa đạt"} giá sàn</span>`}<br />
          ${prices(l)}</div>
        <div class="lot-clock">${mmss(Date.parse(l.endsAt!) - serverNow())}</div>
      </div>
      <div class="row">${bidsToggle(l)}<button type="button" class="danger" disabled=${busy} onClick=${() => cancel(l)}>Hủy phiên</button></div>
      ${open === l.id && html`<${Bids} lotId=${l.id} />`}
    </div>`)}

    <h3>Chờ duyệt (${pending.length})</h3>
    ${!pending.length ? html`<p class="muted">Không có món nào chờ duyệt.</p>` : html`<table class="stack"><tbody>
      ${pending.map((l) => html`<tr key=${l.id}>
        <td class="pic">${thumb(l)}</td>
        <td><b>${l.title}</b><br />${owner(l)}<small class="muted">Khởi điểm ${formatVnd(l.startPrice)} · tài khoản nhận tiền: ${payoutText(l)}</small>
          <br /><${PayoutEditor} lot=${l} busy=${busy} run=${run} />
          ${rejecting?.id === l.id && html`<div class="row">
            <input maxLength=${REJECT_REASON_MAX} placeholder="Lý do từ chối (người đăng sẽ thấy)" value=${rejecting.reason}
              onInput=${(e: Event) => setRejecting({ id: l.id, reason: val(e) })} />
            <button class="danger" disabled=${busy} onClick=${submitReject}>Xác nhận từ chối</button>
            <button type="button" onClick=${() => setRejecting(null)}>Không</button>
          </div>`}</td>
        <td class="act">
          <button disabled=${busy || draft !== null} onClick=${() => setDraft(fromLot(l))}>Sửa</button>
          <button class="primary" disabled=${busy} onClick=${() => approve(l)}>Duyệt</button>
          <button class="danger" disabled=${busy} onClick=${() => setRejecting({ id: l.id, reason: "" })}>Từ chối</button>
          <button class="danger" disabled=${busy} onClick=${() => remove(l)}>Xóa</button>
        </td></tr>`)}
    </tbody></table>`}

    <h3>Sắp đấu giá</h3>
    ${!scheduled.length ? html`<p class="muted">Chưa có món nào được lên lịch.</p>` : html`<table class="stack"><tbody>
      ${scheduled.map((l) => html`<tr key=${l.id}>
        <td class="pic">${thumb(l)}</td>
        <td><b>${l.title}</b><br />${owner(l)}${prices(l)}</td>
        <td>${formatVnTime(l.startsAt!)}${Date.parse(l.startsAt!) <= serverNow() ? html`<br /><small class="muted">chờ món trước</small>` : ""}</td>
        <td class="act">
          <button disabled=${busy} onClick=${() => startNow(l)}>Bắt đầu ngay</button>
          <button disabled=${busy || draft !== null} onClick=${() => setDraft(fromLot(l))}>Sửa</button>
          <button disabled=${busy} onClick=${() => { void post(l.id, "unschedule"); }}>Về nháp</button>
          <button class="danger" disabled=${busy} onClick=${() => cancel(l)}>Hủy</button>
          <button class="danger" disabled=${busy} onClick=${() => remove(l)}>Xóa</button>
        </td></tr>`)}
    </tbody></table>`}

    <h3>Nháp</h3>
    ${!drafts.length ? html`<p class="muted">Không có món nháp.</p>` : html`<table class="stack"><tbody>
      ${drafts.map((l, i) => html`<tr key=${l.id}>
        <td class="pic">${thumb(l)}</td>
        <td><b>${l.title}</b><br />${owner(l)}${prices(l)}</td>
        <td class="act">
          <button disabled=${busy || i === 0} aria-label="Lên" onClick=${() => reorder(drafts, i, -1)}>↑</button>
          <button disabled=${busy || i === drafts.length - 1} aria-label="Xuống" onClick=${() => reorder(drafts, i, 1)}>↓</button>
          <button disabled=${busy} onClick=${() => startNow(l)}>Bắt đầu ngay</button>
          <button disabled=${busy || draft !== null} onClick=${() => setDraft(fromLot(l))}>Sửa / Lên lịch</button>
          <button class="danger" disabled=${busy} onClick=${() => remove(l)}>Xóa</button>
        </td></tr>`)}
    </tbody></table>`}

    <div class="bar" style=${{ marginTop: "16px" }}>
      <h3 style=${{ margin: 0 }}>Kết quả & thanh toán</h3>
      <span class="grow"></span>
      <label class="check"><input type="checkbox" checked=${unpaidOnly} onChange=${(e: Event) => setUnpaidOnly((e.currentTarget as HTMLInputElement).checked)} /> Chưa thanh toán</label>
      <button type="button" disabled=${!sold.length} onClick=${() => downloadResults(sold)}>Xuất CSV</button>
    </div>
    ${!shownDone.length ? html`<p class="muted">Chưa có kết quả.</p>` : html`<table class="stack"><tbody>
      ${shownDone.map((l) => html`<tr key=${l.id} class=${l.payStatus === "claimed" ? "claimed" : ""}>
        <td class="pic">${thumb(l)}</td>
        <td><b>${l.title}</b><br />${owner(l)}<small class="muted">${l.endedAt ? formatVnTime(l.endedAt) : ""}
          ${l.status === "cancelled" ? ` · Đã hủy${l.cancelReason ? ": " + l.cancelReason : ""}` : l.result ? ` · ${LOT_RESULT_LABEL[l.result]}` : ""}
          ${l.result === "void" && l.voidReason ? `: ${l.voidReason}` : ""}
          ${l.result === "sold" && l.voidCount > 0 ? ` · người giá cao kế tiếp (đã hủy ${l.voidCount} người thắng trước)` : ""}</small>
          ${open === l.id && html`<${Bids} lotId=${l.id} />`}</td>
        <td>${l.winner ? html`<b>${formatVnd(l.finalPrice!)}</b> · ${l.payCode}<br />${l.winner.name}<br /><small class="muted">${l.winnerEmail}</small>${ownerPay(l)}` : html`<span class="muted">—</span>`}</td>
        <td class="act">
          ${l.winner && html`<select aria-label="Thanh toán" value=${l.payStatus} disabled=${busy}
            onChange=${(e: Event) => { void setPay(l, val(e) as PayStatus); }}>
            ${PAY_STATUSES.map((s) => html`<option value=${s}>${PAY_STATUS_LABEL[s]}</option>`)}
          </select>`}
          ${l.winner && (l.payStatus === "unpaid" || l.payStatus === "claimed") && html`<button class="danger" disabled=${busy}
            title="Người thắng không thanh toán" onClick=${() => voidResult(l)}>Hủy kết quả</button>`}
          ${l.result === "void" && l.bidCount > 0 && html`<button disabled=${busy} onClick=${() => offer(l)}>Mời người giá cao thứ hai</button>`}
          ${bidsToggle(l)}
          ${!l.winner && html`<button disabled=${busy} onClick=${() => { void post(l.id, "relist"); }}>Đấu lại</button>`}
          <button class="danger" disabled=${busy} onClick=${() => remove(l)}>Xóa</button>
        </td></tr>`)}
    </tbody></table>`}
    <div class="bar" style=${{ marginTop: "16px" }}>
      <h3 style=${{ margin: 0 }}>Món bị từ chối (${rejected.length})</h3>
      <span class="grow"></span>
      <label class="check"><input type="checkbox" checked=${showRejected} onChange=${(e: Event) => setShowRejected((e.currentTarget as HTMLInputElement).checked)} /> Hiện món bị từ chối</label>
    </div>
    ${showRejected && (!rejected.length ? html`<p class="muted">Không có món bị từ chối.</p>` : html`<table class="stack"><tbody>
      ${rejected.map((l) => html`<tr key=${l.id}>
        <td class="pic">${thumb(l)}</td>
        <td><b>${l.title}</b><br />${owner(l)}<small class="muted">Lý do: ${l.rejectReason ?? "—"}</small></td>
        <td class="act"><button class="danger" disabled=${busy} onClick=${() => remove(l)}>Xóa</button></td></tr>`)}
    </tbody></table>`)}
    <p class="muted"><small>${LOT_STATUS_LABEL.scheduled}: tự mở đúng giờ, mỗi lúc một món; món chốt xong thì màn hình sân khấu hiện người thắng
      và món tiếp theo trong vài giây trước khi món kế tiếp mở. Dòng tô vàng: người thắng báo đã chuyển khoản, chờ admin kiểm tra.
      Người thắng không thanh toán: "Hủy kết quả" (ghi lý do) rồi "Đấu lại" hoặc "Mời người giá cao thứ hai".
      Tài khoản nhận tiền và nối tiếp tự động: tab Cài đặt.</small></p>`;
}
