import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { formatVnd } from "../../../shared/notify.ts";
import {
  DONATION_MAX, DONATION_MIN, DONATION_STATUS_LABEL, DONOR_NAME_MAX, type AdminDonation, type DonationBoard, type DonationFilter,
} from "../../../shared/donations.ts";

const FILTERS: [DonationFilter, string][] = [["open", "Chờ xác nhận"], ["confirmed", "Đã xác nhận"], ["rejected", "Không xác nhận"], ["all", "Tất cả"]];
const POLL_MS = 15_000;
const EMPTY_FORM = { name: "", email: "", amount: "", anonymous: false };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "");

/**
 * Tab "Ủng hộ" (admin + cộng tác viên): lượt người ủng hộ báo đã chuyển khoản → mở app ngân hàng tìm nội dung UH… đúng số
 * tiền → Xác nhận (tên lên bảng vinh danh, cả chợ thấy lời cảm ơn) hoặc Từ chối. Tự tải lại mỗi 15 giây.
 */
export function DonationsTab(p: { canDelete: boolean }) {
  const [status, setStatus] = useState<DonationFilter>("open");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminDonation[] | null>(null);
  const [board, setBoard] = useState<DonationBoard | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const seq = useRef(0);
  const load = async () => {
    const n = ++seq.current;
    try {
      const r = await api<{ donations: AdminDonation[]; board: DonationBoard }>(`/api/admin/donations?status=${status}&q=${encodeURIComponent(q)}`);
      if (n !== seq.current) return;
      setRows(r.donations); setBoard(r.board); setErr("");
    } catch (e) { if (n === seq.current) setErr(errMsg(e)); }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => { clearInterval(t); seq.current++; };
  }, [status, q]);

  const act = async (d: AdminDonation, action: "confirm" | "reject") => {
    let reason = "";
    // Xác nhận là lên bảng vinh danh và cả chợ thấy lời cảm ơn → hỏi lại như "Đã nhận tiền" của đơn hàng.
    if (action === "confirm" && !confirm(`Bạn đã thấy ${formatVnd(d.amount)} với nội dung ${d.code} trong app ngân hàng?`)) return;
    if (action === "reject") {
      const r = prompt(`Từ chối lượt ${d.code} (${formatVnd(d.amount)})? Lý do (người ủng hộ sẽ thấy):`, d.status === "confirmed" ? "Xác nhận nhầm" : "Không thấy tiền về");
      if (r === null) return;
      reason = r;
    }
    setBusy(d.id);
    try {
      await api(`/api/admin/donations/${d.id}/${action}`, { method: "POST", body: JSON.stringify(action === "reject" ? { reason } : {}) });
      await load();
    } catch (e) { setErr(errMsg(e)); }
    setBusy(null);
  };

  /** Admin: xóa hẳn (dọn dữ liệu thử). */
  const remove = async (d: AdminDonation) => {
    if (!confirm(`Xóa hẳn lượt ${d.code} (${formatVnd(d.amount)}, ${d.name})? Không khôi phục được.`
      + (d.status === "confirmed" ? "\nTên rời bảng vinh danh, tổng quỹ giảm." : "") + "\nChỉ nên dùng để dọn dữ liệu thử.")) return;
    setBusy(d.id);
    try { await api(`/api/admin/donations/${d.id}`, { method: "DELETE" }); await load(); } catch (e) { setErr(errMsg(e)); }
    setBusy(null);
  };

  // Thêm tay: người chuyển qua QR mà không tạo mã / không bấm "đã chuyển" → vào thẳng "Đã xác nhận".
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [formErr, setFormErr] = useState("");
  const [saving, setSaving] = useState(false);
  const addManual = async (e: Event) => {
    e.preventDefault();
    if (!form) return;
    const amount = Number(form.amount.replace(/[.,\s]/g, ""));
    if (!form.name.trim()) { setFormErr("Nhập tên người ủng hộ"); return; }
    if (!Number.isInteger(amount) || amount < DONATION_MIN || amount > DONATION_MAX) {
      setFormErr(`Số tiền từ ${formatVnd(DONATION_MIN)} đến ${formatVnd(DONATION_MAX)}`); return;
    }
    if (!confirm(`Thêm ${formatVnd(amount)} của ${form.name.trim()} (đã chuyển khoản)? Tên lên bảng vinh danh và cả chợ thấy lời cảm ơn.`)) return;
    setSaving(true); setFormErr("");
    try {
      await api("/api/admin/donations", { method: "POST",
        body: JSON.stringify({ name: form.name.trim(), email: form.email.trim(), amount, anonymous: form.anonymous }) });
      setForm(null);
      await load();
    } catch (e) { setFormErr(errMsg(e)); }
    setSaving(false);
  };
  const patch = (p: Partial<typeof EMPTY_FORM>) => setForm((f) => (f ? { ...f, ...p } : f));

  return html`
    ${board && html`<div class="cards">
      <div><small class="muted">Đã quyên góp</small><b>${formatVnd(board.total ?? 0)}</b>${board.goal > 0 && html`<small class="muted">/ ${formatVnd(board.goal)}</small>`}</div>
      <div><small class="muted">Lượt đã xác nhận</small><b>${board.count}</b></div>
    </div>`}
    <div class="bar wrap">
      <select aria-label="Trạng thái" value=${status} onChange=${(e: Event) => setStatus(val(e) as DonationFilter)}>
        ${FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      <input placeholder="Mã UH…, tên, email" value=${text} onInput=${(e: Event) => setText(val(e))}
        onKeyDown=${(e: KeyboardEvent) => { if (e.key === "Enter") setQ(text.trim()); }} />
      <button type="button" onClick=${() => setQ(text.trim())}>Tìm</button>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
      <button type="button" class="primary" onClick=${() => { setForm(form ? null : { ...EMPTY_FORM }); setFormErr(""); }}>
        ${form ? "Đóng" : "+ Thêm ủng hộ"}</button>
    </div>
    ${form && html`<form class="card" onSubmit=${addManual}>
      <h3>Thêm ủng hộ thủ công</h3>
      <p class="muted"><small>Cho người đã chuyển khoản qua QR mà không tạo mã / không bấm "Tôi đã chuyển khoản". Lượt thêm ở đây
        có trạng thái <b>Đã xác nhận</b> ngay. Email trùng tài khoản trong chợ thì người đó thấy lượt này trong mục ủng hộ của mình.</small></p>
      <div class="row wrap">
        <input placeholder="Tên người ủng hộ" maxLength=${DONOR_NAME_MAX} value=${form.name} required
          onInput=${(e: Event) => patch({ name: val(e) })} style="flex:1;min-width:180px" />
        <input type="email" placeholder="Email (không bắt buộc)" value=${form.email}
          onInput=${(e: Event) => patch({ email: val(e) })} style="flex:1;min-width:200px" />
        <input inputmode="numeric" placeholder="Số tiền (đ)" value=${form.amount} required
          onInput=${(e: Event) => patch({ amount: val(e) })} style="width:140px" />
      </div>
      <div class="row wrap">
        <label><input type="checkbox" checked=${form.anonymous}
          onChange=${(e: Event) => patch({ anonymous: (e.target as HTMLInputElement).checked })} /> Ẩn danh trên bảng vinh danh</label>
        <span class="muted"><small>Trạng thái: <b>Đã chuyển khoản (đã xác nhận)</b></small></span>
        <button class="primary" disabled=${saving}>${saving ? "Đang lưu…" : "Thêm"}</button>
      </div>
      ${formErr && html`<p class="err">${formErr}</p>`}
    </form>`}
    ${err && html`<p class="err">${err}</p>`}
    ${!rows ? html`<p class="muted">Đang tải…</p>` : !rows.length ? html`<p class="muted">Không có lượt ủng hộ nào.</p>` : html`
      <div class="table-wrap"><table>
        <thead><tr><th>Mã</th><th>Người ủng hộ</th><th>Số tiền</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${rows.map((d) => html`<tr key=${d.id} class=${d.status === "claimed" ? "claimed" : ""}>
          <td><b>${d.code}</b><br /><small class="muted">${when(d.claimedAt ?? d.createdAt)}</small></td>
          <td>${d.name}${d.anonymous && html` <small class="muted">(ẩn danh)</small>`}<br /><small class="muted">${d.email ?? ""}</small></td>
          <td class="money">${formatVnd(d.amount)}</td>
          <td>${DONATION_STATUS_LABEL[d.status]}${d.rejectReason && html`<br /><small class="muted">${d.rejectReason}</small>`}</td>
          <td class="act">
            ${(d.status === "pending" || d.status === "claimed") && html`<button class="primary" disabled=${busy === d.id} onClick=${() => { void act(d, "confirm"); }}>Xác nhận</button>`}
            ${d.status !== "rejected" && html`<button class="danger" disabled=${busy === d.id} onClick=${() => { void act(d, "reject"); }}>Từ chối</button>`}
            ${p.canDelete && html`<button class="danger" disabled=${busy === d.id} title="Xóa hẳn (dọn dữ liệu thử)" onClick=${() => { void remove(d); }}>Xóa</button>`}
          </td>
        </tr>`)}</tbody>
      </table></div>`}
    <p class="muted"><small>Mở app ngân hàng của quỹ, tìm giao dịch có nội dung là <b>mã UH…</b> và đúng số tiền rồi bấm "Xác nhận":
      tên người ủng hộ (hoặc "Người ẩn danh") lên bảng vinh danh và cả chợ thấy lời cảm ơn. Dòng nền vàng là người đã báo chuyển khoản.
      Người quên bấm "Tôi đã chuyển khoản" vẫn xác nhận được.</small></p>`;
}
