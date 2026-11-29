import {
  ACCESSORIES, BAG_TYPES, BLUSH_TYPES, BOTTOM_TYPES, CLOTH_COLORS, EYE_STYLES, FACE_KEYS, MOUTH_STYLES, PASTEL_FROM, HAIR_BALD, HAIR_COLORS, HAIR_STYLES, OUTFIT_SETS, PATTERNS, SHOE_COLORS, SKIN_COLORS,
  TOP_DRESS, TOP_ROBE, TOP_SET, TOP_SUIT, TOP_TYPES, randomLook, sanitizeLook, type Look,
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
    const dress = look.topType === TOP_DRESS, suit = look.topType === TOP_SUIT, set = look.topType === TOP_SET;
    body.innerHTML = "";
    section("Set đồ", [outfitSets(), note("Chọn một set để mặc nhanh, sau đó vẫn sửa từng món được")]);
    section("Tóc", [
      choice("Kiểu", HAIR_STYLES, "hairStyle"),
      look.hairStyle === HAIR_BALD ? null : swatches("Màu tóc", HAIR_COLORS, "hairColor"),
    ]);
    section("Da", [swatches("Màu da", SKIN_COLORS, "skin")]);
    // Khuôn mặt chỉ chọn lần đầu (về sau "Đổi trang phục" giữ nguyên mặt). Lông mày, chớp mắt luôn có.
    if (o.firstTime) section("Khuôn mặt", [
      choice("Mắt", EYE_STYLES, "eyes"),
      choice("Má hồng", BLUSH_TYPES, "blush"),
      choice("Miệng", MOUTH_STYLES, "mouth"),
      note("Chỉ chọn một lần khi vào chợ lần đầu. Mặt tự đổi theo động tác: cười tít, ngạc nhiên, mắt sao khi nhảy múa"),
    ]);
    section("Áo / Váy", [
      choice("Loại", TOP_TYPES, "topType"),
      swatches(suit ? "Màu áo vest" : look.topType === TOP_ROBE ? "Màu áo tu" : "Màu", CLOTH_COLORS, "topColor"),
      choice("Hoa văn", PATTERNS, "pattern"),
      look.pattern || suit ? swatches(suit ? "Màu cà vạt / hoa văn" : "Màu hoa văn", CLOTH_COLORS, "patternColor") : null,
    ]);
    section("Quần", [
      dress ? note("Đang mặc váy — không cần chọn quần") : choice("Kiểu", BOTTOM_TYPES, "bottomType"),
      dress ? null : set ? note("Bộ đồ: quần cùng màu và hoa văn với áo") : swatches("Màu", CLOTH_COLORS, "bottomColor"),
    ]);
    section("Giày", [swatches("Màu giày", SHOE_COLORS, "shoeColor")]);
    section("Túi", [choice("Mang", BAG_TYPES, "bag")]);
    section("Phụ kiện", [choice("Đeo", ACCESSORIES, "accessory")]);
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

  /** Nút các set đồ: điền sẵn các trường của set, giữ màu da (và tóc nếu set không đổi). Đang mặc đúng set thì sáng nút. */
  function outfitSets() {
    const [r, opts] = row("Set");
    for (const s of OUTFIT_SETS) {
      const on = (Object.keys(s.look) as (keyof Look)[]).every((k) => look[k] === s.look[k]);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cz-chip" + (on ? " on" : "");
      b.textContent = s.label;
      b.setAttribute("aria-pressed", String(on));
      b.onclick = () => {
        look = { ...look, ...s.look };
        o.onChange(look);
        render();
      };
      opts.appendChild(b);
    }
    return r;
  }

  function swatches(label: string, colors: number[], key: keyof Look) {
    const [r, opts] = row(label);
    colors.forEach((c, i) => {
      // Bảng màu áo: nhóm pastel xuống một hàng riêng có nhãn.
      if (colors === CLOTH_COLORS && i === PASTEL_FROM) {
        const t = document.createElement("span");
        t.className = "cz-group";
        t.textContent = "Pastel";
        opts.appendChild(t);
      }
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
    if (act === "random") {
      const r = randomLook();
      // Lần sau chỉ đổi trang phục: giữ nguyên khuôn mặt đã chọn.
      if (!o.firstTime) for (const k of FACE_KEYS) r[k] = look[k];
      look = r; o.onChange(look); render();
    }
    if (act === "cancel") { close(); o.onCancel(); }
    if (act === "done") { close(); o.onDone(look); }
  });

  render();
  o.onChange(look);
}
