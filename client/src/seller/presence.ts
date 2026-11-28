import { SELLER_PING_MS } from "../../../shared/config.ts";
import { api } from "../api.ts";

/** Phần dùng tới của document (test truyền vật giả). */
export interface VisibilityDoc {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", fn: () => void): void;
  removeEventListener(type: "visibilitychange", fn: () => void): void;
}

/** Hai lần ping cách nhau ít nhất chừng này (ms), kể cả khi người bán chuyển tab qua lại liên tục. */
export const PING_MIN_GAP_MS = 10_000;

/**
 * Trang /seller đang mở và đang hiện → báo server mỗi SELLER_PING_MS (người trong chợ thấy "Tên · Chủ sạp",
 * không có "(vắng)"). Tab bị ẩn thì thôi ping (server tự hết hạn sau SELLER_ONLINE_TTL_MS); hiện lại thì ping ngay.
 * Lỗi mạng/401 bỏ qua. Trả về hàm dừng.
 */
export function startPresencePing(opts: {
  send?: () => Promise<unknown>;
  doc?: VisibilityDoc;
  now?: () => number;
  every?: number;
} = {}): () => void {
  const send = opts.send ?? (() => api("/api/seller/presence", { method: "POST" }));
  const doc = opts.doc ?? document;
  const now = opts.now ?? Date.now;
  let last = -Infinity;
  const tick = () => {
    if (doc.visibilityState !== "visible" || now() - last < PING_MIN_GAP_MS) return;
    last = now();
    send().catch(() => { /* thử lại ở nhịp sau */ });
  };
  tick();
  const timer = setInterval(tick, opts.every ?? SELLER_PING_MS);
  doc.addEventListener("visibilitychange", tick);
  return () => { clearInterval(timer); doc.removeEventListener("visibilitychange", tick); };
}
