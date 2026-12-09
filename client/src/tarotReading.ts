import { h } from "./modal.ts";
import { lockUi } from "./uiLock.ts";
import { FAN_SIZE, PICK, POSITIONS, TOPICS, dealFan, readingFor, type TarotCard, type TopicId } from "./tarotDeck.ts";
import "./tarot.css";

/**
 * Bảng xem bài trong lều Tarot (tarotTent.ts mở khi khách đứng vào chỗ trước bàn). Bảng nằm một bên màn hình
 * (điện thoại: nửa dưới), không che nền: vẫn thấy thầy Tarot và quả cầu pha lê trong cảnh 3D.
 *
 * Các bước: chọn chủ đề → xào bài → chọn 3 lá trong FAN_SIZE lá úp → lật lần lượt Quá khứ / Hiện tại / Tương lai
 * kèm lời giải → lời dặn. Chỉ chạy ở máy mình, không gửi gì lên server. Mở thì khóa phím di chuyển (lockUi).
 */

export interface TarotReading {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
}

const SHUFFLE_MS = 1300;
const FLIP_GAP_MS = 750;

function cardEl(c: TarotCard | null): HTMLElement {
  const front = c
    ? h("div", { class: "tc-front", style: `--c1:${c.hue[0]};--c2:${c.hue[1]}` },
      h("span", { class: "tc-num" }, c.roman),
      h("span", { class: "tc-glyph", "aria-hidden": "true" }, c.glyph),
      h("span", { class: "tc-name" }, c.vi))
    : h("div", { class: "tc-front" });
  return h("div", { class: "tc" }, h("div", { class: "tc-in" }, h("div", { class: "tc-back" }), front));
}

export function createTarotReading(onClosed: () => void = () => {}): TarotReading {
  const say = h("p", { class: "tr-say" });
  const topics = h("div", { class: "tr-topics" });
  const stack = h("div", { class: "tr-stack hidden" }, cardEl(null), cardEl(null), cardEl(null));
  const fan = h("div", { class: "tr-fan hidden" });
  const slots = h("div", { class: "tr-slots hidden" });
  const lines = h("div", { class: "tr-lines" });
  const advice = h("p", { class: "tr-advice hidden" });
  const again = h("button", { type: "button", class: "tr-btn" }, "🔄 Xem lần nữa");
  const thanks = h("button", { type: "button", class: "tr-btn primary" }, "🙏 Cảm ơn thầy");
  const actions = h("div", { class: "tr-actions hidden" }, again, thanks);
  const x = h("button", { type: "button", class: "tr-x", "aria-label": "Đóng" }, "×");
  const root = h("section", { class: "tarot-root hidden", role: "dialog", "aria-label": "Xem bói Tarot" },
    h("header", { class: "tr-head" }, h("h2", {}, "🔮 Lều Tarot"), x),
    h("div", { class: "tr-teller" }, h("span", { class: "tr-face", "aria-hidden": "true" }, "🧙"), say),
    topics, stack, fan, slots, lines, advice, actions,
    h("p", { class: "tr-foot" }, "✨ Chỉ để giải trí. Chúc bạn một ngày vui ở chợ!"));
  document.body.append(root);

  let open = false;
  let unlock: (() => void) | null = null;
  let topic: TopicId = "general";
  let deal: TarotCard[] = [];
  let picked: TarotCard[] = [];
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
  const clearTimers = () => { for (const t of timers.splice(0)) clearTimeout(t); };
  const show = (el: HTMLElement, on: boolean) => el.classList.toggle("hidden", !on);

  for (const t of TOPICS) {
    const b = h("button", { type: "button", class: "tr-chip" }, `${t.icon} ${t.label}`);
    b.addEventListener("click", () => { topic = t.id; shuffle(); });
    topics.append(b);
  }

  function stepTopic() {
    clearTimers();
    picked = [];
    say.textContent = "Chào bạn, mời ngồi. Hôm nay bạn muốn hỏi về điều gì?";
    for (const el of [stack, fan, slots, advice, actions]) show(el, false);
    lines.replaceChildren();
    show(topics, true);
  }

  function shuffle() {
    show(topics, false);
    show(stack, true);
    stack.classList.remove("go");
    void stack.offsetWidth; // chạy lại hoạt ảnh xào bài
    stack.classList.add("go");
    const label = TOPICS.find((t) => t.id === topic)!.label.toLowerCase();
    say.textContent = `Hãy hít thở thật sâu và nghĩ về chuyện ${label} của bạn…`;
    deal = dealFan();
    later(stepPick, SHUFFLE_MS);
  }

  function stepPick() {
    show(stack, false);
    slots.replaceChildren(...POSITIONS.map((p) => h("div", { class: "tr-slot" }, h("span", { class: "tr-slot-label" }, p.label))));
    fan.replaceChildren(...deal.map((c, i) => {
      const el = cardEl(c);
      el.classList.add("pick");
      el.style.setProperty("--i", String(i - (FAN_SIZE - 1) / 2));
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.setAttribute("aria-label", `Lá bài úp số ${i + 1}`);
      const choose = () => pick(c, el);
      el.addEventListener("click", choose);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
      return el;
    }));
    show(slots, true);
    show(fan, true);
    sayPick();
  }

  const sayPick = () => { say.textContent = `Chọn ${PICK} lá theo trực giác của bạn (${picked.length}/${PICK}).`; };

  function pick(c: TarotCard, el: HTMLElement) {
    if (picked.length >= PICK || el.classList.contains("taken")) return;
    el.classList.add("taken");
    const slot = slots.children[picked.length] as HTMLElement;
    picked.push(c);
    slot.append(cardEl(c));
    sayPick();
    if (picked.length === PICK) later(reveal, 450);
  }

  function reveal() {
    show(fan, false);
    say.textContent = "Để thầy xem nào…";
    const r = readingFor(picked, topic);
    r.lines.forEach((l, i) => {
      later(() => {
        (slots.children[i] as HTMLElement).querySelector(".tc")?.classList.add("up");
        lines.append(h("div", { class: "tr-line" },
          h("b", {}, `${l.position} · ${l.card.vi}`), h("span", { class: "tr-key" }, l.card.key),
          h("p", {}, l.text)));
        lines.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }, 300 + i * FLIP_GAP_MS);
    });
    later(() => {
      say.textContent = "Bài đã nói xong. Thầy dặn bạn một câu:";
      advice.textContent = `“${r.advice}”`;
      show(advice, true);
      show(actions, true);
      actions.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 300 + PICK * FLIP_GAP_MS);
  }

  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };

  function close() {
    if (!open) return;
    open = false;
    clearTimers();
    show(root, false);
    document.body.classList.remove("tarot-on");
    removeEventListener("keydown", onKey, true);
    unlock?.();
    unlock = null;
    onClosed();
  }

  x.addEventListener("click", close);
  thanks.addEventListener("click", close);
  again.addEventListener("click", stepTopic);

  return {
    get isOpen() { return open; },
    open() {
      if (open) return;
      open = true;
      unlock = lockUi();
      stepTopic();
      show(root, true);
      document.body.classList.add("tarot-on");
      addEventListener("keydown", onKey, true);
      (topics.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
    },
    close,
  };
}
