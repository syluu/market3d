import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { ImageField, previewUrl } from "./imageField.ts";
import { drawBanner } from "../streetBanners.ts";
import { streetSpots } from "../streetBannerLayout.ts";
import {
  STREET_BANNER_COLORS, STREET_BANNER_MAX, STREET_BANNER_PLACES, STREET_BANNER_TEXT_MAX, STREET_BANNER_TITLE_MAX,
  type MarketSettings, type StreetBanner, type StreetBannerPlace, type StreetBanners,
} from "../../../shared/settings.ts";

type Msg = { text: string; ok: boolean } | null;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const blank = (place: StreetBannerPlace): StreetBanner => ({ id: newId(), enabled: true, place, image: "", title: "", text: "", color: 0 });

/** Xem trước đúng cách vẽ trong chợ (cùng hàm drawBanner); ảnh tải xong thì vẽ lại. */
function Preview({ item, imageBase }: { item: StreetBanner; imageBase: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let live = true;
    drawBanner(c, item, null);
    const url = item.image ? previewUrl(item.image, imageBase) : null;
    if (url) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => { if (live) drawBanner(c, item, img); };
      img.src = url;
    }
    return () => { live = false; };
  }, [item.image, item.title, item.text, item.color, imageBase]);
  return html`<canvas ref=${ref} width="1024" height="141" class="sb-preview" aria-label="Xem trước băng rôn"></canvas>`;
}

/**
 * Băng rôn trong chợ: căng ngang lối đi (đầu chợ rồi rải đều các khe giữa hai hàng sạp) hoặc trên nóc sân khấu.
 * Mỗi cái: ảnh (tùy chọn), tiêu đề, dòng phụ, màu. Lưu trong market_settings (khóa street_banners), người trong chợ thấy sau ~1 giây.
 */
export function StreetBannersCard({ imageBase }: { imageBase: string }) {
  const [data, setData] = useState<StreetBanners | null>(null);
  const [rows, setRows] = useState(5);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then((r) => setData(r.settings.streetBanners), (e) => setMsg({ text: errMsg(e), ok: false }));
    api<{ rows: number }>("/api/stalls", { auth: false }).then((c) => setRows(c.rows), () => {});
  }, []);
  if (!data) return html`<div class="card"><h3>Băng rôn</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const items = data.items;
  const setItems = (next: StreetBanner[]) => { setData({ items: next }); setDirty(true); setMsg(null); };
  const patch = (id: string, p: Partial<StreetBanner>) => setItems(items.map((it) => (it.id === id ? { ...it, ...p } : it)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  const add = (place: StreetBannerPlace) => { const it = blank(place); setItems([...items, it]); setOpen(it.id); };
  const remove = (it: StreetBanner) => {
    if (confirm(`Xóa băng rôn "${it.title || "(chưa có tiêu đề)"}"?`)) setItems(items.filter((x) => x.id !== it.id));
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify({ streetBanners: data }) });
      setData(r.settings.streetBanners);
      setDirty(false);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };
  const spots = streetSpots(rows).length;
  const streetOn = items.filter((it) => it.enabled && it.place === "street").length;
  const stageOn = items.filter((it) => it.enabled && it.place === "stage").length;
  const placeLabel = (p: StreetBannerPlace) => STREET_BANNER_PLACES.find((x) => x.id === p)!.label;

  return html`
    <div class="card ann-card">
      <h3>Băng rôn</h3>
      <p class="muted"><small>
        <b>Ngang lối đi:</b> treo trên hai cột, cao hơn đầu người, đọc được cả hai chiều đi; cái đầu ở ngay đầu chợ, các cái sau
        rải đều tới cuối dãy (chợ hiện có ${spots} chỗ treo). <b>Trên nóc sân khấu:</b> một tấm lớn nhìn thấy từ xa (chỉ cái đầu tiên đang hiện).
        Ảnh nên vuông, chữ ngắn gọn để đọc được từ xa. Tối đa ${STREET_BANNER_MAX} băng rôn.
      </small></p>
      ${items.length === 0 && html`<p class="muted">Chưa có băng rôn nào.</p>`}
      <ol class="ann-list">
        ${items.map((it, i) => html`<li key=${it.id} class=${it.enabled ? "" : "off"}>
          <div class="ann-row">
            <div class="ann-thumb">${it.image ? html`<img src=${previewUrl(it.image, imageBase)} alt="" loading="lazy" />` : html`<span>🎌</span>`}</div>
            <button type="button" class="ann-name" onClick=${() => setOpen(open === it.id ? null : it.id)} aria-expanded=${open === it.id}>
              <b>${it.title || "(chưa có tiêu đề)"}</b>
              <small class="muted">${placeLabel(it.place)} · ${it.enabled ? "Đang hiện" : "Đang ẩn"}</small>
            </button>
            <div class="slide-act">
              <button type="button" onClick=${() => patch(it.id, { enabled: !it.enabled })}>${it.enabled ? "Ẩn" : "Hiện"}</button>
              <button type="button" title="Lên" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
              <button type="button" title="Xuống" disabled=${i === items.length - 1} onClick=${() => move(i, 1)}>↓</button>
              <button type="button" onClick=${() => setOpen(open === it.id ? null : it.id)}>${open === it.id ? "Đóng" : "Sửa"}</button>
              <button type="button" class="danger" onClick=${() => remove(it)}>Xóa</button>
            </div>
          </div>
          ${open === it.id && html`<div class="ann-edit">
            <${Preview} item=${it} imageBase=${imageBase} />
            <label>Chỗ treo
              <select value=${it.place} onChange=${(e: Event) => patch(it.id, { place: val(e) as StreetBannerPlace })}>
                ${STREET_BANNER_PLACES.map((p) => html`<option value=${p.id}>${p.label}</option>`)}
              </select></label>
            <label>Tiêu đề
              <input value=${it.title} maxLength=${STREET_BANNER_TITLE_MAX} placeholder="vd. CHUNG TAY VÌ TRẺ EM VÙNG CAO"
                onInput=${(e: Event) => patch(it.id, { title: val(e) })} /></label>
            <label>Dòng phụ <small class="muted">— số tài khoản, hotline, khẩu hiệu…</small>
              <input value=${it.text} maxLength=${STREET_BANNER_TEXT_MAX} placeholder="vd. Mỗi món bạn mua góp 10% vào quỹ"
                onInput=${(e: Event) => patch(it.id, { text: val(e) })} /></label>
            <label>Màu
              <select value=${String(it.color)} onChange=${(e: Event) => patch(it.id, { color: Number(val(e)) })}>
                ${STREET_BANNER_COLORS.map((c, ci) => html`<option value=${String(ci)}>${c.label}</option>`)}
              </select></label>
            <${ImageField} image=${it.image} imageBase=${imageBase} label="Ảnh (tùy chọn, nên vuông)"
              onChange=${(image: string) => patch(it.id, { image })} onMsg=${setMsg} onBusy=${setUploading} />
          </div>`}
        </li>`)}
      </ol>
      <div class="row">
        <button type="button" disabled=${items.length >= STREET_BANNER_MAX} onClick=${() => add("street")}>+ Băng rôn ngang lối đi</button>
        <button type="button" disabled=${items.length >= STREET_BANNER_MAX} onClick=${() => add("stage")}>+ Băng rôn sân khấu</button>
        <button type="button" class="primary" disabled=${busy || uploading || !dirty} onClick=${save}>Lưu</button>
        ${dirty && html`<small class="muted">Có thay đổi chưa lưu</small>`}
      </div>
      <p class="muted"><small>${`Đang hiện: ${Math.min(streetOn, spots)} băng rôn ngang lối đi${streetOn > spots ? ` (${streetOn - spots} cái không còn chỗ treo)` : ""}, ${Math.min(stageOn, 1)} trên sân khấu${stageOn > 1 ? " (chỉ cái đầu tiên được treo)" : ""}.`}</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
