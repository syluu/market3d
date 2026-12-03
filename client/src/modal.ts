import { lockUi } from "./uiLock.ts";

type Child = Node | string | null | undefined | false;

/** Tạo phần tử DOM. Chữ được thêm bằng text node, không có innerHTML nên an toàn với dữ liệu người dùng. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Record<string, unknown> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Chép chữ vào clipboard. navigator.clipboard không có (trang http, webview Zalo / Facebook) hoặc bị từ chối thì thử cách cũ
 * (ô chữ tạm + execCommand). Trả false nếu cả hai đều không được — nơi gọi báo người dùng tự chọn và chép.
 */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return true; }
  } catch { /* thử cách cũ bên dưới */ }
  const ta = document.createElement("textarea");
  ta.value = value;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.append(ta);
  try {
    ta.select();
    ta.setSelectionRange(0, value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

export interface Modal {
  body: HTMLElement;
  close: () => void;
  /** Đăng ký việc dọn dẹp khi modal đóng (dừng timer, bỏ listener…) */
  onClose: (fn: () => void) => void;
}

let current: Modal | null = null;

export interface ModalOptions {
  /** false: chạm nền KHÔNG đóng (màn thanh toán / QR — lỡ chạm ra ngoài là mất màn chuyển khoản). Esc và × vẫn đóng. */
  closeOnBackdrop?: boolean;
}

/** Mở modal (đóng modal đang mở nếu có). Đóng bằng Esc, click nền (trừ khi closeOnBackdrop: false) hoặc nút ×.
 *  Khóa phím di chuyển khi đang mở. */
export function openModal(title: string, opts: ModalOptions = {}): Modal {
  current?.close();
  const unlock = lockUi();
  const closers: (() => void)[] = [];
  const body = h("div", { class: "modal-body" });
  const x = h("button", { type: "button", class: "modal-x", "aria-label": "Đóng" }, "×");
  const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "modal-head" }, h("h2", {}, title), x), body);
  const back = h("div", { class: "modal-back" }, box);
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") m.close(); };
  const m: Modal = {
    body,
    close: () => {
      if (current !== m) return;
      current = null;
      back.remove();
      removeEventListener("keydown", onKey);
      unlock();
      for (const fn of closers) fn();
    },
    onClose: (fn) => { closers.push(fn); },
  };
  x.addEventListener("click", () => m.close());
  if (opts.closeOnBackdrop !== false) back.addEventListener("click", (e) => { if (e.target === back) m.close(); });
  addEventListener("keydown", onKey);
  document.body.append(back);
  current = m;
  x.focus();
  return m;
}
