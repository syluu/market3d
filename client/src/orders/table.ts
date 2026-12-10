import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ORDER_STATUS_LABEL, formatVnd, formatVnTime, type OrderView } from "../../../shared/orders.ts";
import type { StaffApi } from "./api.ts";
import { serverNow } from "../api.ts";

const STALE_CLAIM_MS = 24 * 3600_000;
const isOpen = (o: OrderView) => o.status === "pending" || o.status === "claimed";

/** Bảng đơn cho người bán và admin, có nút Đã nhận tiền / Đã giao / Hủy. */
export function OrderTable(p: { orders: OrderView[]; staff: StaffApi; showStall: boolean; onChanged: () => void; canDelete?: boolean }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const run = async (o: OrderView, fn: () => Promise<unknown>) => {
    setBusy(o.id);
    setErr("");
    try { await fn(); p.onChanged(); } catch (e) { setErr(`${o.code}: ${errMsg(e)}`); } finally { setBusy(null); }
  };
  const confirmPaid = (o: OrderView) => {
    if (confirm(`Bạn đã thấy ${formatVnd(o.total)} với nội dung ${o.code} trong app ngân hàng?`)) void run(o, () => p.staff.confirm(o.id));
  };
  const reject = (o: OrderView) => {
    const ask = o.status === "paid"
      ? `Đơn ${o.code} ĐÃ THANH TOÁN. Chỉ hủy khi bạn đã hoàn ${formatVnd(o.total)} cho người mua. Lý do:`
      : `Lý do hủy đơn ${o.code}:`;
    const reason = prompt(ask)?.trim();
    if (reason) void run(o, () => p.staff.reject(o.id, reason));
  };

  /** Admin: xóa hẳn đơn (dọn đơn thử). Đơn còn giữ hàng thì kho được cộng lại. */
  const remove = (o: OrderView) => {
    const holds = isOpen(o) || o.status === "paid";
    if (confirm(`Xóa hẳn đơn ${o.code} (${formatVnd(o.total)}, ${o.buyer.name})? Không khôi phục được.\n`
      + `Đơn biến mất khỏi lịch sử của người mua, doanh thu và CSV.${holds ? " Số hàng trong đơn được cộng lại vào kho." : ""}\n`
      + "Chỉ nên dùng để dọn đơn thử.")) void run(o, () => p.staff.remove(o.id));
  };

  if (!p.orders.length) return html`<p class="muted">Không có đơn nào.</p>`;
  return html`
    ${err && html`<p class="err">${err}</p>`}
    <div class="table-wrap"><table class="orders">
      <thead><tr>
        <th>Đơn</th>${p.showStall && html`<th>Sạp</th>`}<th>Người mua</th><th>Món</th><th>Tổng</th><th>Trạng thái</th><th></th>
      </tr></thead>
      <tbody>${p.orders.map((o) => {
        const stale = o.status === "claimed" && !!o.claimedAt && serverNow() - Date.parse(o.claimedAt) > STALE_CLAIM_MS;
        return html`<tr key=${o.id} class=${o.status === "claimed" ? (stale ? "claimed stale" : "claimed") : ""}>
          <td><b>${o.code}</b><br /><small class="muted">${formatVnTime(o.createdAt)}</small></td>
          ${p.showStall && html`<td>${o.stall.code}<br /><small class="muted">${o.stall.name}</small></td>`}
          <td>${o.buyer.name}<br /><small class="muted">${o.buyer.email}</small></td>
          <td>${o.items.map((i) => html`<div>${i.name} × ${i.qty}</div>`)}${o.note && html`<small class="muted">“${o.note}”</small>`}</td>
          <td class="money">${formatVnd(o.total)}</td>
          <td>${ORDER_STATUS_LABEL[o.status]}${o.cancelReason && html`<br /><small class="muted">${o.cancelReason}</small>`}</td>
          <td class="act">
            ${isOpen(o) && html`<button class="primary" disabled=${busy === o.id} onClick=${() => confirmPaid(o)}>Đã nhận tiền</button>`}
            ${o.status === "paid" && html`<button class="primary" disabled=${busy === o.id} onClick=${() => { void run(o, () => p.staff.complete(o.id)); }}>Đã giao</button>`}
            ${(isOpen(o) || o.status === "paid") && html`<button class="danger" disabled=${busy === o.id} onClick=${() => reject(o)}>Hủy</button>`}
            ${p.canDelete && html`<button class="danger" disabled=${busy === o.id} title="Xóa hẳn (dọn đơn thử)" onClick=${() => remove(o)}>Xóa</button>`}
          </td>
        </tr>`;
      })}</tbody>
    </table></div>`;
}
