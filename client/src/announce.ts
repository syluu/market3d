import type { Announcement } from "../../shared/settings.ts";
import { h } from "./modal.ts";
import { slideImageUrl } from "./stageScreen.ts";

/**
 * Box thông báo / quảng cáo góc trên bên phải (admin bật trong Cài đặt): tiêu đề, ảnh, mô tả, nút "Xem chi tiết" mở link.
 * Người chơi thu gọn thành nút 📢 (nhớ theo nội dung trong localStorage: admin đổi nội dung thì box mở lại).
 * Màn hẹp (≤ 560 px) mặc định thu gọn để khỏi che cảnh.
 */

const KEY = "cho3d-announce-closed";

/** Khóa nội dung: đổi tiêu đề / ảnh / mô tả / link → thông báo mới, mở lại cho mọi người. */
export function announceKey(a: Announcement): string {
  const s = JSON.stringify([a.title, a.image, a.description, a.url]);
  let x = 0;
  for (let i = 0; i < s.length; i++) x = (Math.imul(x, 31) + s.charCodeAt(i)) | 0;
  return (x >>> 0).toString(36);
}

export function mountAnnounce(parent: HTMLElement, imageBase: string): { set(a: Announcement): void } {
  const chip = h("button", { type: "button", class: "an-chip", title: "Thông báo", "aria-label": "Mở thông báo" }, "📢");
  const box = h("aside", { class: "an", "aria-label": "Thông báo" });
  const root = h("div", { class: "an-root hidden" }, chip, box);
  parent.append(root);

  let cur: Announcement | null = null;
  const closedKey = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const setClosed = (closed: boolean) => {
    if (!cur) return;
    try { if (closed) localStorage.setItem(KEY, announceKey(cur)); else localStorage.removeItem(KEY); } catch { /* chế độ riêng tư */ }
    layout();
  };
  function layout() {
    const show = !!cur?.enabled;
    root.classList.toggle("hidden", !show);
    if (!show || !cur) return;
    const stored = closedKey();
    const closed = stored === announceKey(cur) || (stored === null && matchMedia("(max-width: 560px)").matches);
    box.classList.toggle("hidden", closed);
    chip.classList.toggle("hidden", !closed);
  }
  chip.addEventListener("click", () => setClosed(false));

  return {
    set(a) {
      const same = cur && JSON.stringify(cur) === JSON.stringify(a);
      cur = a;
      if (!same) {
        box.replaceChildren();
        const img = slideImageUrl(a.image, imageBase);
        const min = h("button", { type: "button", class: "an-min", "aria-label": "Thu gọn thông báo", title: "Thu gọn", onclick: () => setClosed(true) }, "–");
        box.append(h("div", { class: "an-head" }, h("span", { class: "an-title" }, a.title || "Thông báo"), min));
        if (img) {
          const pic = h("img", { src: img, alt: a.title || "Ảnh thông báo", loading: "lazy" });
          box.append(a.url ? h("a", { href: a.url, target: "_blank", rel: "noopener", class: "an-img" }, pic) : h("div", { class: "an-img" }, pic));
        }
        if (a.description) box.append(h("p", { class: "an-desc" }, a.description));
        if (a.url) box.append(h("a", { href: a.url, target: "_blank", rel: "noopener", class: "an-link" }, "Xem chi tiết →"));
      }
      layout();
    },
  };
}
