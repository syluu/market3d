import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { ORDER_FILTERS } from "../admin/orders.ts";
import { staffApi } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { OrderView, StatusFilter } from "../../../shared/orders.ts";
import { ORDERS_REFRESH } from "../../../shared/notify.ts";

const POLL_MS = 15_000;

/** Đơn của sạp mình. Hỏi lại mỗi 15 giây khi tab trình duyệt đang hiện; tiêu đề trang có số đơn đang mở. */
export function SellerOrdersTab(p: { baseTitle: string }) {
  const staff = useMemo(() => staffApi("/api/seller"), []);
  const [status, setStatus] = useState<StatusFilter>("open");
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [err, setErr] = useState("");
  const seq = useRef(0); // bỏ kết quả về muộn (bộ lọc cũ hoặc lượt hỏi cũ)
  const shown = useRef<StatusFilter>(status); // bộ lọc của danh sách đang hiện

  const load = async () => {
    const n = ++seq.current;
    try {
      const r = await staff.orders({ status });
      if (n !== seq.current) return;
      shown.current = status;
      setOrders(r);
      setErr("");
    } catch (e) {
      if (n === seq.current) setErr(navigator.onLine ? errMsg(e) : "Mất kết nối, đang thử lại…");
    }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    // Trong chợ: có đơn mới / người mua báo đã chuyển khoản (tin "order" của room) → tải lại ngay, không chờ 15 giây.
    const now = () => { void load(); };
    addEventListener(ORDERS_REFRESH, now);
    return () => { clearInterval(t); removeEventListener(ORDERS_REFRESH, now); seq.current++; };
  }, [status]);
  useEffect(() => {
    const n = status === "open" && shown.current === "open" && orders ? orders.length : 0;
    document.title = n ? `(${n}) ${p.baseTitle}` : p.baseTitle;
    return () => { document.title = p.baseTitle; };
  }, [orders, status]);

  return html`
    <div class="bar">
      <select aria-label="Trạng thái" value=${status} onChange=${(e: Event) => setStatus(val(e) as StatusFilter)}>
        ${ORDER_FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${false} onChanged=${() => { void load(); }} />`}
    <p class="muted"><small>
      Mở app ngân hàng, tìm giao dịch có nội dung là <b>mã đơn</b> và đúng số tiền, rồi bấm "Đã nhận tiền".
      Đơn có nền vàng là người mua đã báo chuyển khoản.
    </small></p>`;
}
