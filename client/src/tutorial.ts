import { h, openModal } from "./modal.ts";

/**
 * Hướng dẫn lần đầu vào chợ. Máy cảm ứng: 3 bước (joystick để đi, chạm bảng MENU ở sạp, 😀 để làm động tác) — điện thoại
 * không có dòng gợi ý phím ở góc dưới. Máy tính: bảng phím tắt. Xong / bỏ qua thì nhớ trong localStorage; nút "?" mở lại.
 */
const KEY = "cho3d-tutorial-done";

interface Step { icon: string; title: string; text: string }

const TOUCH_STEPS: Step[] = [
  { icon: "🕹️", title: "Kéo joystick để đi", text: "Đặt ngón tay vào vòng tròn ở góc dưới bên trái rồi kéo về hướng muốn đi. Kéo màn hình để xoay camera, chụm hai ngón để phóng to / thu nhỏ." },
  { icon: "📋", title: "Chạm bảng MENU ở sạp để xem hàng", text: "Đi tới gần một sạp rồi chạm vào bảng MENU hoặc món bày trên quầy để xem giá, ảnh và mua hàng. Nút “🔎 Sạp” ở góc trên giúp tìm sạp nhanh." },
  { icon: "😀", title: "Bấm 😀 để làm động tác", text: "Vẫy tay, nhảy, ngồi… và thả cảm xúc cho người xung quanh thấy. Gõ vào ô chat để nói chuyện với người đứng gần." },
];

const KEY_TIPS: [string, string][] = [
  ["W A S D / mũi tên", "Đi"],
  ["Nhấp mặt đất", "Đi tới chỗ đó"],
  ["Kéo chuột", "Xoay camera"],
  ["Cuộn chuột", "Phóng to / thu nhỏ"],
  ["Bấm bảng MENU / món trên quầy", "Xem hàng, mua hàng"],
  ["Enter", "Chat với người đứng gần"],
  ["1–9, 0, -, =", "Động tác (hoặc nút 😀)"],
  ["P", "Chụp ảnh"],
  ["E", "Ngồi / đứng ở sạp của bạn · ném vòng (ở gian đầu chợ)"],
  ["F", "Bắn bia (đứng ở gian bắn bia đầu chợ)"],
];

const isTouch = () => matchMedia("(pointer: coarse)").matches || document.body.classList.contains("has-joystick");

export function tutorialDone(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return true; } // không lưu được thì đừng hiện mãi
}

function markDone() {
  try { localStorage.setItem(KEY, "1"); } catch { /* chế độ riêng tư */ }
}

/** Mở hướng dẫn (nút "?" hoặc lần đầu vào chợ). */
export function openTutorial(): void {
  if (isTouch()) openSteps(); else openKeys();
}

function openSteps() {
  const m = openModal("Hướng dẫn đi chợ");
  m.onClose(markDone);
  let i = 0;
  const render = () => {
    const s = TOUCH_STEPS[i];
    const last = i === TOUCH_STEPS.length - 1;
    const next = h("button", { type: "button", class: "primary", onclick: () => { if (last) m.close(); else { i++; render(); } } }, last ? "Bắt đầu đi chợ" : "Tiếp");
    m.body.replaceChildren(
      h("div", { class: "tut-step" },
        h("div", { class: "tut-icon", "aria-hidden": "true" }, s.icon),
        h("h3", {}, `${i + 1}. ${s.title}`),
        h("p", {}, s.text)),
      h("div", { class: "tut-dots", "aria-hidden": "true" }, ...TOUCH_STEPS.map((_, j) => h("span", { class: j === i ? "on" : "" }))),
      h("div", { class: "pay-actions" },
        last ? null : h("button", { type: "button", onclick: () => m.close() }, "Bỏ qua"),
        next));
    next.focus();
  };
  render();
}

function openKeys() {
  const m = openModal("Hướng dẫn đi chợ");
  m.onClose(markDone);
  const dl = h("dl", { class: "tut-keys" });
  for (const [k, v] of KEY_TIPS) dl.append(h("dt", {}, h("kbd", {}, k)), h("dd", {}, v));
  m.body.append(dl,
    h("p", { class: "muted" }, "Nút “🔎 Sạp” ở góc trên bên trái để tìm sạp và đi tới nhanh. Bấm “?” để xem lại hướng dẫn này."),
    h("div", { class: "pay-actions" }, h("button", { type: "button", class: "primary", onclick: () => m.close() }, "Đã hiểu")));
}
