import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { useDirty } from "./dirty.ts";
import { ImageField, previewUrl } from "./imageField.ts";
import { drawBanner } from "../streetBanners.ts";
import { PLAZA_H, PLAZA_W, ROW_H, ROW_MAX_W, STAGE_H, STAGE_W } from "../streetBannerLayout.ts";
import {
  BANNER_SLOTS, STREET_BANNER_COLORS, STREET_BANNER_TEXT_MAX, STREET_BANNER_TITLE_MAX,
  type BannerSlot, type MarketSettings, type StreetBanner, type StreetBanners,
} from "../../../shared/settings.ts";

type Msg = { text: string; ok: boolean } | null;

/** Tỉ lệ rộng / cao của từng chỗ treo (để xem trước đúng như trong chợ). */
const ASPECT: Record<BannerSlot, number> = {
  stage: STAGE_W / STAGE_H, plazaLeft: PLAZA_W / PLAZA_H, plazaRight: PLAZA_W / PLAZA_H, rowA: ROW_MAX_W / ROW_H, rowB: ROW_MAX_W / ROW_H,
};
const HINT: Record<BannerSlot, string> = {
  stage: "Tấm lớn trên mái sân khấu, nhìn thấy từ giữa chợ — hợp với tên sự kiện chính.",
  plazaLeft: "Treo trên hàng cột cờ bên trái sân trước (cờ bên đó tự ẩn), quay vào giữa sân.",
  plazaRight: "Treo trên hàng cột cờ bên phải sân trước (cờ bên đó tự ẩn), quay vào giữa sân.",
  rowB: "Dài qua 3 sạp ở giữa dãy, đứng trên mái, cao hơn banner của sạp nên không bị che.",
  rowA: "Dài qua 3 sạp ở giữa dãy, đứng trên mái, cao hơn banner của sạp nên không bị che.",
};

/** Xem trước đúng cách vẽ trong chợ (cùng hàm drawBanner, cùng tỉ lệ); ảnh tải xong thì vẽ lại. */
function Preview({ item, aspect, imageBase }: { item: StreetBanner; aspect: number; imageBase: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = 1024, h = Math.round(w / aspect);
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
  }, [item.image, item.title, item.text, item.color, imageBase, h]);
  return html`<canvas ref=${ref} width=${w} height=${h} class="sb-preview" aria-label="Xem trước băng rôn"></canvas>`;
}

/**
 * Băng rôn trong chợ: 5 chỗ treo cố định, bật / tắt từng chỗ. Mỗi chỗ: ảnh (tùy chọn), tiêu đề, dòng phụ, màu.
 * Lưu trong market_settings (khóa street_banners), người trong chợ thấy sau ~1 giây.
 */
export function StreetBannersCard({ imageBase }: { imageBase: string }) {
  const [data, setData] = useState<StreetBanners | null>(null);
  const [open, setOpen] = useState<BannerSlot | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ver = useRef<SettingVersions>({});
  useDirty("streetBanners", dirty);
  useEffect(() => {
    fetchSettings().then((r) => { setData(r.settings.streetBanners); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!data) return html`<div class="card"><h3>Băng rôn</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const patch = (slot: BannerSlot, p: Partial<StreetBanner>) => { setData({ ...data, [slot]: { ...data[slot], ...p } }); setDirty(true); setMsg(null); };
  const toggle = (slot: BannerSlot) => {
    const it = data[slot];
    // Bật mà chưa có nội dung thì mở phần sửa luôn để nhập.
    if (!it.enabled && !it.title && !it.image) setOpen(slot);
    patch(slot, { enabled: !it.enabled });
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await saveSettings({ streetBanners: data }, ver.current);
      ver.current = r.versions;
      setData(r.settings.streetBanners);
      setDirty(false);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };
  const on = BANNER_SLOTS.filter((x) => data[x.id].enabled).length;

  return html`
    <div class="card ann-card">
      <h3>Băng rôn</h3>
      <p class="muted"><small>5 chỗ treo cố định, bật / tắt từng chỗ. Trái / phải tính khi đứng trong chợ nhìn về sân khấu.
        Ảnh nên vuông, chữ ngắn gọn để đọc được từ xa. Bấm "Lưu" để áp dụng.</small></p>
      <ol class="ann-list">
        ${BANNER_SLOTS.map(({ id, label }) => {
          const it = data[id];
          return html`<li key=${id} class=${it.enabled ? "" : "off"}>
            <div class="ann-row">
              <label class="check sb-toggle" title=${it.enabled ? "Đang bật — bỏ chọn để tắt" : "Đang tắt — chọn để bật"}>
                <input type="checkbox" checked=${it.enabled} onChange=${() => toggle(id)} />
              </label>
              <button type="button" class="ann-name" onClick=${() => setOpen(open === id ? null : id)} aria-expanded=${open === id}>
                <b>${label}</b>
                <small class="muted">${it.enabled ? "Đang bật" : "Đang tắt"}${it.title ? ` · ${it.title}` : ""}</small>
              </button>
              <div class="slide-act">
                <button type="button" onClick=${() => setOpen(open === id ? null : id)}>${open === id ? "Đóng" : "Sửa"}</button>
              </div>
            </div>
            ${open === id && html`<div class="ann-edit">
              <p class="muted"><small>${HINT[id]}</small></p>
              <${Preview} item=${it} aspect=${ASPECT[id]} imageBase=${imageBase} />
              <label>Tiêu đề
                <input value=${it.title} maxLength=${STREET_BANNER_TITLE_MAX} placeholder="vd. CHUNG TAY VÌ TRẺ EM VÙNG CAO"
                  onInput=${(e: Event) => patch(id, { title: val(e) })} /></label>
              <label>Dòng phụ <small class="muted">— số tài khoản, hotline, khẩu hiệu…</small>
                <input value=${it.text} maxLength=${STREET_BANNER_TEXT_MAX} placeholder="vd. Mỗi món bạn mua góp 10% vào quỹ"
                  onInput=${(e: Event) => patch(id, { text: val(e) })} /></label>
              <label>Màu
                <select value=${String(it.color)} onChange=${(e: Event) => patch(id, { color: Number(val(e)) })}>
                  ${STREET_BANNER_COLORS.map((c, ci) => html`<option value=${String(ci)}>${c.label}</option>`)}
                </select></label>
              <${ImageField} image=${it.image} imageBase=${imageBase} label="Ảnh (tùy chọn, nên vuông)"
                onChange=${(image: string) => patch(id, { image })} onMsg=${setMsg} onBusy=${setUploading} />
            </div>`}
          </li>`;
        })}
      </ol>
      <div class="row">
        <button type="button" class="primary" disabled=${busy || uploading || !dirty} onClick=${save}>Lưu</button>
        ${dirty && html`<small class="muted">Có thay đổi chưa lưu</small>`}
      </div>
      <p class="muted"><small>${`Đang bật ${on}/${BANNER_SLOTS.length} băng rôn.`}</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
