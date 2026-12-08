import { errMsg, h, openModal } from "../modal.ts";
import { playBeep, playShutter } from "../sfx.ts";
import { photoFileName, photoHint, stampDate } from "./shot.ts";

/**
 * Chụp ảnh trong chợ: nút 📷 cạnh ô chat mở thanh máy ảnh (chế độ Thường / Selfie, hẹn giờ 3 giây, nút chụp).
 * Ảnh là khung hình 3D vẽ lại ở độ phân giải cao (không có các bảng HTML), đóng dấu tên chợ + ngày giờ + người chụp,
 * rồi mở popup xem trước để tải về, chia sẻ (điện thoại) hoặc sao chép.
 */
export interface PhotoDeps {
  /** Vẽ khung hình kế tiếp ở độ phân giải chụp và trả về bản sao (canvas 2D). */
  grab: () => Promise<HTMLCanvasElement>;
  /** Bật / tắt camera selfie. */
  setSelfie: (on: boolean) => void;
  /** Tên chợ (chữ trên cổng) để đóng dấu. */
  title: () => string;
  /** Tên hiển thị của người chụp. */
  who: () => string;
}

const TIMER_KEY = "cho3d-photo-timer";
const COUNTDOWN = 3;

export interface Photo {
  /** Đang mở thanh máy ảnh. */
  readonly open: boolean;
  readonly selfie: boolean;
  toggle: (on?: boolean) => void;
  /** Chụp (phím P): mở thanh nếu chưa mở. */
  shoot: () => void;
}

export function mountPhoto(button: HTMLElement, deps: PhotoDeps): Photo {
  let open = false, selfie = false, busy = false;
  let timer = (() => { try { return localStorage.getItem(TIMER_KEY) === "1"; } catch { return false; } })();

  const modeBtn = (label: string, sel: boolean) =>
    h("button", { type: "button", class: "ph-mode", "aria-pressed": "false", onclick: () => setSelfie(sel) }, label);
  const normalBtn = modeBtn("🧍 Thường", false);
  const selfieBtn = modeBtn("🤳 Selfie", true);
  const timerBtn = h("button", { type: "button", class: "ph-timer", title: "Hẹn giờ 3 giây", onclick: () => setTimer(!timer) }, "⏱ 3s");
  const shutter = h("button", { type: "button", class: "ph-shutter", "aria-label": "Chụp ảnh (P)", title: "Chụp ảnh (P)", onclick: () => shoot() });
  const close = h("button", { type: "button", class: "ph-close", "aria-label": "Đóng máy ảnh", title: "Đóng máy ảnh (Esc)", onclick: () => toggle(false) }, "×");
  const tip = h("div", { class: "ph-tip" });
  const bar = h("div", { class: "ph-bar hidden", role: "toolbar", "aria-label": "Máy ảnh" },
    h("div", { class: "ph-modes" }, normalBtn, selfieBtn), timerBtn, shutter, close, tip);
  const count = h("div", { class: "ph-count hidden", "aria-live": "assertive" });
  const flash = h("div", { class: "ph-flash" });
  document.body.append(bar, count, flash);

  function render() {
    bar.classList.toggle("hidden", !open);
    document.body.classList.toggle("photo-mode", open);
    button.setAttribute("aria-pressed", String(open));
    normalBtn.setAttribute("aria-pressed", String(!selfie));
    selfieBtn.setAttribute("aria-pressed", String(selfie));
    timerBtn.setAttribute("aria-pressed", String(timer));
    const text = selfie
      ? "Kéo để xoay quanh mình · cuộn / chụm để xa gần · bấm 😀 để tạo dáng"
      : "Kéo để chọn góc · ảnh không có các bảng trên màn hình";
    // Hướng dẫn hiện vài giây mỗi khi mở / đổi chế độ rồi mờ đi, không che khung hình.
    const key = `${open}|${text}`;
    if (key !== tipKey) {
      tipKey = key;
      tip.textContent = text;
      tip.classList.remove("faded");
      clearTimeout(tipTimer);
      tipTimer = window.setTimeout(() => tip.classList.add("faded"), 5000);
    }
  }
  let tipTimer = 0, tipKey = "";
  function setSelfie(on: boolean) {
    if (selfie === on) return;
    selfie = on;
    deps.setSelfie(on);
    render();
  }
  function setTimer(on: boolean) {
    timer = on;
    try { localStorage.setItem(TIMER_KEY, on ? "1" : "0"); } catch { /* chế độ riêng tư */ }
    render();
  }
  function toggle(on = !open) {
    if (on === open) return;
    open = on;
    if (!on) setSelfie(false);
    render();
  }

  async function shoot() {
    if (busy) return;
    if (!open) toggle(true);
    busy = true;
    shutter.disabled = true;
    try {
      if (timer) {
        for (let n = COUNTDOWN; n > 0; n--) {
          count.textContent = String(n);
          count.classList.remove("hidden", "pop");
          void count.offsetWidth; // chạy lại hiệu ứng
          count.classList.add("pop");
          playBeep();
          await sleep(1000);
        }
        count.classList.add("hidden");
      }
      const shot = await deps.grab();
      playShutter();
      flash.classList.remove("on");
      void flash.offsetWidth;
      flash.classList.add("on");
      const when = new Date();
      stamp(shot, deps.title(), deps.who(), when);
      const blob = await toBlob(shot, "image/jpeg", 0.92);
      preview(shot, blob, when);
    } catch (e) {
      console.warn("[photo]", e);
      const m = openModal("Không chụp được ảnh");
      m.body.append(h("p", {}, errMsg(e)));
    } finally {
      busy = false;
      shutter.disabled = false;
      count.classList.add("hidden");
    }
  }

  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open && !document.querySelector(".modal-back")) toggle(false);
  });
  button.addEventListener("click", () => toggle());
  render();

  return {
    get open() { return open; },
    get selfie() { return selfie; },
    toggle,
    shoot: () => void shoot(),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Trình duyệt không xuất được ảnh"))), type, q));

/** Đóng dấu: dải mờ dưới đáy, trái là tên chợ + ngày giờ, phải là "📷 người chụp". */
function stamp(c: HTMLCanvasElement, title: string, who: string, when: Date) {
  const g = c.getContext("2d")!;
  const W = c.width, H = c.height;
  const s = Math.max(12, Math.round(Math.min(W, H) * 0.032));
  const pad = Math.round(s * 0.9);
  const band = s * 3.4;
  const grad = g.createLinearGradient(0, H - band, 0, H);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = grad;
  g.fillRect(0, H - band, W, band);
  g.textBaseline = "alphabetic";
  g.shadowColor = "rgba(0,0,0,0.6)";
  g.shadowBlur = s * 0.3;
  g.fillStyle = "#fff";
  g.textAlign = "left";
  g.font = `700 ${s}px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText(title, pad, H - pad - s * 0.95, W * 0.6);
  g.font = `500 ${Math.round(s * 0.7)}px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillText(stampDate(when), pad, H - pad, W * 0.6);
  if (who) {
    g.textAlign = "right";
    g.font = `600 ${Math.round(s * 0.75)}px "Be Vietnam Pro", system-ui, sans-serif`;
    g.fillStyle = "#fff";
    g.fillText(`📷 ${who}`, W - pad, H - pad, W * 0.35);
  }
  g.shadowBlur = 0;
}

/** Popup xem trước: Tải về · Chia sẻ (nếu trình duyệt chia sẻ được file) · Sao chép (nếu được) · Chụp tiếp. */
function preview(shot: HTMLCanvasElement, blob: Blob, when: Date) {
  const name = photoFileName(when);
  const url = URL.createObjectURL(blob);
  const m = openModal("Ảnh vừa chụp");
  m.body.parentElement?.classList.add("modal-photo");
  m.onClose(() => URL.revokeObjectURL(url));
  const msg = h("p", { class: "ph-msg", "aria-live": "polite" });
  const say = (t: string) => { msg.textContent = t; };

  const download = h("a", { class: "ph-dl", href: url, download: name }, "⬇ Tải về");
  const actions = h("div", { class: "ph-actions" }, download);

  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    actions.append(h("button", {
      type: "button", class: "primary",
      onclick: async () => {
        try { await navigator.share({ files: [file], title: "Ảnh trong chợ" }); }
        catch (e) { if ((e as Error).name !== "AbortError") say("Không chia sẻ được: " + errMsg(e)); }
      },
    }, "↗ Chia sẻ"));
  } else download.classList.add("primary");

  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    actions.append(h("button", {
      type: "button",
      onclick: async () => {
        try {
          // Bộ nhớ tạm chỉ nhận PNG; truyền Promise để Safari không mất "cử chỉ người dùng" lúc chờ mã hóa.
          await navigator.clipboard.write([new ClipboardItem({ "image/png": toBlob(shot, "image/png") })]);
          say("Đã sao chép ảnh, dán vào chat (Ctrl+V) để gửi.");
        } catch (e) { say("Không sao chép được: " + errMsg(e)); }
      },
    }, "⧉ Sao chép"));
  }
  actions.append(h("button", { type: "button", onclick: () => m.close() }, "📷 Chụp tiếp"));

  m.body.append(h("img", { class: "ph-img", src: url, alt: "Ảnh chụp trong chợ" }), actions, msg);
  const hint = photoHint(navigator.userAgent, matchMedia("(pointer: coarse)").matches);
  if (hint) m.body.append(h("p", { class: "ph-hint" }, hint));
}

