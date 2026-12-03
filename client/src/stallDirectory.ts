import { slotPosition, type CatalogStall } from "../../shared/catalog.ts";
import { h, openModal } from "./modal.ts";

/**
 * Danh bạ sạp (nút "🔎 Sạp"): danh sách mã sạp + tên + người bán, ô tìm kiếm (không dấu cũng tìm được).
 * Mỗi sạp: "Xem menu" (popup sạp như bấm bảng MENU) và "Đi tới" (nhân vật tự đi ra trước sạp như khi bấm bảng từ xa).
 */
export interface StallEntry { id: number; code: string; name: string; seller: string }

/** Bỏ dấu tiếng Việt, chữ thường: "Bánh Mì Đức" → "banh mi duc". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
}

/** Danh sách sạp theo thứ tự mã (A01, A02… rồi B01…). */
export function stallEntries(stalls: readonly CatalogStall[]): StallEntry[] {
  return stalls
    .map((s) => ({ id: s.id, code: slotPosition(s.slot).code, name: s.name, seller: s.seller?.name ?? "" }))
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
}

/** Lọc theo mã / tên sạp / tên người bán; mọi từ trong ô tìm đều phải khớp (không phân biệt dấu, hoa thường). */
export function filterStalls(list: readonly StallEntry[], query: string): StallEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((e) => {
    const hay = fold(`${e.code} ${e.name} ${e.seller}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Tìm sạp theo mã trong link (?sap=a03 → A03). */
export function stallByCode(list: readonly StallEntry[], code: string): StallEntry | null {
  const c = code.trim().toUpperCase();
  return list.find((e) => e.code === c) ?? null;
}

export interface DirectoryActions {
  menu: (stallId: number) => void;
  go: (stallId: number) => void;
}

export function openStallDirectory(stalls: readonly CatalogStall[], act: DirectoryActions): void {
  const m = openModal("Danh sách sạp");
  m.body.classList.add("sd");
  const all = stallEntries(stalls);
  const input = h("input", { type: "search", class: "sd-search", placeholder: "Tìm mã sạp, tên sạp, người bán…", "aria-label": "Tìm sạp" });
  const list = h("div", { class: "sd-list" });
  const render = () => {
    const found = filterStalls(all, input.value);
    if (!all.length) { list.replaceChildren(h("p", { class: "muted sd-empty" }, "Chợ chưa có sạp nào.")); return; }
    if (!found.length) { list.replaceChildren(h("p", { class: "muted sd-empty" }, "Không tìm thấy sạp nào.")); return; }
    list.replaceChildren(...found.map((e) => h("div", { class: "sd-row" },
      h("span", { class: "sd-code" }, e.code),
      h("span", { class: "sd-text" }, h("b", {}, e.name), e.seller ? h("small", {}, e.seller) : null),
      h("span", { class: "sd-acts" },
        h("button", { type: "button", onclick: () => { m.close(); act.menu(e.id); } }, "Xem menu"),
        h("button", { type: "button", class: "primary", onclick: () => { m.close(); act.go(e.id); } }, "Đi tới")))));
  };
  input.addEventListener("input", render);
  m.body.append(input, list);
  render();
  // Máy cảm ứng: không tự bật bàn phím che nửa danh sách.
  if (!matchMedia("(pointer: coarse)").matches) input.focus();
}
