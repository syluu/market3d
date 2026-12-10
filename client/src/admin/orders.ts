import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { downloadOrdersCsv, staffApi, type OrderQuery } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { AdminStall } from "../../../shared/admin.ts";
import type { OrderView, StatusFilter } from "../../../shared/orders.ts";

/** Server trả tối đa bấy nhiêu đơn mỗi lần (server/orders/reports.ts ORDER_LIST_LIMIT). */
export const ORDER_LIST_LIMIT = 200;

export const ORDER_FILTERS: [StatusFilter, string][] = [
  ["open", "Đang mở"], ["paid", "Đã thanh toán"], ["completed", "Đã giao"], ["closed", "Đã hủy / hết hạn"], ["all", "Tất cả"],
];

/**
 * Thanh lọc đơn dùng chung cho admin và người bán: trạng thái, (admin) sạp, ngày đặt, từ khóa, tải lại, xuất CSV.
 * stalls = undefined → không có ô chọn sạp (trang người bán).
 */
export function OrderFilterBar(p: {
  q: OrderQuery; onChange: (q: OrderQuery) => void; onReload: () => void; onCsv: () => void;
  stalls?: AdminStall[]; placeholder?: string;
}) {
  const [text, setText] = useState(p.q.q ?? "");
  const set = (patch: Partial<OrderQuery>) => p.onChange({ ...p.q, ...patch });
  return html`
    <form class="bar wrap" onSubmit=${(e: Event) => { e.preventDefault(); set({ q: text.trim() || undefined }); }}>
      <select aria-label="Trạng thái" value=${p.q.status} onChange=${(e: Event) => set({ status: val(e) as StatusFilter })}>
        ${ORDER_FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      ${p.stalls && html`<select aria-label="Sạp" value=${p.q.stallId ?? ""} onChange=${(e: Event) => set({ stallId: val(e) ? Number(val(e)) : undefined })}>
        <option value="">Mọi sạp</option>
        ${p.stalls.map((s) => html`<option value=${s.id}>${s.code} · ${s.name}</option>`)}
      </select>`}
      <input type="date" aria-label="Đặt từ ngày" value=${p.q.from ?? ""} onChange=${(e: Event) => set({ from: val(e) || undefined })} />
      <input type="date" aria-label="Đặt đến ngày" value=${p.q.to ?? ""} onChange=${(e: Event) => set({ to: val(e) || undefined })} />
      <input placeholder=${p.placeholder ?? "Mã đơn, email, tên"} value=${text} onInput=${(e: Event) => setText(val(e))} />
      <button>Tìm</button>
      <button type="button" onClick=${p.onReload}>Tải lại</button>
      <button type="button" onClick=${p.onCsv}>Xuất CSV</button>
    </form>`;
}

/** Chạm mức tối đa → báo còn đơn không hiện. */
export const truncatedNote = (n: number | undefined) => n !== undefined && n >= ORDER_LIST_LIMIT
  && html`<p class="muted"><small>Chỉ hiện ${ORDER_LIST_LIMIT} đơn gần nhất — lọc hẹp hơn (ngày, từ khóa) hoặc xuất CSV để xem hết.</small></p>`;

export function OrdersTab(p: { canDelete: boolean }) {
  const staff = useMemo(() => staffApi("/api/admin"), []);
  const [q, setQ] = useState<OrderQuery>({ status: "open" });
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

  return html`
    <${OrderFilterBar} q=${q} onChange=${setQ} stalls=${stalls} onReload=${() => { void load(); }}
      onCsv=${() => { downloadOrdersCsv(q).catch((e) => setErr(errMsg(e))); }} />
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${true} canDelete=${p.canDelete} onChanged=${() => { void load(); }} />`}
    ${truncatedNote(orders?.length)}
    <p class="muted"><small>Đơn "Chờ người bán xác nhận" quá 24 giờ được tô đỏ.</small></p>`;
}
