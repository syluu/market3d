import { useEffect, useState } from "preact/hooks";
import { html } from "../admin/html.ts";
import { thumbPath } from "../../../shared/seller.ts";

/**
 * Xem ảnh phóng to (vừa khung, không cắt). Hiện bản 400 px ngay rồi đổi sang bản gốc 1600 px khi tải xong.
 * ‹ › hoặc phím mũi tên để chuyển ảnh, Esc / bấm nền / × để đóng.
 */
export function Lightbox(p: { imageBase: string; paths: string[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(p.start);
  const [loaded, setLoaded] = useState<string | null>(null);
  const n = p.paths.length;
  const path = p.paths[Math.min(i, n - 1)];
  const go = (d: number) => setI((x) => (x + d + n) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") p.onClose();
      else if (e.key === "ArrowLeft" && n > 1) go(-1);
      else if (e.key === "ArrowRight" && n > 1) go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n, p.onClose]);

  useEffect(() => {
    if (!path) return;
    const pre = new Image();
    pre.onload = () => setLoaded(path);
    pre.src = p.imageBase + path;
    return () => { pre.onload = null; };
  }, [path, p.imageBase]);

  if (!path) return null;
  const src = p.imageBase + (loaded === path ? path : thumbPath(path));
  return html`
    <div class="lightbox" role="dialog" aria-label="Ảnh phóng to" onClick=${(e: Event) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <img src=${src} alt="" />
      <button type="button" class="lb-close" aria-label="Đóng" onClick=${p.onClose}>×</button>
      ${n > 1 && html`
        <button type="button" class="lb-prev" aria-label="Ảnh trước" onClick=${() => go(-1)}>‹</button>
        <button type="button" class="lb-next" aria-label="Ảnh sau" onClick=${() => go(1)}>›</button>
        <span class="lb-count">${(i % n) + 1}/${n}</span>`}
    </div>`;
}
