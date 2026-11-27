import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { downloadOrdersCsv, staffApi, type OrderQuery } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { AdminStall } from "../../../shared/admin.ts";
import type { OrderView, StatusFilter } from "../../../shared/orders.ts";

export const ORDER_FILTERS: [StatusFilter, string][] = [
  ["open", "Đang mở"], ["paid", "Đã thanh toán"], ["completed", "Đã giao"], ["closed", "Đã huỷ / hết hạn"], ["all", "Tất cả"],
];

export function OrdersTab() {
  const staff = useMemo(() => staffApi("/api/admin"), []);
  const [q, setQ] = useState<OrderQuery>({ status: "open" });
  const [text, setText] = useState("");
  const [stalls, setStalls] = useState<AdminStall[]>([]);
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [err, setErr] = useState("");

  const seq = useRef(0); // bỏ kết quả về muộn của bộ lọc cũ
  const load = async () => {
    const n = ++seq.current;
    try {
      const r = await staff.orders(q);
      if (n === seq.current) { setOrders(r); setErr(""); }
    } catch (e) { if (n === seq.current) setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, [q]);
  useEffect(() => {
    api<{ stalls: AdminStall[] }>("/api/admin/stalls").then((r) => setStalls(r.stalls), () => {});
  }, []);
  const set = (patch: Partial<OrderQuery>) => setQ({ ...q, ...patch });

  return html`
    <form class="bar wrap" onSubmit=${(e: Event) => { e.preventDefault(); set({ q: text.trim() || undefined }); }}>
      <select aria-label="Trạng thái" value=${q.status} onChange=${(e: Event) => set({ status: val(e) as StatusFilter })}>
        ${ORDER_FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      <select aria-label="Sạp" value=${q.stallId ?? ""} onChange=${(e: Event) => set({ stallId: val(e) ? Number(val(e)) : undefined })}>
        <option value="">Mọi sạp</option>
        ${stalls.map((s) => html`<option value=${s.id}>${s.code} · ${s.name}</option>`)}
      </select>
      <input type="date" aria-label="Đặt từ ngày" value=${q.from ?? ""} onChange=${(e: Event) => set({ from: val(e) || undefined })} />
      <input type="date" aria-label="Đặt đến ngày" value=${q.to ?? ""} onChange=${(e: Event) => set({ to: val(e) || undefined })} />
      <input placeholder="Mã đơn, email, tên" value=${text} onInput=${(e: Event) => setText(val(e))} />
      <button>Tìm</button>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
      <button type="button" onClick=${() => { downloadOrdersCsv(q).catch((e) => setErr(errMsg(e))); }}>Xuất CSV</button>
    </form>
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${true} onChanged=${() => { void load(); }} />`}
    ${orders?.length === 200 && html`<p class="muted"><small>Hiện 200 đơn — lọc hẹp hơn hoặc xuất CSV để xem hết.</small></p>`}
    <p class="muted"><small>Đơn "Chờ người bán xác nhận" quá 24 giờ được tô đỏ.</small></p>`;
}
