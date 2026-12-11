import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { sellerApi } from "../orders/api.ts";
import { DayBars, RangePicker, TotalsCards, defaultRange } from "../orders/stats.ts";
import { MAX_STOCK, formatVnd, type SellerStats } from "../../../shared/orders.ts";

export function SellerRevenueTab() {
  const [range, setRange] = useState(defaultRange);
  const [s, setS] = useState<SellerStats | null>(null);
  const [err, setErr] = useState("");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const seq = useRef(0); // bỏ kết quả về muộn của khoảng ngày cũ

  const load = async (clear = false) => {
    const n = ++seq.current;
    if (clear) setS(null);
    try {
      const r = await sellerApi.stats(range);
      if (n === seq.current) { setS(r); setErr(""); }
    } catch (e) { if (n === seq.current) setErr(errMsg(e)); }
  };
  useEffect(() => { void load(true); return () => { seq.current++; }; }, [range.from, range.to]);

  const saveStock = async (productId: number) => {
    const v = Number(edits[productId]);
    if (!Number.isInteger(v) || v < 0 || v > MAX_STOCK) { setErr(`Tồn kho phải là số nguyên 0–${MAX_STOCK}`); return; }
    try {
      await sellerApi.setStock(productId, v);
      setEdits(({ [productId]: _, ...rest }) => rest);
      await load();
    } catch (e) { setErr(errMsg(e)); }
  };

  return html`
    <${RangePicker} range=${range} onChange=${setRange} />
    ${err && html`<p class="err">${err}</p>`}
    ${!s ? html`<p class="muted">Đang tải…</p>` : html`
      <${TotalsCards} t=${s.totals} />
      <${DayBars} days=${s.byDay} range=${s.range} />
      <div class="table-wrap"><table>
        <thead><tr><th>Sản phẩm</th><th>Đã bán</th><th>Doanh thu</th><th>Còn bán được</th></tr></thead>
        <tbody>${s.byProduct.map((p) => html`<tr key=${p.productId}>
          <td>${p.name}${p.stock === null && html` <small class="muted">(đã xóa)</small>`}</td>
          <td>${p.qty}</td>
          <td class="money">${formatVnd(p.revenue)}</td>
          <td>${p.stock === null ? "—" : html`
            <form class="row" onSubmit=${(e: Event) => { e.preventDefault(); void saveStock(p.productId); }}>
              <input class="stock" type="number" min="0" max=${MAX_STOCK} aria-label=${`Tồn kho ${p.name}`}
                value=${edits[p.productId] ?? String(p.stock)}
                onInput=${(e: Event) => setEdits({ ...edits, [p.productId]: val(e) })} />
              ${edits[p.productId] !== undefined && html`<button class="primary">Lưu</button>`}
            </form>`}</td>
        </tr>`)}</tbody>
      </table></div>
      <p class="muted"><small>
        "Còn bán được" đã trừ hàng đang giữ cho đơn chưa thanh toán. Đơn bị hủy sẽ tự cộng lại (đơn chờ chuyển khoản không tự hết hạn).
      </small></p>`}`;
}
