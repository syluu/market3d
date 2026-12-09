import { h } from "./modal.ts";
import { lockUi } from "./uiLock.ts";
import { FAN_SIZE, PICK, POSITIONS, TOPICS, dealFan, readingFor, type TarotCard, type TopicId } from "../../shared/tarotDeck.ts";
import { TAROT_QUESTION_MAX, type TarotAiReply, type TarotAiRequest, type TarotQuotaView } from "../../shared/tarotAi.ts";
import "./tarot.css";

/**
 * Bảng xem bài trong lều Tarot (tarotTent.ts mở khi khách đứng vào chỗ trước bàn). Bảng nằm một bên màn hình
 * (điện thoại: nửa dưới), không che nền: vẫn thấy thầy Tarot và quả cầu pha lê trong cảnh 3D.
 *
 * Các bước: chọn chủ đề → xào bài → chọn 3 lá trong FAN_SIZE lá úp → lật lần lượt Quá khứ / Hiện tại / Tương lai
 * kèm lời giải → lời dặn. Mở thì khóa phím di chuyển (lockUi).
 *
 * Thầy Tarot AI (admin bật trong Cài đặt): chọn chủ đề xong thì khách gõ câu hỏi (không bắt buộc); chọn đủ 3 lá thì gửi
 * chủ đề + câu hỏi + 3 lá lên server (POST /api/tarot/reading), lật bài trong lúc chờ, AI trả lời thì điền lời giải.
 * AI tắt / lỗi / hết lượt → lời giải cố định trong tarotDeck.ts như khi không có AI.
 */

/** Thầy Tarot AI: bật không (cài đặt của chợ) và hàm gọi server. */
export interface TarotAi {
  enabled(): boolean;
  /** Lời giải + số lượt còn lại hôm nay. */
  read(req: TarotAiRequest, signal: AbortSignal): Promise<TarotAiReply & { left?: number }>;
  /** Hôm nay còn bao nhiêu lượt (admin đặt giới hạn trong Cài đặt). */
  quota(): Promise<TarotQuotaView>;
}

const AI_TIMEOUT_MS = 30_000;
const PLACEHOLDERS: Record<TopicId, string> = {
  general: "VD: Dạo này mình nên tập trung vào điều gì?",
  love: "VD: Mình và người ấy có hợp nhau không?",
  work: "VD: Có nên nhận dự án mới tháng sau không?",
  money: "VD: Năm nay mình có tiết kiệm được để đi du lịch không?",
};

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

export function createTarotReading(onClosed: () => void = () => {}, ai: TarotAi | null = null): TarotReading {
  const say = h("p", { class: "tr-say" });
  const topics = h("div", { class: "tr-topics" });
  const qInput = h("textarea", { class: "tr-q-input", rows: "2", maxlength: String(TAROT_QUESTION_MAX), "aria-label": "Câu hỏi cho thầy" }) as HTMLTextAreaElement;
  const qCount = h("span", { class: "tr-q-count" });
  const qGo = h("button", { type: "submit", class: "tr-btn primary" }, "🔮 Xào bài");
  const qBack = h("button", { type: "button", class: "tr-btn" }, "← Chủ đề khác");
  const ask = h("form", { class: "tr-ask hidden" }, qInput,
    h("div", { class: "tr-q-meta" }, h("small", { class: "tr-q-left" }), qCount),
    h("div", { class: "tr-actions" }, qBack, qGo)) as HTMLFormElement;
  const asked = h("p", { class: "tr-asked hidden" });
  const aiNote = h("p", { class: "tr-ai-note hidden" });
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
    topics, ask, asked, stack, fan, slots, lines, advice, aiNote, actions,
    h("p", { class: "tr-foot" }, "✨ Chỉ để giải trí. Chúc bạn một ngày vui ở chợ!"));
  document.body.append(root);

  let open = false;
  let unlock: (() => void) | null = null;
  let topic: TopicId = "general";
  let deal: TarotCard[] = [];
  let picked: TarotCard[] = [];
  let question = "";
  /** Lượt AI còn lại hôm nay (null = chưa biết: chưa tải xong / lỗi, cứ cho hỏi, server tự chặn). */
  let quota: TarotQuotaView | null = null;
  const refreshQuota = () => {
    if (!ai?.enabled()) return;
    ai.quota().then((q) => { quota = q; }, () => { quota = null; });
  };
  const aiLeft = () => !!ai?.enabled() && (quota === null || quota.left > 0);
  /** Lượt AI đang chờ (null = không dùng AI lượt này). */
  let aiCall: { ctl: AbortController; reply: Promise<TarotAiReply & { left?: number }> } | null = null;
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
  const clearTimers = () => { for (const t of timers.splice(0)) clearTimeout(t); };
  const show = (el: HTMLElement, on: boolean) => el.classList.toggle("hidden", !on);

  for (const t of TOPICS) {
    const b = h("button", { type: "button", class: "tr-chip" }, `${t.icon} ${t.label}`);
    b.addEventListener("click", () => {
      topic = t.id;
      if (aiLeft()) { stepAsk(); return; }
      question = "";
      outOfTurns = !!ai?.enabled();
      shuffle();
    });
    topics.append(b);
  }
  const countQ = () => { qCount.textContent = `${[...qInput.value].length}/${TAROT_QUESTION_MAX}`; };
  qInput.addEventListener("input", countQ);
  // Enter = xào bài (Shift+Enter xuống dòng); phím gõ không lọt xuống điều khiển nhân vật.
  qInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask.requestSubmit(); }
  });
  ask.addEventListener("submit", (e) => { e.preventDefault(); question = qInput.value.replace(/\s+/g, " ").trim(); shuffle(); });
  qBack.addEventListener("click", stepTopic);

  function stepAsk() {
    show(topics, false);
    const label = TOPICS.find((t) => t.id === topic)!.label.toLowerCase();
    say.textContent = `Chuyện ${label} à. Bạn muốn hỏi thầy điều gì? Hỏi càng cụ thể, thầy giải càng sát.`;
    qInput.placeholder = PLACEHOLDERS[topic];
    ask.querySelector(".tr-q-left")!.textContent = quota
      ? `Không bắt buộc · hôm nay bạn còn ${quota.left}/${quota.perUser} lượt hỏi thầy AI`
      : "Không bắt buộc. Thầy AI giải bài theo câu hỏi của bạn.";
    countQ();
    show(ask, true);
    qInput.focus({ preventScroll: true });
  }

  function cancelAi() { aiCall?.ctl.abort(); aiCall = null; }
  /** Lượt này hết lượt AI: giải theo sách (báo một lần lúc xào bài). */
  let outOfTurns = false;

  function stepTopic() {
    clearTimers();
    cancelAi();
    outOfTurns = false;
    picked = [];
    say.textContent = "Chào bạn, mời ngồi. Hôm nay bạn muốn hỏi về điều gì?";
    for (const el of [ask, asked, stack, fan, slots, advice, aiNote, actions]) show(el, false);
    lines.replaceChildren();
    show(topics, true);
  }

  function shuffle() {
    show(topics, false);
    show(ask, false);
    asked.textContent = question ? `❓ ${question}` : "";
    show(asked, !!question);
    show(stack, true);
    stack.classList.remove("go");
    void stack.offsetWidth; // chạy lại hoạt ảnh xào bài
    stack.classList.add("go");
    const label = TOPICS.find((t) => t.id === topic)!.label.toLowerCase();
    say.textContent = question ? "Hãy hít thở thật sâu và giữ câu hỏi trong đầu…"
      : outOfTurns ? `Hôm nay bạn đã hết lượt hỏi thầy AI, thầy giải theo sách nhé. Hãy hít thở sâu và nghĩ về chuyện ${label} của bạn…`
      : `Hãy hít thở thật sâu và nghĩ về chuyện ${label} của bạn…`;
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
    if (picked.length === PICK) { startAi(); later(reveal, 450); }
  }

  /** Đủ 3 lá: gửi lên thầy AI ngay (lật bài trong lúc chờ). */
  function startAi() {
    cancelAi();
    if (!ai || !aiLeft() || outOfTurns) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), AI_TIMEOUT_MS);
    const reply = ai.read({ topic, question, cards: picked.map((c) => c.n) }, ctl.signal);
    reply.then(() => clearTimeout(timer), () => clearTimeout(timer));
    aiCall = { ctl, reply };
  }

  function reveal() {
    show(fan, false);
    const r = readingFor(picked, topic);
    const call = aiCall;
    say.textContent = call ? "Thầy đang chiêm nghiệm câu hỏi của bạn…" : "Để thầy xem nào…";
    const texts: HTMLParagraphElement[] = [];
    r.lines.forEach((l, i) => {
      later(() => {
        (slots.children[i] as HTMLElement).querySelector(".tc")?.classList.add("up");
        const p = h("p", call ? { class: "tr-wait" } : {}, call ? "" : l.text) as HTMLParagraphElement;
        texts[i] = p;
        lines.append(h("div", { class: "tr-line" }, h("b", {}, `${l.position} · ${l.card.vi}`), h("span", { class: "tr-key" }, l.card.key), p));
        lines.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }, 300 + i * FLIP_GAP_MS);
    });
    const finish = (adv: string) => {
      say.textContent = "Bài đã nói xong. Thầy dặn bạn một câu:";
      advice.textContent = `“${adv}”`;
      show(advice, true);
      show(actions, true);
      actions.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    const flipped = 300 + PICK * FLIP_GAP_MS;
    if (!call) { later(() => finish(r.advice), flipped); return; }
    // Chờ cả lật xong lẫn AI trả lời; lời giải cố định nếu AI lỗi.
    const flipsDone = new Promise<void>((ok) => later(ok, flipped));
    void Promise.all([call.reply.then((x) => ({ ok: true as const, x }), (e: unknown) => ({ ok: false as const, e })), flipsDone]).then(([res]) => {
      if (aiCall !== call || !open) return; // đã đóng / xem lần nữa
      aiCall = null;
      const out = res.ok ? res.x : { lines: r.lines.map((l) => l.text), advice: r.advice };
      if (res.ok && typeof res.x.left === "number" && quota) quota = { ...quota, left: res.x.left };
      else refreshQuota();
      texts.forEach((p, i) => { p.classList.remove("tr-wait"); p.textContent = out.lines[i]; });
      if (!res.ok) {
        const why = res.e instanceof Error && res.e.name !== "AbortError" && /lượt|nghỉ/.test(res.e.message) ? res.e.message : "Thầy AI đang bận";
        aiNote.textContent = `${why}, thầy giải theo sách cho bạn.`;
        show(aiNote, true);
      }
      finish(out.advice);
    });
  }

  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };

  function close() {
    if (!open) return;
    open = false;
    clearTimers();
    cancelAi();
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
      qInput.value = "";
      quota = null;
      refreshQuota();
      stepTopic();
      show(root, true);
      document.body.classList.add("tarot-on");
      addEventListener("keydown", onKey, true);
      (topics.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
    },
    close,
  };
}
