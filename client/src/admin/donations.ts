import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { formatVnd } from "../../../shared/notify.ts";
import {
  DONATION_STATUS_LABEL, type AdminDonation, type DonationBoard, type DonationFilter,
} from "../../../shared/donations.ts";

const FILTERS: [DonationFilter, string][] = [["open", "Chờ xác nhận"], ["confirmed", "Đã xác nhận"], ["rejected", "Không xác nhận"], ["all", "Tất cả"]];
const POLL_MS = 15_000;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "");

/**
 * Tab "Ủng hộ" (admin + cộng tác viên): lượt người ủng hộ báo đã chuyển khoản → mở app ngân hàng tìm nội dung UH… đúng số
 * tiền → Xác nhận (tên lên bảng vinh danh, cả chợ thấy lời cảm ơn) hoặc Từ chối. Tự tải lại mỗi 15 giây.
 */
export function DonationsTab() {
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
    </div>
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
          </td>
        </tr>`)}</tbody>
      </table></div>`}
    <p class="muted"><small>Mở app ngân hàng của quỹ, tìm giao dịch có nội dung là <b>mã UH…</b> và đúng số tiền rồi bấm "Xác nhận":
      tên người ủng hộ (hoặc "Người ẩn danh") lên bảng vinh danh và cả chợ thấy lời cảm ơn. Dòng nền vàng là người đã báo chuyển khoản.
      Người quên bấm "Tôi đã chuyển khoản" vẫn xác nhận được.</small></p>`;
}
