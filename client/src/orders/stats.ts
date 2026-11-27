import { html, val } from "../admin/html.ts";
import { addDays, formatVnd, vnToday, type DayStat, type StatsRange, type StatsTotals } from "../../../shared/orders.ts";

export const defaultRange = (): StatsRange => { const to = vnToday(); return { from: addDays(to, -29), to }; };

const PRESETS: [string, number][] = [["Hôm nay", 0], ["7 ngày", 6], ["30 ngày", 29]];

export function RangePicker(p: { range: StatsRange; onChange: (r: StatsRange) => void }) {
  const set = (patch: Partial<StatsRange>) => {
    const r = { ...p.range, ...patch };
    if (r.from && r.to && r.from <= r.to) p.onChange(r);
  };
  return html`<div class="bar wrap">
    ${PRESETS.map(([label, back]) => html`<button type="button" onClick=${() => { const to = vnToday(); p.onChange({ from: addDays(to, -back), to }); }}>${label}</button>`)}
    <input type="date" aria-label="Từ ngày" value=${p.range.from} max=${p.range.to} onChange=${(e: Event) => set({ from: val(e) })} />
    <span>→</span>
    <input type="date" aria-label="Đến ngày" value=${p.range.to} min=${p.range.from} onChange=${(e: Event) => set({ to: val(e) })} />
  </div>`;
}

export function TotalsCards(p: { t: StatsTotals }) {
  return html`<div class="cards">
    <div><small class="muted">Doanh thu</small><b>${formatVnd(p.t.revenue)}</b></div>
    <div><small class="muted">Đơn đã thanh toán</small><b>${p.t.orders}</b></div>
    <div><small class="muted">Sản phẩm đã bán</small><b>${p.t.itemsSold}</b></div>
    <div><small class="muted">Đang chờ (hiện tại)</small><b>${p.t.openOrders} đơn</b><small class="muted">${formatVnd(p.t.openAmount)}</small></div>
  </div>`;
}

/** Biểu đồ cột doanh thu theo ngày; ngày không có đơn vẫn có cột xám. */
export function DayBars(p: { days: DayStat[]; range: StatsRange }) {
  const by = new Map(p.days.map((d) => [d.day, d]));
  const all: DayStat[] = [];
  for (let d = p.range.from; d <= p.range.to; d = addDays(d, 1)) all.push(by.get(d) ?? { day: d, revenue: 0, orders: 0 });
  const max = Math.max(1, ...all.map((d) => d.revenue));
  return html`<div class="bars" role="img" aria-label="Doanh thu theo ngày">
    ${all.map((d) => html`<span
      class=${d.revenue ? "" : "zero"}
      style=${`height:${Math.max(2, (d.revenue / max) * 100)}%`}
      title=${`${d.day}: ${formatVnd(d.revenue)} · ${d.orders} đơn`}></span>`)}
  </div>`;
}
