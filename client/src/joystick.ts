/**
 * Joystick ảo cho màn hình cảm ứng (góc dưới bên trái, trên ô chat). Kéo núm để đi: hướng theo camera như phím WASD,
 * kéo càng xa tâm càng đi nhanh (tới tốc độ đi bộ tối đa). Chỉ hiện trên máy cảm ứng (con trỏ "thô") hoặc sau lần
 * chạm đầu tiên; ngón khác vẫn kéo màn hình xoay camera / chụm zoom như cũ (joystick không nằm trên canvas).
 */

/** Bán kính kéo núm tối đa (px) và vùng chết ở giữa (tỉ lệ). */
const RADIUS = 44;
const DEAD = 0.12;

export interface Joystick {
  /** Trục ngang: −1 trái … 1 phải. */
  readonly x: number;
  /** Trục dọc: −1 lên (đi tới) … 1 xuống (đi lùi). */
  readonly y: number;
  /** Đang giữ và kéo ra khỏi vùng chết. */
  readonly active: boolean;
}

/** Toán thuần (test được): độ lệch (dx, dy) px của ngón so với tâm → giá trị trục đã kẹp trong hình tròn và bỏ vùng chết. */
export function stickValue(dx: number, dy: number, radius = RADIUS, dead = DEAD): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  if (d === 0) return { x: 0, y: 0 };
  const m = Math.min(1, d / radius);
  if (m < dead) return { x: 0, y: 0 };
  const k = (m - dead) / (1 - dead) / d; // vùng chết → 0, mép → 1, đổi đều ở giữa
  return { x: dx * k, y: dy * k };
}

export function createJoystick(parent: HTMLElement = document.body): Joystick {
  const base = document.createElement("div");
  base.className = "joystick";
  base.setAttribute("aria-hidden", "true");
  const knob = document.createElement("div");
  knob.className = "joystick-knob";
  base.append(knob);
  parent.append(base);

  const state = { x: 0, y: 0, active: false };
  let pointer: number | null = null;

  const showForTouch = () => document.body.classList.add("has-joystick");
  if (matchMedia("(pointer: coarse)").matches) showForTouch();
  addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") showForTouch(); }, { passive: true });

  const move = (e: PointerEvent) => {
    const r = base.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy), k = d > RADIUS ? RADIUS / d : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const v = stickValue(dx, dy);
    state.x = v.x; state.y = v.y; state.active = v.x !== 0 || v.y !== 0;
  };
  const release = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    state.x = state.y = 0; state.active = false;
    knob.style.transform = "";
    base.classList.remove("on");
  };
  base.addEventListener("pointerdown", (e) => {
    if (pointer !== null) return;
    e.preventDefault();
    pointer = e.pointerId;
    base.setPointerCapture(e.pointerId);
    base.classList.add("on");
    move(e);
  });
  base.addEventListener("pointermove", (e) => { if (e.pointerId === pointer) move(e); });
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
  base.addEventListener("lostpointercapture", release);
  return state;
}
