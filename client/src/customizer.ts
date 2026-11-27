import {
  BOTTOM_TYPES, CLOTH_COLORS, HAIR_COLORS, HAIR_STYLES, PATTERNS, SHOE_COLORS, SKIN_COLORS,
  TOP_TYPES, randomLook, sanitizeLook, type Look,
} from "../../shared/config.ts";

/**
 * Bảng chọn trang phục. Mọi thay đổi được áp lên nhân vật của mình NGAY (xem trước cục bộ);
 * chỉ khi bấm "Xong" mới gửi lên server một lần.
 */

const LOOK_KEY = "cho3d-look";
const NAME_KEY = "cho3d-name";

export function loadLook(): Look | null {
  try { return sanitizeLook(JSON.parse(localStorage.getItem(LOOK_KEY) ?? "null")); } catch { return null; }
}
export function saveLook(l: Look) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(l)); } catch { /* chế độ riêng tư */ }
}
export function loadName(): string {
  try { return localStorage.getItem(NAME_KEY) ?? ""; } catch { return ""; }
}
export function saveName(n: string) {
  try { localStorage.setItem(NAME_KEY, n); } catch { /* bỏ qua */ }
}

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");

interface Opts {
  initial: Look;
  firstTime: boolean;
  onChange: (l: Look) => void;
  onDone: (l: Look) => void;
  onCancel: () => void;
}

export function openCustomizer(root: HTMLElement, o: Opts) {
  let look: Look = { ...o.initial };
  root.innerHTML = "";
  root.classList.remove("hidden");
  document.body.classList.add("customizing");

  const panel = document.createElement("div");
  panel.className = "cz-panel";
  panel.innerHTML = `
    <div class="cz-head">
      <h2>${o.firstTime ? "Chọn trang phục cho bạn" : "Đổi trang phục"}</h2>
      <p>Kéo trên màn hình để xoay nhân vật</p>
    </div>
    <div class="cz-body"></div>
    <div class="cz-foot">
      <button type="button" class="cz-ghost" data-act="random">Ngẫu nhiên</button>
      ${o.firstTime ? "" : `<button type="button" class="cz-ghost" data-act="cancel">Hủy</button>`}
      <button type="button" class="cz-primary" data-act="done">${o.firstTime ? "Vào chợ" : "Xong"}</button>
    </div>`;
  root.appendChild(panel);
  const body = panel.querySelector(".cz-body") as HTMLElement;

  const render = () => {
    const dress = look.topType === 1;
    body.innerHTML = "";
    section("Tóc", [
      choice("Kiểu", HAIR_STYLES, "hairStyle"),
      swatches("Màu tóc", HAIR_COLORS, "hairColor"),
    ]);
    section("Da", [swatches("Màu da", SKIN_COLORS, "skin")]);
    section("Áo / Váy", [
      choice("Loại", TOP_TYPES, "topType"),
      swatches("Màu", CLOTH_COLORS, "topColor"),
      choice("Hoa văn", PATTERNS, "pattern"),
      look.pattern ? swatches("Màu hoa văn", CLOTH_COLORS, "patternColor") : null,
    ]);
    section("Quần", [
      dress ? note("Đang mặc váy — không cần chọn quần") : choice("Kiểu", BOTTOM_TYPES, "bottomType"),
      dress ? null : swatches("Màu", CLOTH_COLORS, "bottomColor"),
    ]);
    section("Giày", [swatches("Màu giày", SHOE_COLORS, "shoeColor")]);
  };

  function set<K extends keyof Look>(k: K, v: number) {
    look = { ...look, [k]: v };
    o.onChange(look);
    render();
  }

  function section(title: string, rows: (HTMLElement | null)[]) {
    const s = document.createElement("section");
    s.innerHTML = `<h3>${title}</h3>`;
    for (const r of rows) if (r) s.appendChild(r);
    body.appendChild(s);
  }

  function row(label: string) {
    const r = document.createElement("div");
    r.className = "cz-row";
    r.innerHTML = `<span class="cz-label">${label}</span><div class="cz-opts"></div>`;
    return [r, r.querySelector(".cz-opts") as HTMLElement] as const;
  }

  function choice(label: string, names: string[], key: keyof Look) {
    const [r, opts] = row(label);
    names.forEach((n, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cz-chip" + (look[key] === i ? " on" : "");
      b.textContent = n;
      b.setAttribute("aria-pressed", String(look[key] === i));
      b.onclick = () => set(key, i);
      opts.appendChild(b);
    });
    return r;
  }

  function swatches(label: string, colors: number[], key: keyof Look) {
    const [r, opts] = row(label);
    colors.forEach((c, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cz-sw" + (look[key] === i ? " on" : "");
      b.style.background = hex(c);
      b.setAttribute("aria-label", `${label} ${i + 1}`);
      b.setAttribute("aria-pressed", String(look[key] === i));
      b.onclick = () => set(key, i);
      opts.appendChild(b);
    });
    return r;
  }

  function note(text: string) {
    const d = document.createElement("p");
    d.className = "cz-note";
    d.textContent = text;
    return d;
  }

  const close = () => {
    root.classList.add("hidden");
    root.innerHTML = "";
    document.body.classList.remove("customizing");
  };

  panel.querySelector(".cz-foot")!.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).dataset.act;
    if (act === "random") { look = randomLook(); o.onChange(look); render(); }
    if (act === "cancel") { close(); o.onCancel(); }
    if (act === "done") { close(); o.onDone(look); }
  });

  render();
  o.onChange(look);
}
