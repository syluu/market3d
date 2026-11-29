import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html } from "./html.ts";
import { uploadStageImage } from "../ui/upload.ts";

/** URL ảnh để xem trước: ảnh đã upload (`stage/…`) ghép imageBase, link http(s) giữ nguyên. Dùng ảnh gốc (QR cần rõ nét). */
export const previewUrl = (image: string, imageBase: string) => (!image ? "" : /^https?:\/\//i.test(image) ? image : imageBase + image);

/** Ô ảnh: xem trước + nút tải ảnh lên (luồng ảnh slide sân khấu, `stage/{uuid}.webp`) + nút bỏ ảnh. */
export function ImageField(p: {
  image: string; imageBase: string; label: string; onChange: (path: string) => void; onMsg: (m: { text: string; ok: boolean } | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [pct, setPct] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const url = previewUrl(p.image, p.imageBase);
  useEffect(() => setBroken(false), [url]);
  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setPct(0); p.onBusy(true); p.onMsg(null);
    try {
      const path = await uploadStageImage(file, (f) => setPct(Math.round(f * 100)));
      p.onChange(path);
      p.onMsg({ text: "Đã tải ảnh lên — bấm Lưu để dùng", ok: true });
    } catch (er) { p.onMsg({ text: `Không tải được ảnh: ${errMsg(er)}`, ok: false }); }
    setPct(null); p.onBusy(false);
  };
  const name = p.label.toLowerCase();
  return html`
    <div class="row wrap">
      ${url && !broken
        ? html`<a href=${url} target="_blank" rel="noopener" title="Mở ảnh gốc">
            <img src=${url} alt=${p.label} class="setting-img" onError=${() => setBroken(true)} /></a>`
        : html`<span class="muted">${url ? "Không tải được ảnh xem trước" : `Chưa có ${name}`}</span>`}
      <input ref=${fileRef} type="file" accept="image/*" hidden onChange=${pick} />
      <button type="button" disabled=${pct !== null} onClick=${() => fileRef.current?.click()}>
        ${pct !== null ? `Đang tải… ${pct}%` : url ? `Đổi ${name}` : `Tải ${name} lên`}</button>
      ${url && pct === null && html`<button type="button" onClick=${() => p.onChange("")}>Bỏ ảnh</button>`}
    </div>`;
}
