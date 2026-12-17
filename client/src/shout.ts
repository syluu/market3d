import { shoutUrl, type ShoutMsg } from "../../shared/shout.ts";
import { dismissToast, showToast, type ToastItem } from "./orderToast.ts";
import { playShout } from "./sfx.ts";

/** Tin báo của Ban quản lý chợ → popup. Không đụng DOM (dễ test); title/body hiện bằng textContent nên không cần escape. */
export function shoutToast(m: ShoutMsg): ToastItem {
  const key = "sh" + m.id;
  const url = shoutUrl(m.url);
  return {
    key,
    tone: "shout",
    title: "📣 " + m.title,
    body: m.body ? `${m.body} — Ban quản lý chợ` : "Ban quản lý chợ",
    // Có link hợp lệ: luôn mở tab mới (không rời chợ / trang đấu giá); không có thì chỉ tắt popup.
    open: url ? () => { window.open(url, "_blank", "noopener"); } : () => dismissToast(key),
  };
}

/** Hiện popup + chuông (chuông bị bỏ qua nếu trình duyệt chưa cho phát tiếng). */
export function showShout(m: ShoutMsg): void {
  showToast(shoutToast(m));
  playShout();
}
