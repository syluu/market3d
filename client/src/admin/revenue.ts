import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "./html.ts";
import { adminStatsApi } from "../orders/api.ts";
import { DayBars, RangePicker, TotalsCards, defaultRange } from "../orders/stats.ts";
import { formatVnd, type AdminStats } from "../../../shared/orders.ts";

export function RevenueTab() {
  const [range, setRange] = useState(defaultRange);
  const [s, setS] = useState<AdminStats | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true; // bỏ kết quả về muộn của khoảng ngày cũ
    setS(null);
    adminStatsApi(range).then((r) => { if (live) { setS(r); setErr(""); } }, (e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [range.from, range.to]);

  return html`
    <${RangePicker} range=${range} onChange=${setRange} />
    ${err && html`<p class="err">${err}</p>`}
    ${!s ? html`<p class="muted">Đang tải…</p>` : html`
      <${TotalsCards} t=${s.totals} />
      <${DayBars} days=${s.byDay} range=${s.range} />
      <div class="table-wrap"><table>
        <thead><tr><th>Sạp</th><th>Doanh thu</th><th>Đơn</th><th class="hide-sm">Đã bán</th><th>Đang chờ</th></tr></thead>
        <tbody>${s.byStall.map((r) => html`<tr key=${r.stallId}>
          <td>${r.code} · ${r.name}</td><td class="money">${formatVnd(r.revenue)}</td><td>${r.orders}</td><td class="hide-sm">${r.itemsSold}</td><td>${r.openOrders}</td>
        </tr>`)}</tbody>
      </table></div>`}`;
}
