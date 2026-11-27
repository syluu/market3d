import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AdminBanner } from "../../../shared/admin.ts";
import { BANNER_REASON_MAX } from "../../../shared/seller.ts";

/** Banner chờ duyệt: xem bản lớn, bản nhỏ (đúng ảnh trong chợ), banner đang hiện; duyệt hoặc từ chối kèm lý do. */
export function BannersTab() {
  const [list, setList] = useState<AdminBanner[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [reject, setReject] = useState<{ stallId: number; reason: string } | null>(null);

  const load = async () => {
    try {
      setList((await api<{ banners: AdminBanner[] }>("/api/admin/banners")).banners);
      setErr("");
    } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, []);

  const decide = async (b: AdminBanner, op: "approve" | "reject", reason?: string) => {
    setBusy(b.stallId);
    setErr("");
    setMsg("");
    try {
      await api(`/api/admin/banners/${b.stallId}/${op}`, {
        // submittedAt: đúng lần gửi đang xem; người bán gửi lại (kể cả cùng path) → 409.
        method: "POST", body: JSON.stringify({ path: b.path, submittedAt: b.submittedAt, ...(reason === undefined ? {} : { reason }) }),
      });
      setMsg(`${op === "approve" ? "Đã duyệt" : "Đã từ chối"} banner của sạp ${b.code}.`);
      setReject(null);
    } catch (e) {
      setErr(`${b.code}: ${errMsg(e)}`); // 409: người bán vừa đổi banner → danh sách tải lại ngay dưới đây
    } finally {
      setBusy(null);
      await load();
    }
  };

  if (!list) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;
  return html`
    <div class="bar">
      <b>${list.length} banner chờ duyệt</b>
      <span class="grow"></span>
      <button onClick=${() => { setMsg(""); void load(); }}>Tải lại</button>
    </div>
    <p class="muted"><small>Link xem trước hết hạn sau 10 phút; ảnh không hiện thì bấm Tải lại.</small></p>
    ${msg && html`<p class="ok">${msg}</p>`}
    ${err && html`<p class="err">${err}</p>`}
    ${list.length === 0 && html`<div class="card"><p class="muted">Không có banner nào chờ duyệt.</p></div>`}
    ${list.map((b) => html`<div class="card banner-card" key=${b.stallId}>
      <h3>${b.code} · ${b.stallName}</h3>
      <p class="muted">${b.sellerName ?? "Người bán chưa đăng nhập"}${b.sellerEmail ? " · " + b.sellerEmail : ""}</p>
      <div class="banner-figs">
        <figure class="banner-fig big">
          ${b.url
            ? html`<a href=${b.url} target="_blank" rel="noopener noreferrer"><img src=${b.url} alt="Banner chờ duyệt, bản lớn" /></a>`
            : html`<div class="banner-empty">Không có file</div>`}
          <figcaption>Bản lớn (bấm để mở)</figcaption>
        </figure>
        <figure class="banner-fig small">
          ${b.thumbUrl ? html`<img src=${b.thumbUrl} alt="Banner chờ duyệt, bản nhỏ" />` : html`<div class="banner-empty">Không có file</div>`}
          <figcaption>Bản 400 px (hiện trong chợ)</figcaption>
        </figure>
        ${b.currentUrl && html`<figure class="banner-fig small">
          <img src=${b.currentUrl} alt="Banner đang hiện" />
          <figcaption>Đang hiện (sẽ bị thay)</figcaption>
        </figure>`}
      </div>
      ${reject?.stallId === b.stallId
        ? html`<form class="row" onSubmit=${(e: Event) => { e.preventDefault(); void decide(b, "reject", reject.reason); }}>
            <input required maxLength=${BANNER_REASON_MAX} placeholder="Lý do từ chối (người bán sẽ thấy)"
              value=${reject.reason} onInput=${(e: Event) => setReject({ stallId: b.stallId, reason: val(e) })} />
            <button class="danger" disabled=${busy !== null || !reject.reason.trim()}>Từ chối</button>
            <button type="button" onClick=${() => setReject(null)}>Hủy</button>
          </form>`
        : html`<div class="row">
            <button class="primary" disabled=${busy !== null} onClick=${() => { void decide(b, "approve"); }}>
              ${busy === b.stallId ? "Đang xử lý…" : "Duyệt"}</button>
            <button class="danger" disabled=${busy !== null} onClick=${() => setReject({ stallId: b.stallId, reason: "" })}>Từ chối…</button>
          </div>`}
    </div>`)}`;
}
