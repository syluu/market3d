/**
 * Chữ chạy trên thanh trên cùng: chạy vòng liên tục từ phải sang trái (vd. danh sách người ủng hộ gần nhất).
 * set(text): đổi nội dung từ vòng kế tiếp (không giật giữa chừng); set(text, true): chạy lại ngay từ đầu (có lượt mới).
 * set(null): ẩn. Người dùng bật "giảm chuyển động": hiện đứng yên (cắt bớt bằng "…").
 */
/** px mỗi giây. */
const SPEED = 70;

export interface Ticker { set(text: string | null, restart?: boolean): void }

export function mountTicker(host: HTMLElement): Ticker {
  const el = document.createElement("span");
  el.className = "ticker-text";
  host.append(el);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let current: string | null = null, pending: string | null = null, anim: Animation | null = null;

  /** Một vòng: từ mép phải tới khi chữ ra hết mép trái; xong thì vòng tiếp (nội dung mới nếu có). */
  function run() {
    anim?.cancel();
    anim = null;
    // body.has-ticker: màn hẹp đẩy các bảng phía dưới xuống nhường chỗ cho dải chữ chạy.
    document.body.classList.toggle("has-ticker", current !== null);
    if (current === null) { host.classList.add("hidden"); return; }
    host.classList.remove("hidden");
    el.textContent = current;
    host.classList.toggle("static", reduce.matches);
    if (reduce.matches) { el.style.transform = "none"; return; }
    const from = host.clientWidth, to = -el.offsetWidth;
    const a = el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
      { duration: Math.max(4000, ((from - to) / SPEED) * 1000), easing: "linear" });
    anim = a;
    a.finished.then(() => {
      if (anim !== a) return; // đã bị chạy lại / dừng
      if (pending !== null) { current = pending; pending = null; }
      run();
    }, () => {});
  }

  return {
    set(text, restart = false) {
      if (text === null) { current = pending = null; run(); return; }
      if (current === null || restart) { current = text; pending = null; run(); return; }
      if (text !== current) pending = text;
    },
  };
}
