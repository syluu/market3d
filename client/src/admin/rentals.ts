import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "./html.ts";
import { api } from "../api.ts";
import type { AdminRentRequest, RentStatus } from "../../../shared/rent.ts";

const STATUS: Record<RentStatus, string> = { pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối", cancelled: "Người dùng hủy" };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "");

/**
 * Tab "Thuê sạp": đăng ký thuê ô trống đang chờ duyệt (cũ trước) và 50 đăng ký đã xử lý gần nhất.
 * Duyệt = tạo sạp ở ô đó cho email người đăng ký (người đó thành người bán); các đăng ký khác cùng ô tự bị từ chối.
 * Admin và cộng tác viên đều dùng được.
 */
export function RentalsTab() {
  const [list, setList] = useState<AdminRentRequest[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const load = async () => {
    try { setList((await api<{ requests: AdminRentRequest[] }>("/api/admin/rent-requests")).requests); }
    catch (e) { setMsg({ text: errMsg(e), ok: false }); }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, 15_000);
    return () => clearInterval(t);
  }, []);
  if (!list) return html`<p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p>`;

  const act = async (r: AdminRentRequest, kind: "approve" | "reject") => {
    let body: string | undefined;
    if (kind === "approve") {
      const others = r.pendingForSlot - 1;
      if (!confirm(`Duyệt cho ${r.email} thuê ô ${r.code} với tên "${r.stallName}"?${others > 0 ? `\n${others} đăng ký khác của ô này sẽ tự bị từ chối.` : ""}`)) return;
    } else {
      const reason = prompt(`Từ chối đăng ký ô ${r.code} của ${r.email}. Lý do (không bắt buộc, người đăng ký sẽ thấy):`, "");
      if (reason === null) return;
      body = JSON.stringify({ reason });
    }
    setBusy(r.id); setMsg(null);
    try {
      await api(`/api/admin/rent-requests/${r.id}/${kind}`, { method: "POST", body: body ?? "{}" });
      setMsg({ text: kind === "approve" ? `Đã duyệt: ô ${r.code} giờ là sạp "${r.stallName}" của ${r.email}` : `Đã từ chối đăng ký ô ${r.code} của ${r.email}`, ok: true });
      await load();
    } catch (e) { setMsg({ text: errMsg(e), ok: false }); }
    setBusy(null);
  };

  const pending = list.filter((r) => r.status === "pending");
  const done = list.filter((r) => r.status !== "pending");
  const row = (r: AdminRentRequest) => html`<tr key=${r.id}>
    <td><b>${r.code}</b>${r.status === "pending" && r.pendingForSlot > 1 && html`<br /><small class="err">${r.pendingForSlot} người đăng ký</small>`}</td>
    <td>${r.stallName}</td>
    <td>${r.displayName}<br /><small class="muted">${r.email}</small></td>
    <td style="white-space:pre-line;max-width:260px">${r.note || html`<span class="muted">—</span>`}</td>
    <td class="hide-sm"><small>${when(r.createdAt)}</small></td>
    <td>${r.status === "pending" ? html`
        ${!r.vacant && html`<small class="err">Ô đã có sạp</small><br />`}
        ${r.hasStall && html`<small class="err">Người này đã có sạp</small><br />`}
        <span class="act">
          <button class="primary" disabled=${busy !== null || !r.vacant || r.hasStall} onClick=${() => act(r, "approve")}>Duyệt</button>
          <button class="danger" disabled=${busy !== null} onClick=${() => act(r, "reject")}>Từ chối</button>
        </span>`
      : html`${STATUS[r.status]}${r.rejectReason && html`<br /><small class="muted">${r.rejectReason}</small>`}<br /><small class="muted">${when(r.decidedAt)}</small>`}
    </td>
  </tr>`;
  const head = html`<thead><tr><th>Ô</th><th>Tên sạp</th><th>Người đăng ký</th><th>Loại hàng</th><th class="hide-sm">Lúc gửi</th><th></th></tr></thead>`;

  return html`
    <h3>Đăng ký thuê sạp đang chờ duyệt (${pending.length})</h3>
    <p class="muted"><small>Người dùng đứng trước ô trống trong chợ bấm "Thuê sạp" để đăng ký. Một ô có thể có nhiều người đăng ký;
      duyệt một người thì sạp được tạo ngay cho email đó, các đăng ký khác của ô tự bị từ chối. Sửa tên / màu mái sau ở tab Sạp.</small></p>
    ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    ${pending.length === 0 ? html`<p class="muted">Không có đăng ký nào đang chờ.</p>` : html`<div class="table-wrap"><table>${head}<tbody>${pending.map(row)}</tbody></table></div>`}
    ${done.length > 0 && html`<h3>Đã xử lý gần đây</h3><div class="table-wrap"><table>${head}<tbody>${done.map(row)}</tbody></table></div>`}`;
}
