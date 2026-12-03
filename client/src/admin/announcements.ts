import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { useDirty } from "./dirty.ts";
import { ImageField, previewUrl } from "./imageField.ts";
import {
  ANNOUNCE_DESC_MAX, ANNOUNCE_MAX, ANNOUNCE_SECONDS, ANNOUNCE_TITLE_MAX,
  type Announcement, type Announcements, type MarketSettings,
} from "../../../shared/settings.ts";

type Msg = { text: string; ok: boolean } | null;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const blank = (): Announcement => ({ id: newId(), enabled: true, title: "", image: "", description: "", url: "" });

/**
 * Tab "Thông báo": danh sách box thông báo / quảng cáo ở góc trên bên phải trong chợ. Thêm, sửa, xóa, ẩn / hiện từng
 * cái, đổi thứ tự; box chạy vòng qua các thông báo đang hiện, mỗi cái N giây. Bấm "Lưu" để áp dụng (người trong chợ
 * thấy sau ~1 giây). Lưu trong market_settings (khóa announcements).
 */
export function AnnouncementsTab({ imageBase }: { imageBase: string }) {
  const [data, setData] = useState<Announcements | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ver = useRef<SettingVersions>({});
  useDirty("announcements", dirty);
  useEffect(() => {
    fetchSettings().then((r) => { setData(r.settings.announcements); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!data) return html`<p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p>`;

  const items = data.items;
  const setItems = (next: Announcement[]) => { setData((d) => d && { ...d, items: next }); setDirty(true); setMsg(null); };
  const patch = (id: string, p: Partial<Announcement>) => setData((d) => {
    if (!d) return d;
    setDirty(true); setMsg(null);
    return { ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...p } : it)) };
  });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  const add = () => {
    const it = blank();
    setItems([...items, it]);
    setOpen(it.id);
  };
  const remove = (it: Announcement) => {
    if (!confirm(`Xóa thông báo "${it.title || "(chưa có tiêu đề)"}"?`)) return;
    setItems(items.filter((x) => x.id !== it.id));
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await saveSettings({ announcements: data }, ver.current);
      ver.current = r.versions;
      setData(r.settings.announcements);
      setDirty(false);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };
  const shown = items.filter((it) => it.enabled).length;

  return html`
    <div class="card ann-card">
      <h3>Box thông báo / quảng cáo</h3>
      <p class="muted"><small>Box ở góc trên bên phải trong chợ (dưới bảng Độ mượt). Có nhiều thông báo đang hiện thì box tự chuyển
        lần lượt; người chơi bấm chấm tròn / ‹ › để xem cái khác, rê chuột vào box thì dừng chuyển. Thông báo bị ẩn vẫn được giữ lại
        để bật sau. Tối đa ${ANNOUNCE_MAX} thông báo.</small></p>
      <label class="ann-seconds">Mỗi thông báo hiện (giây)
        <input type="number" min=${ANNOUNCE_SECONDS.min} max=${ANNOUNCE_SECONDS.max} value=${data.seconds}
          onInput=${(e: Event) => { const v = Number(val(e)); setData((d) => d && { ...d, seconds: v }); setDirty(true); }} /></label>
      ${items.length === 0 && html`<p class="muted">Chưa có thông báo nào.</p>`}
      <ol class="ann-list">
        ${items.map((it, i) => html`<li key=${it.id} class=${it.enabled ? "" : "off"}>
          <div class="ann-row">
            <div class="ann-thumb">${it.image ? html`<img src=${previewUrl(it.image, imageBase)} alt="" loading="lazy" />` : html`<span>📢</span>`}</div>
            <button type="button" class="ann-name" onClick=${() => setOpen(open === it.id ? null : it.id)} aria-expanded=${open === it.id}>
              <b>${it.title || "(chưa có tiêu đề)"}</b>
              <small class="muted">${it.enabled ? "Đang hiện" : "Đang ẩn"}${it.url ? " · có link" : ""}</small>
            </button>
            <div class="slide-act">
              <button type="button" title=${it.enabled ? "Ẩn" : "Hiện"} onClick=${() => patch(it.id, { enabled: !it.enabled })}>${it.enabled ? "Ẩn" : "Hiện"}</button>
              <button type="button" title="Lên" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
              <button type="button" title="Xuống" disabled=${i === items.length - 1} onClick=${() => move(i, 1)}>↓</button>
              <button type="button" onClick=${() => setOpen(open === it.id ? null : it.id)}>${open === it.id ? "Đóng" : "Sửa"}</button>
              <button type="button" class="danger" onClick=${() => remove(it)}>Xóa</button>
            </div>
          </div>
          ${open === it.id && html`<div class="ann-edit">
            <label>Tiêu đề
              <input value=${it.title} maxLength=${ANNOUNCE_TITLE_MAX} placeholder="vd. Đêm nhạc cuối tuần 20h thứ Bảy"
                onInput=${(e: Event) => patch(it.id, { title: val(e) })} /></label>
            <${ImageField} image=${it.image} imageBase=${imageBase} label="Ảnh"
              onChange=${(image: string) => patch(it.id, { image })} onMsg=${setMsg} onBusy=${setUploading} />
            <label>Mô tả
              <textarea rows="3" maxLength=${ANNOUNCE_DESC_MAX} value=${it.description}
                onInput=${(e: Event) => patch(it.id, { description: (e.currentTarget as HTMLTextAreaElement).value })}></textarea></label>
            <label>Link (URL) <small class="muted">— nút "Xem chi tiết"; bấm vào ảnh cũng mở link này</small>
              <input type="url" value=${it.url} placeholder="https://…" onInput=${(e: Event) => patch(it.id, { url: val(e) })} /></label>
          </div>`}
        </li>`)}
      </ol>
      <div class="row">
        <button type="button" disabled=${items.length >= ANNOUNCE_MAX} onClick=${add}>+ Thêm thông báo</button>
        <button type="button" class="primary" disabled=${busy || uploading || !dirty} onClick=${save}>Lưu</button>
        ${dirty && html`<small class="muted">Có thay đổi chưa lưu</small>`}
      </div>
      <p class="muted"><small>Đang hiện ${shown}/${items.length} thông báo.${shown === 0 ? " Không có thông báo nào đang hiện thì box không xuất hiện trong chợ." : ""}</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
