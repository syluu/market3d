import type { Announcement, Announcements } from "../../shared/settings.ts";
import { h } from "./modal.ts";
import { slideImageUrl } from "./stageScreen.ts";

/**
 * Box thông báo / quảng cáo góc trên bên phải (admin quản lý ở tab "Thông báo"): chạy vòng qua các thông báo đang hiện,
 * mỗi cái `seconds` giây; chấm tròn / nút ‹ › để chuyển tay; rê chuột vào box thì dừng chuyển.
 * Người chơi thu gọn thành nút 📢 (nhớ theo nội dung trong localStorage: admin đổi nội dung thì box mở lại).
 * Màn hẹp (≤ 560 px) mặc định thu gọn để khỏi che cảnh.
 */

const KEY = "cho3d-announce-closed";

/** Các thông báo đang hiện (bỏ cái ẩn / trống). */
export function visibleAnnouncements(a: Announcements): Announcement[] {
  return a.items.filter((it) => it.enabled && (it.title || it.image));
}

/** Khóa nội dung: đổi / thêm / bớt thông báo đang hiện → nội dung mới, box mở lại cho mọi người. */
export function announceKey(items: Announcement[]): string {
  const s = JSON.stringify(items.map((a) => [a.title, a.image, a.description, a.url]));
  let x = 0;
  for (let i = 0; i < s.length; i++) x = (Math.imul(x, 31) + s.charCodeAt(i)) | 0;
  return (x >>> 0).toString(36);
}

export function mountAnnounce(parent: HTMLElement, imageBase: string): { set(a: Announcements): void } {
  const chip = h("button", { type: "button", class: "an-chip", title: "Thông báo", "aria-label": "Mở thông báo" }, "📢");
  const box = h("aside", { class: "an", "aria-label": "Thông báo", "aria-live": "polite" });
  const root = h("div", { class: "an-root hidden" }, chip, box);
  parent.append(root);

  let items: Announcement[] = [];
  let seconds = 8;
  let index = 0;
  let json = "";
  let timer = 0;
  let paused = false;

  const closedKey = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const isClosed = () => {
    const stored = closedKey();
    return stored === announceKey(items) || (stored === null && matchMedia("(max-width: 560px)").matches);
  };
  const setClosed = (closed: boolean) => {
    try { if (closed) localStorage.setItem(KEY, announceKey(items)); else localStorage.setItem(KEY, ""); } catch { /* chế độ riêng tư */ }
    layout();
  };
  chip.addEventListener("click", () => setClosed(false));
  box.addEventListener("pointerenter", () => { paused = true; });
  box.addEventListener("pointerleave", () => { paused = false; });

  function schedule() {
    clearInterval(timer);
    if (items.length > 1) {
      timer = window.setInterval(() => {
        if (paused || document.hidden || box.classList.contains("hidden")) return;
        go(index + 1);
      }, seconds * 1000);
    }
  }
  function go(i: number) {
    index = ((i % items.length) + items.length) % items.length;
    render();
  }
  /** Bấm chuyển tay: đếm lại từ đầu để thông báo vừa chọn không bị chuyển ngay. */
  const pick = (i: number) => { go(i); schedule(); };

  function render() {
    box.replaceChildren();
    const a = items[index];
    if (!a) return;
    const n = items.length;
    const min = h("button", { type: "button", class: "an-min", "aria-label": "Thu gọn thông báo", title: "Thu gọn", onclick: () => setClosed(true) }, "–");
    box.append(h("div", { class: "an-head" }, h("span", { class: "an-title" }, a.title || "Thông báo"), min));
    const img = slideImageUrl(a.image, imageBase);
    if (img) {
      const pic = h("img", { src: img, alt: a.title || "Ảnh thông báo" });
      box.append(a.url ? h("a", { href: a.url, target: "_blank", rel: "noopener", class: "an-img" }, pic) : h("div", { class: "an-img" }, pic));
    }
    if (a.description) box.append(h("p", { class: "an-desc" }, a.description));
    const foot = h("div", { class: "an-foot" });
    foot.append(a.url ? h("a", { href: a.url, target: "_blank", rel: "noopener", class: "an-link" }, "Xem chi tiết →") : h("span"));
    if (n > 1) {
      const nav = h("div", { class: "an-nav" },
        h("button", { type: "button", class: "an-arrow", "aria-label": "Thông báo trước", onclick: () => pick(index - 1) }, "‹"));
      items.forEach((_, i) => nav.append(h("button", {
        type: "button", class: "an-dot" + (i === index ? " on" : ""), "aria-label": `Thông báo ${i + 1}/${n}`, onclick: () => pick(i),
      })));
      nav.append(h("button", { type: "button", class: "an-arrow", "aria-label": "Thông báo sau", onclick: () => pick(index + 1) }, "›"));
      foot.append(nav);
    }
    box.append(foot);
  }

  function layout() {
    const show = items.length > 0;
    root.classList.toggle("hidden", !show);
    if (!show) return;
    const closed = isClosed();
    box.classList.toggle("hidden", closed);
    chip.classList.toggle("hidden", !closed);
  }

  return {
    set(a) {
      const next = visibleAnnouncements(a);
      const nextJson = JSON.stringify([next, a.seconds]);
      if (nextJson === json) return;
      json = nextJson;
      const curId = items[index]?.id;
      items = next;
      seconds = a.seconds;
      // Admin sửa nội dung: giữ thông báo đang xem nếu nó còn.
      index = Math.max(0, items.findIndex((it) => it.id === curId));
      render();
      layout();
      schedule();
    },
  };
}
