/**
 * Chữ chạy trên thanh trên cùng (lời cảm ơn người ủng hộ…): chạy từ phải sang trái, mỗi câu 2 lượt rồi tới câu kế trong
 * hàng đợi; hết câu thì ẩn. Màn hẹp: trong lúc chạy chiếm chỗ của tên chợ (topbar có class "ticking").
 * Người dùng bật "giảm chuyển động": hiện đứng yên 8 giây thay vì chạy.
 */
const PASSES = 2;
/** px mỗi giây. */
const SPEED = 75;
const QUEUE_MAX = 10;

export function mountTicker(host: HTMLElement, bar: HTMLElement): (text: string) => void {
  const text = document.createElement("span");
  text.className = "ticker-text";
  host.append(text);
  const queue: string[] = [];
  let running = false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  async function next() {
    const t = queue.shift();
    if (t === undefined) { running = false; host.classList.add("hidden"); bar.classList.remove("ticking"); return; }
    running = true;
    host.classList.remove("hidden");
    bar.classList.add("ticking");
    text.textContent = t;
    if (reduce.matches) {
      text.style.transform = "none";
      await new Promise((r) => setTimeout(r, 8000));
    } else {
      const from = host.clientWidth, to = -text.offsetWidth;
      const anim = text.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
        { duration: ((from - to) / SPEED) * 1000, iterations: PASSES, easing: "linear" });
      await anim.finished.catch(() => {});
    }
    void next();
  }

  return (t: string) => {
    if (queue.length >= QUEUE_MAX) queue.shift(); // dồn quá nhiều: bỏ câu cũ nhất
    queue.push(t);
    if (!running) void next();
  };
}
