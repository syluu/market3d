import { serverNow } from "./api.ts";
import { h, openModal } from "./modal.ts";
import type { Ticker } from "./ticker.ts";
import {
  clockVn, dayLabel, dueAlerts, joinLine, nextOccurrence, occurrenceStatus, placeLabel, repeatLabel, scheduleByDay, untilShort, vnDayStart, DAY_MS,
  type MarketEvent, type Occurrence,
} from "../../shared/events.ts";

/**
 * Lịch sự kiện trong chợ (dữ liệu: cài đặt `events`, xem shared/events.ts):
 *  - ô "📅 Sắp diễn ra" ở cột phải: sự kiện kế tiếp + thời gian còn lại (đang diễn ra thì chấm đỏ, lên đầu cột);
 *    màn hẹp chỉ còn "📅 12'". Bấm → popup lịch 7 ngày, mỗi sự kiện có nút "Đi tới".
 *  - nhắc bằng dòng chữ chạy (bấm để đi tới) + một dòng trong khung chat, trước 5 phút và lúc bắt đầu.
 *  - dòng lịch trên thẻ vào chợ (#joinEvents).
 */
export interface EventsCtx {
  ticker: Ticker;
  /** Một dòng trong khung chat. */
  note: (text: string) => void;
  /** Đã vào chợ (có nhân vật): mới nhắc và mới cho "Đi tới". */
  inMarket: () => boolean;
  /** Đi tới chỗ diễn ra sự kiện. */
  go: (ev: MarketEvent) => void;
  /** Dòng lịch trên thẻ vào chợ. */
  joinLine: HTMLElement;
}

const canGo = (ev: MarketEvent) => ev.place !== "none";

export function mountEvents(column: HTMLElement, ctx: EventsCtx): { set: (events: MarketEvent[]) => void } {
  let events: MarketEvent[] = [];
  let prev = serverNow();

  const when = h("span", { class: "ev-when" });
  const title = h("span", { class: "ev-title" });
  const chip = h("button", { type: "button", class: "ev-chip", onclick: () => openSchedule() },
    h("span", { class: "ev-ico", "aria-hidden": "true" }, "📅"), h("span", { class: "ev-text" }, when, title));
  const root = h("div", { class: "ev-root hidden" }, chip);
  column.append(root);

  function drawChip(now: number) {
    const o = nextOccurrence(events, now);
    root.classList.toggle("hidden", !o);
    if (!o) return;
    const live = occurrenceStatus(o, now) === "live";
    root.classList.toggle("is-live", live);
    const day = dayLabel(vnDayStart(o.start), now);
    if (live) { when.textContent = "Đang diễn ra"; }
    else if (day === "Hôm nay") { when.textContent = `${clockVn(o.start)} · còn ${untilShort(o.start - now)}`; }
    else { when.textContent = `${day} ${clockVn(o.start)}`; }
    title.textContent = o.ev.title;
    chip.dataset.short = live ? "" : day === "Hôm nay" ? untilShort(o.start - now) : "";
    chip.title = `${live ? "Đang diễn ra" : "Sắp diễn ra"}: ${o.ev.title} (${placeLabel(o.ev)}). Bấm để xem lịch sự kiện.`;
  }

  function alerts(now: number) {
    // Máy ngủ lâu / tab bị dừng lâu: chỉ xét 2 phút gần nhất, không nhắc dồn chuyện đã qua.
    const from = Math.max(prev, now - 120_000);
    prev = now;
    if (!ctx.inMarket()) return;
    for (const a of dueAlerts(events, from, now)) {
      const ev = a.o.ev, where = placeLabel(ev);
      const head = a.kind === "soon" ? `⏰ 5 phút nữa: ${ev.title}` : `🎉 Bắt đầu: ${ev.title}`;
      ctx.note(`${head} · ${where}`);
      ctx.ticker.alert(canGo(ev) ? `${head} · ${where} — bấm vào đây để đi tới` : `${head} · ${where}`,
        canGo(ev) ? () => ctx.go(ev) : undefined);
    }
  }

  function drawJoin(now: number) {
    const line = joinLine(events, now);
    ctx.joinLine.textContent = line ?? "";
    ctx.joinLine.classList.toggle("hidden", !line);
  }

  function tick() {
    const now = serverNow();
    drawChip(now);
    alerts(now);
    drawJoin(now);
  }

  function openSchedule() {
    const m = openModal("Lịch sự kiện");
    m.body.classList.add("ev-modal");
    const list = h("div", { class: "ev-list" });
    m.body.append(list);
    const go = (ev: MarketEvent) => { m.close(); ctx.go(ev); };
    const row = (o: Occurrence, now: number) => {
      const st = occurrenceStatus(o, now);
      const badge = st === "live" ? h("span", { class: "ev-badge live" }, "● Đang diễn ra")
        : st === "done" ? h("span", { class: "ev-badge done" }, "Đã xong")
        : o.start - now < 86_400_000 ? h("span", { class: "ev-badge" + (st === "soon" ? " soon" : "") }, "còn " + untilShort(o.start - now))
        : null;
      const meta = [placeLabel(o.ev), repeatLabel(o.ev)].join(" · ");
      return h("div", { class: "ev-row " + st },
        h("div", { class: "ev-time" }, h("b", {}, clockVn(o.start)), h("small", {}, "–" + clockVn(o.end))),
        h("div", { class: "ev-info" },
          h("span", { class: "ev-name" }, o.ev.title),
          o.ev.note ? h("small", { class: "ev-note" }, o.ev.note) : null,
          h("small", { class: "ev-meta" }, meta)),
        h("div", { class: "ev-act" }, badge,
          canGo(o.ev) && st !== "done" && ctx.inMarket()
            ? h("button", { type: "button", class: "primary", onclick: () => go(o.ev) }, "Đi tới") : null));
    };
    const draw = () => {
      const now = serverNow();
      // Sự kiện hằng ngày chỉ ghi ở hôm nay và ngày mai (đã ghi "Hằng ngày"); các ngày sau chỉ còn sự kiện một lần / theo thứ.
      const days = scheduleByDay(events, now)
        .map((d) => (d.day - vnDayStart(now) < 2 * DAY_MS ? d : { ...d, items: d.items.filter((o) => o.ev.repeat !== "daily") }))
        .filter((d) => d.items.length);
      list.replaceChildren(...(days.length
        ? days.map((d) => h("section", { class: "ev-day" }, h("h3", {}, dayLabel(d.day, now)), ...d.items.map((o) => row(o, now))))
        : [h("p", { class: "muted ev-empty" }, "Chưa có sự kiện nào trong 7 ngày tới.")]));
    };
    draw();
    const t = setInterval(draw, 15_000);
    m.onClose(() => clearInterval(t));
  }

  setInterval(tick, 1000);
  tick();
  return {
    set(next) {
      events = next;
      const now = serverNow();
      drawChip(now);
      drawJoin(now);
    },
  };
}
