import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { OrderFilterBar, truncatedNote } from "../admin/orders.ts";
import { downloadOrdersCsv, staffApi, type OrderQuery } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { OrderView } from "../../../shared/orders.ts";
import { ORDERS_REFRESH } from "../../../shared/notify.ts";

const POLL_MS = 15_000;

/**
 * Đơn của sạp mình (từ lúc nhận sạp): lọc trạng thái, ngày đặt, từ khóa; xuất CSV. Hỏi lại mỗi 15 giây khi tab trình duyệt
 * đang hiện; tiêu đề trang có số đơn đang mở.
 */
export function SellerOrdersTab(p: { baseTitle: string }) {
  const staff = useMemo(() => staffApi("/api/seller"), []);
  const [q, setQ] = useState<OrderQuery>({ status: "open" });
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [err, setErr] = useState("");
  const seq = useRef(0); // bỏ kết quả về muộn (bộ lọc cũ hoặc lượt hỏi cũ)
  const shown = useRef<OrderQuery>(q); // bộ lọc của danh sách đang hiện

  const load = async () => {
    const n = ++seq.current;
    try {
      const r = await staff.orders(q);
      if (n !== seq.current) return;
      shown.current = q;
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
  }, [q]);
  useEffect(() => {
    // Số trên tiêu đề chỉ khi đang xem mọi đơn đang mở (không lọc ngày / từ khóa).
    const all = (x: OrderQuery) => x.status === "open" && !x.q && !x.from && !x.to;
    const n = all(q) && all(shown.current) && orders ? orders.length : 0;
    document.title = n ? `(${n}) ${p.baseTitle}` : p.baseTitle;
    return () => { document.title = p.baseTitle; };
  }, [orders, q]);

  return html`
    <${OrderFilterBar} q=${q} onChange=${setQ} placeholder="Mã đơn, email, tên người mua" onReload=${() => { void load(); }}
      onCsv=${() => { downloadOrdersCsv(q, "/api/seller").catch((e) => setErr(errMsg(e))); }} />
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${false} onChanged=${() => { void load(); }} />`}
    ${truncatedNote(orders?.length)}
    <p class="muted"><small>
      Mở app ngân hàng, tìm giao dịch có nội dung là <b>mã đơn</b> và đúng số tiền, rồi bấm "Đã nhận tiền".
      Đơn có nền vàng là người mua đã báo chuyển khoản.
    </small></p>`;
}
