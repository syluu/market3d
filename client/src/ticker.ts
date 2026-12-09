/**
 * Chữ chạy trên thanh trên cùng: chạy vòng liên tục từ phải sang trái (vd. danh sách người ủng hộ gần nhất).
 * set(text): đổi nội dung từ vòng kế tiếp (không giật giữa chừng); set(text, true): chạy lại ngay từ đầu (có lượt mới).
 * set(null): ẩn. Người dùng bật "giảm chuyển động": hiện đứng yên (cắt bớt bằng "…").
 * alert(text, onClick): lời nhắc ưu tiên (vd. sự kiện sắp bắt đầu) chen ngay vào, chạy ALERT_LOOPS vòng (đứng yên: ALERT_STATIC_MS)
 * rồi trả lại nội dung thường; trong lúc đó bấm vào dải chữ thì gọi onClick (vd. đi tới chỗ diễn ra).
 */
/** px mỗi giây. */
const SPEED = 70;
const ALERT_LOOPS = 2;
const ALERT_STATIC_MS = 15_000;

export interface Ticker {
  set(text: string | null, restart?: boolean): void;
  alert(text: string, onClick?: () => void): void;
}

interface Alert { text: string; onClick?: () => void; loops: number }

export function mountTicker(host: HTMLElement): Ticker {
  const el = document.createElement("span");
  el.className = "ticker-text";
  host.append(el);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let current: string | null = null, pending: string | null = null, anim: Animation | null = null;
  let alert: Alert | null = null, alertTimer = 0;

  host.addEventListener("click", () => alert?.onClick?.());

  /** Hết lời nhắc: quay về nội dung thường (lấy luôn nội dung mới nếu có). */
  function endAlert() {
    alert = null;
    clearTimeout(alertTimer);
    if (pending !== null) { current = pending; pending = null; }
    run();
  }

  /** Một vòng: từ mép phải tới khi chữ ra hết mép trái; xong thì vòng tiếp (nội dung mới nếu có). */
  function run() {
    anim?.cancel();
    anim = null;
    const text = alert ? alert.text : current;
    // body.has-ticker: màn hẹp đẩy các bảng phía dưới xuống nhường chỗ cho dải chữ chạy.
    document.body.classList.toggle("has-ticker", text !== null);
    host.classList.toggle("alert", !!alert);
    host.classList.toggle("clickable", !!alert?.onClick);
    if (text === null) { host.classList.add("hidden"); return; }
    host.classList.remove("hidden");
    el.textContent = text;
    host.classList.toggle("static", reduce.matches);
    if (reduce.matches) {
      el.style.transform = "none";
      if (alert) { const a = alert; clearTimeout(alertTimer); alertTimer = window.setTimeout(() => { if (alert === a) endAlert(); }, ALERT_STATIC_MS); }
      return;
    }
    const from = host.clientWidth, to = -el.offsetWidth;
    const a = el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
      { duration: Math.max(4000, ((from - to) / SPEED) * 1000), easing: "linear" });
    anim = a;
    a.finished.then(() => {
      if (anim !== a) return; // đã bị chạy lại / dừng
      if (alert) { if (--alert.loops <= 0) { endAlert(); return; } }
      else if (pending !== null) { current = pending; pending = null; }
      run();
    }, () => {});
  }

  return {
    set(text, restart = false) {
      if (text === null) { current = pending = null; if (!alert) run(); return; }
      if (current === null || restart) {
        current = text; pending = null;
        if (!alert) run();
        return;
      }
      if (text !== current) pending = text;
    },
    alert(text, onClick) {
      alert = { text, onClick, loops: ALERT_LOOPS };
      run();
    },
  };
}
