import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { useDirty } from "./dirty.ts";
import {
  EVENT_MAX, EVENT_MINUTES, EVENT_NOTE_MAX, EVENT_PLACES, EVENT_REPEATS, EVENT_TITLE_MAX, WEEKDAY_SHORT,
  clockVn, dayLabel, nextOccurrence, placeLabel, repeatLabel, vnDayStart,
  type EventPlace, type EventRepeat, type MarketEvent,
} from "../../../shared/events.ts";

type Msg = { text: string; ok: boolean } | null;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/** Hôm nay theo giờ Việt Nam ("YYYY-MM-DD"), mặc định cho sự kiện một lần. */
const todayVn = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const blank = (): MarketEvent => ({
  id: newId(), enabled: true, title: "", note: "", repeat: "once", date: todayVn(), weekdays: [], start: "20:00",
  minutes: EVENT_MINUTES.default, place: "stage", stall: "",
});
/** Thứ hiện theo thứ tự T2 … CN. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** "Lần tới: Hôm nay 20:30" / "Đang diễn ra" / "Không còn lần nào" cho dòng tóm tắt. */
function nextText(ev: MarketEvent): string {
  if (!ev.enabled) return "Đang ẩn";
  const now = Date.now();
  const o = nextOccurrence([ev], now);
  if (!o) return "Không còn lần nào sắp tới";
  if (o.start <= now) return "Đang diễn ra";
  return `Lần tới: ${dayLabel(vnDayStart(o.start), now)} ${clockVn(o.start)}`;
}

/**
 * Tab "Sự kiện": lịch hoạt động của chợ (đấu giá, nhảy tập thể, giờ vàng…). Trong chợ hiện ô "Sắp diễn ra" ở cột phải,
 * nhắc bằng dòng chữ chạy trước 5 phút và lúc bắt đầu (bấm để đi tới), và ghi lịch hôm nay trên thẻ vào chợ.
 * Lưu trong market_settings (khóa events); bấm "Lưu" để áp dụng (người trong chợ thấy sau ~1 giây).
 */
export function EventsTab() {
  const [items, setItemsRaw] = useState<MarketEvent[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ver = useRef<SettingVersions>({});
  useDirty("events", dirty);
  useEffect(() => {
    fetchSettings().then((r) => { setItemsRaw(r.settings.events); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!items) return html`<p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p>`;

  const setItems = (next: MarketEvent[]) => { setItemsRaw(next); setDirty(true); setMsg(null); };
  const patch = (id: string, p: Partial<MarketEvent>) => setItems(items.map((it) => (it.id === id ? { ...it, ...p } : it)));
  const add = () => { const it = blank(); setItems([...items, it]); setOpen(it.id); };
  const copy = (it: MarketEvent) => { const c = { ...it, id: newId(), title: it.title + " (bản sao)" }; setItems([...items, c]); setOpen(c.id); };
  const remove = (it: MarketEvent) => {
    if (!confirm(`Xóa sự kiện "${it.title || "(chưa có tên)"}"?`)) return;
    setItems(items.filter((x) => x.id !== it.id));
  };
  const setRepeat = (it: MarketEvent, repeat: EventRepeat) => patch(it.id, {
    repeat,
    date: repeat === "once" ? it.date || todayVn() : "",
    weekdays: repeat === "weekly" ? (it.weekdays.length ? it.weekdays : [6]) : [],
  });
  const toggleDay = (it: MarketEvent, d: number) =>
    patch(it.id, { weekdays: it.weekdays.includes(d) ? it.weekdays.filter((x) => x !== d) : [...it.weekdays, d].sort() });
  const save = async () => {
    setBusy(true);
    try {
      const r = await saveSettings({ events: items }, ver.current);
      ver.current = r.versions;
      setItemsRaw(r.settings.events);
      setDirty(false);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  return html`
    <div class="card wide ev-card">
      <h3>Lịch sự kiện</h3>
      <p class="muted"><small>Trong chợ: ô "📅 Sắp diễn ra" ở cột phải (bấm để xem lịch 7 ngày, có nút Đi tới), dòng chữ chạy nhắc${" "}<b>trước 5 phút</b> và <b>lúc bắt đầu</b> (bấm vào để đi tới), và lịch hôm nay trên thẻ vào chợ. Giờ là giờ Việt Nam.
        Tối đa ${EVENT_MAX} sự kiện.</small></p>
      ${items.length === 0 && html`<p class="muted">Chưa có sự kiện nào.</p>`}
      <ol class="ann-list">
        ${items.map((it) => html`<li key=${it.id} class=${it.enabled ? "" : "off"}>
          <div class="ann-row">
            <div class="ann-thumb"><span>📅</span></div>
            <button type="button" class="ann-name" onClick=${() => setOpen(open === it.id ? null : it.id)} aria-expanded=${open === it.id}>
              <b>${it.title || "(chưa có tên)"}</b>
              <small class="muted">${repeatLabel(it)} · ${it.start} · ${it.minutes} phút · ${placeLabel(it)}</small>
              <small class=${it.enabled ? "ok" : "muted"}>${nextText(it)}</small>
            </button>
            <div class="slide-act">
              <button type="button" onClick=${() => patch(it.id, { enabled: !it.enabled })}>${it.enabled ? "Ẩn" : "Hiện"}</button>
              <button type="button" disabled=${items.length >= EVENT_MAX} onClick=${() => copy(it)}>Nhân bản</button>
              <button type="button" onClick=${() => setOpen(open === it.id ? null : it.id)}>${open === it.id ? "Đóng" : "Sửa"}</button>
              <button type="button" class="danger" onClick=${() => remove(it)}>Xóa</button>
            </div>
          </div>
          ${open === it.id && html`<div class="ann-edit">
            <label>Tên sự kiện
              <input value=${it.title} maxLength=${EVENT_TITLE_MAX} placeholder="vd. Nhảy tập thể, Giờ vàng sạp A03, Đấu giá tranh"
                onInput=${(e: Event) => patch(it.id, { title: val(e) })} /></label>
            <label>Mô tả ngắn <small class="muted">(không bắt buộc)</small>
              <input value=${it.note} maxLength=${EVENT_NOTE_MAX} placeholder="vd. Ra sân khấu nhảy Hip hop cùng mọi người!"
                onInput=${(e: Event) => patch(it.id, { note: val(e) })} /></label>
            <label>Lặp lại
              <select value=${it.repeat} onChange=${(e: Event) => setRepeat(it, val(e) as EventRepeat)}>
                ${EVENT_REPEATS.map((r) => html`<option value=${r.id}>${r.label}</option>`)}
              </select></label>
            ${it.repeat === "once" && html`<label>Ngày
              <input type="date" value=${it.date} onInput=${(e: Event) => patch(it.id, { date: val(e) })} /></label>`}
            ${it.repeat === "weekly" && html`<div class="field ev-days" role="group" aria-label="Các thứ trong tuần">
              ${WEEK_ORDER.map((d) => html`<label class="check">
                <input type="checkbox" checked=${it.weekdays.includes(d)} onChange=${() => toggleDay(it, d)} /> ${WEEKDAY_SHORT[d]}</label>`)}
            </div>`}
            <div class="ev-pair">
              <label>Giờ bắt đầu
                <input type="time" value=${it.start} required onInput=${(e: Event) => patch(it.id, { start: val(e) })} /></label>
              <label>Kéo dài (phút)
                <input type="number" min=${EVENT_MINUTES.min} max=${EVENT_MINUTES.max} step="5" value=${it.minutes}
                  onInput=${(e: Event) => patch(it.id, { minutes: Number(val(e)) })} /></label>
            </div>
            <label>Địa điểm <small class="muted">(nút "Đi tới" đưa người chơi tới đây)</small>
              <select value=${it.place} onChange=${(e: Event) => patch(it.id, { place: val(e) as EventPlace, stall: val(e) === "stall" ? it.stall : "" })}>
                ${EVENT_PLACES.map((p) => html`<option value=${p.id}>${p.label}</option>`)}
              </select></label>
            ${it.place === "stall" && html`<label>Mã ô sạp
              <input value=${it.stall} maxLength="3" placeholder="A03" onInput=${(e: Event) => patch(it.id, { stall: val(e).toUpperCase() })} /></label>`}
          </div>`}
        </li>`)}
      </ol>
      <div class="row">
        <button type="button" disabled=${items.length >= EVENT_MAX} onClick=${add}>+ Thêm sự kiện</button>
        <button type="button" class="primary" disabled=${busy || !dirty} onClick=${save}>Lưu</button>
        ${dirty && html`<small class="muted">Có thay đổi chưa lưu</small>`}
      </div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
