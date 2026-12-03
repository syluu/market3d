import { slotPosition, type ProductView, type StallDetail } from "../../shared/catalog.ts";
import { formatVnd, thumbPath } from "../../shared/seller.ts";
import { browseOrder, groupProducts, productThumb, stepProduct } from "./stallData.ts";
import { lockUi } from "./uiLock.ts";
import { copyText } from "./modal.ts";

/**
 * Popup trong chợ: menu của sạp và chi tiết sản phẩm, viết bằng DOM thuần. Mọi chữ do người bán nhập
 * (tên sạp, tên, mô tả) đều đặt bằng textContent, không bao giờ chèn HTML thô.
 * Mỗi lúc chỉ có một popup. Khi popup mở, chợ không nhận phím di chuyển và Enter (lockUi).
 */

/** Phần nút ở chân popup sản phẩm. Mặc định: nút "Mua – Sắp có" bị khóa. */
export type ProductActions = (stall: StallDetail, product: ProductView) => HTMLElement;

export function comingSoonActions(): HTMLElement {
  const b = el("button", "sp-buy", "Mua – Sắp có");
  b.type = "button";
  b.disabled = true;
  b.title = "Tính năng mua hàng sắp có";
  return b;
}

let productActions: ProductActions = comingSoonActions;

/**
 * Thay phần nút ở chân popup sản phẩm. Hàm này được gọi lại mỗi lần đổi sản phẩm (‹ ›).
 * Bước 7 (mua hàng) gọi trong main.ts:
 *   setProductActions((stall, product) => buyButton({ id: stall.id, name: stall.name },
 *     { id: product.id, name: product.name, price: product.price }));
 */
export function setProductActions(fn: ProductActions): void { productActions = fn; }

/** Nguồn tồn kho cho menu ("Còn N" mỗi dòng). main.ts gắn stockOf; chưa gắn thì menu không hiện số lượng. */
export type StockSource = (stallId: number) => Promise<Record<number, number>>;
let stockSource: StockSource | null = null;
export function setStockSource(fn: StockSource): void { stockSource = fn; }

export interface OpenStallPopup {
  stallId: number;
  /** Có: mở thẳng sản phẩm (bấm món trên quầy). Không: mở menu (bấm bảng menu). */
  productId?: number;
  /** Tên sạp lấy từ catalog, hiện trong lúc tải. */
  title?: string;
  /** Tải chi tiết sạp. main.ts truyền hàm có cache theo version. */
  load: (stallId: number) => Promise<StallDetail>;
}

interface Popup {
  root: HTMLElement;
  card: HTMLElement;
  unlock: () => void;
  zoom: HTMLElement | null;
  /** Chuyển sản phẩm bằng phím ← → (chỉ khi đang xem sản phẩm). */
  nav: ((dir: 1 | -1) => void) | null;
}

let cur: Popup | null = null;

export const stallPopupOpen = () => cur !== null;

export function openStallPopup(o: OpenStallPopup): void {
  closeStallPopup();
  const root = el("div", "sp-backdrop");
  const card = el("div", "sp-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.tabIndex = -1;
  root.append(card);
  // Chỉ bấm đúng nền tối mới đóng; bấm trong thẻ thì không.
  root.addEventListener("click", (e) => { if (e.target === root) closeStallPopup(); });
  document.body.append(root);
  const p: Popup = { root, card, unlock: lockUi(), zoom: null, nav: null };
  cur = p;
  addEventListener("keydown", onKey, true);
  void load(p, o);
}

export function closeStallPopup(): void {
  const p = cur;
  if (!p) return;
  cur = null;
  removeEventListener("keydown", onKey, true);
  p.root.remove();
  p.unlock();
}

function onKey(e: KeyboardEvent) {
  const p = cur;
  if (!p) return;
  // Modal khác (giỏ hàng mở bằng "Mua ngay"…) đang đè lên popup: phím là của modal đó. Đang gõ chữ (ghi chú…): ← → là
  // di con trỏ, không đổi sản phẩm bên dưới.
  if (document.querySelector(".modal-back")) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (p.zoom) closeZoom(p); else closeStallPopup(); // Esc lần đầu đóng ảnh lớn, lần sau đóng popup
  } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && p.nav && !p.zoom) {
    e.preventDefault();
    p.nav(e.key === "ArrowLeft" ? -1 : 1);
  }
}

async function load(p: Popup, o: OpenStallPopup) {
  p.nav = null;
  const { body } = frame(p, o.title ?? "Sạp hàng", null);
  body.append(el("p", "sp-status", "Đang tải…"));
  let stall: StallDetail;
  try {
    stall = await o.load(o.stallId);
  } catch {
    if (cur !== p) return; // đã đóng, hoặc đã mở popup khác trong lúc tải
    const retry = el("button", "sp-retry", "Thử lại");
    retry.type = "button";
    retry.addEventListener("click", () => void load(p, o));
    const box = el("div", "sp-status");
    box.append(el("p", "", "Không tải được, thử lại"), retry);
    body.replaceChildren(box);
    return;
  }
  if (cur !== p) return;
  if (o.productId === undefined) renderMenu(p, stall);
  else renderProduct(p, stall, o.productId);
}

/** Khung popup: đầu (‹ Menu, tiêu đề, Chia sẻ, ×), thân cuộn được, chân (nút). Vẽ lại mỗi lần đổi nội dung. */
function frame(p: Popup, title: string, back: (() => void) | null, stall: StallDetail | null = null) {
  closeZoom(p);
  const head = el("header", "sp-head");
  if (back) {
    const b = el("button", "sp-back", "‹ Menu");
    b.type = "button";
    b.addEventListener("click", back);
    head.append(b);
  }
  const h = el("h2", "sp-title", title);
  h.id = "spTitle";
  const x = el("button", "sp-close", "×");
  x.type = "button";
  x.setAttribute("aria-label", "Đóng");
  x.addEventListener("click", () => closeStallPopup());
  head.append(h);
  if (stall) head.append(shareButton(stall));
  head.append(x);
  const body = el("div", "sp-body");
  const footer = el("footer", "sp-footer");
  p.card.setAttribute("aria-labelledby", "spTitle");
  p.card.replaceChildren(head, body, footer);
  p.card.focus({ preventScroll: true });
  return { body, footer };
}

function renderMenu(p: Popup, stall: StallDetail) {
  p.nav = null;
  const { body } = frame(p, stall.name, null, stall);
  // Ảnh menu: dải ảnh vuốt ngang (bản 400 px), bấm để phóng to (bản 1600 px).
  if (stall.menu.length) {
    const strip = el("div", "sp-strip");
    stall.menu.forEach((url, i) => {
      const b = el("button", "sp-strip-item");
      b.type = "button";
      b.setAttribute("aria-label", `Phóng to ảnh menu ${i + 1}`);
      b.append(img(thumbPath(url), `Ảnh menu ${i + 1}`));
      b.addEventListener("click", () => openZoom(p, stall.menu, i));
      strip.append(b);
    });
    body.append(strip);
  }
  const groups = groupProducts(stall.products);
  if (!groups.length) body.append(el("p", "sp-status", "Sạp chưa có sản phẩm."));
  const stockEls = new Map<number, { row: HTMLElement; tag: HTMLElement }>();
  for (const g of groups) {
    const list = el("ul", "sp-list");
    for (const prod of g.products) {
      const row = el("button", "sp-row");
      row.type = "button";
      const th = productThumb(prod);
      const info = el("span", "sp-info");
      const tag = el("small", "sp-stock");
      info.append(el("span", "sp-name", prod.name), tag);
      stockEls.set(prod.id, { row, tag });
      row.append(
        th ? img(th, "") : el("span", "sp-noimg", "Chưa có ảnh"),
        info,
        el("span", "sp-price", formatVnd(prod.price)),
      );
      row.addEventListener("click", () => renderProduct(p, stall, prod.id));
      const li = el("li");
      li.append(row);
      list.append(li);
    }
    body.append(el("h3", "sp-cat", g.label), list);
  }
  // Số lượng tải riêng (không chặn menu). Lỗi mạng → để trống; server vẫn kiểm tra khi đặt hàng.
  if (stockSource && stockEls.size) {
    void stockSource(stall.id).then((stock) => {
      for (const [id, { row, tag }] of stockEls) {
        const left = stock[id];
        if (left === undefined) continue;
        tag.textContent = left > 0 ? `Còn ${left}` : "Hết hàng";
        row.classList.toggle("soldout", left <= 0);
      }
    });
  }
}

function renderProduct(p: Popup, stall: StallDetail, productId: number) {
  const order = browseOrder(stall.products);
  const prod = order.find((x) => x.id === productId);
  const { body, footer } = frame(p, prod?.name ?? stall.name, () => renderMenu(p, stall), stall);
  p.nav = null;
  if (!prod) { body.append(el("p", "sp-status", "Sản phẩm này không còn bán.")); return; }
  const go = (dir: 1 | -1) => { const q = stepProduct(order, prod.id, dir); if (q) renderProduct(p, stall, q.id); };
  if (order.length > 1) p.nav = go;

  // Ảnh: bản 400 px (_s) trong popup, bấm ảnh lớn để xem bản 1600 px.
  if (prod.images.length) {
    let shown = 0;
    const main = el("button", "sp-main");
    main.type = "button";
    main.setAttribute("aria-label", "Phóng to ảnh");
    const mainImg = img(thumbPath(prod.images[0]), prod.name);
    main.append(mainImg);
    main.addEventListener("click", () => openZoom(p, prod.images, shown));
    body.append(main);
    if (prod.images.length > 1) {
      const thumbs = el("div", "sp-thumbs");
      prod.images.forEach((url, i) => {
        const t = el("button", i === 0 ? "sp-thumb on" : "sp-thumb");
        t.type = "button";
        t.setAttribute("aria-label", `Ảnh ${i + 1}`);
        t.append(img(thumbPath(url), ""));
        t.addEventListener("click", () => {
          shown = i;
          mainImg.src = thumbPath(url);
          [...thumbs.children].forEach((c, j) => c.classList.toggle("on", j === i));
        });
        thumbs.append(t);
      });
      body.append(thumbs);
    }
  } else {
    body.append(el("div", "sp-noimg big", "Chưa có ảnh"));
  }
  body.append(el("p", "sp-price big", formatVnd(prod.price)));
  if (prod.description) body.append(...description(prod.description));

  if (order.length > 1) {
    const nav = el("div", "sp-nav");
    const prev = el("button", "", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "Sản phẩm trước");
    prev.addEventListener("click", () => go(-1));
    const next = el("button", "", "›");
    next.type = "button";
    next.setAttribute("aria-label", "Sản phẩm sau");
    next.addEventListener("click", () => go(1));
    nav.append(prev, el("span", "sp-count", `${order.indexOf(prod) + 1}/${order.length}`), next);
    footer.append(nav);
  }
  footer.append(productActions(stall, prod));
}

/** Mô tả dưới giá: hiện 3 dòng đầu, dài hơn thì có "Xem thêm" để mở hết (chỉ text; CSS giữ xuống dòng). */
function description(text: string): HTMLElement[] {
  const d = el("p", "sp-desc clamp", text);
  const more = el("button", "sp-more", "Xem thêm");
  more.type = "button";
  more.hidden = true;
  more.addEventListener("click", () => {
    const open = d.classList.toggle("clamp");
    more.textContent = open ? "Xem thêm" : "Thu gọn";
  });
  // Đo sau khi đã vào DOM: chỉ hiện nút khi chữ thật sự bị cắt.
  requestAnimationFrame(() => { more.hidden = d.scrollHeight <= d.clientHeight + 1; });
  return [d, more];
}

/** Link mở thẳng sạp này (?sap=A03): main.ts mở popup sạp sau khi vào chợ. */
export function stallShareUrl(code: string): string {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "";
  u.searchParams.set("sap", code);
  return u.toString();
}

/** Nút "Chia sẻ": điện thoại có bảng chia sẻ thì dùng, không thì chép link. */
function shareButton(stall: StallDetail): HTMLButtonElement {
  const b = el("button", "sp-share", "Chia sẻ");
  b.type = "button";
  b.title = "Chia sẻ link sạp này";
  const flash = (t: string) => { b.textContent = t; setTimeout(() => { b.textContent = "Chia sẻ"; }, 1800); };
  b.addEventListener("click", async () => {
    const url = stallShareUrl(slotPosition(stall.slot).code);
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: stall.name, text: `Ghé sạp ${stall.name} ở chợ 3D`, url }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; }
    }
    if (await copyText(url)) flash("Đã chép link");
    else { flash("Không chép được"); prompt("Chép link sạp:", url); }
  });
  return b;
}

/** Xem ảnh lớn: hiện bản 400 px ngay, đổi sang bản 1600 px khi tải xong. */
function openZoom(p: Popup, urls: string[], start: number) {
  closeZoom(p);
  let i = start;
  const z = el("div", "sp-zoom");
  z.setAttribute("role", "dialog");
  z.setAttribute("aria-label", "Ảnh phóng to");
  const im = el("img");
  im.alt = "";
  im.decoding = "async";
  im.referrerPolicy = "no-referrer";
  const count = el("span", "sp-count");
  const show = () => {
    const full = urls[i];
    im.src = thumbPath(full);
    count.textContent = `${i + 1}/${urls.length}`;
    const pre = new Image();
    pre.referrerPolicy = "no-referrer";
    pre.onload = () => { if (urls[i] === full && p.zoom === z) im.src = full; };
    pre.src = full;
  };
  const close = el("button", "sp-close sp-zoom-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Đóng ảnh");
  close.addEventListener("click", () => closeZoom(p));
  z.append(im, close);
  if (urls.length > 1) {
    const prev = el("button", "sp-zoom-prev", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "Ảnh trước");
    prev.addEventListener("click", () => { i = (i - 1 + urls.length) % urls.length; show(); });
    const next = el("button", "sp-zoom-next", "›");
    next.type = "button";
    next.setAttribute("aria-label", "Ảnh sau");
    next.addEventListener("click", () => { i = (i + 1) % urls.length; show(); });
    z.append(prev, next, count);
  }
  // Bấm vào ảnh hoặc nền tối thì đóng ảnh, quay lại popup.
  z.addEventListener("click", (e) => { if (e.target === z || e.target === im) closeZoom(p); });
  p.root.append(z);
  p.zoom = z;
  show();
}

function closeZoom(p: Popup) {
  p.zoom?.remove();
  p.zoom = null;
}

function img(src: string, alt: string): HTMLImageElement {
  const i = el("img");
  i.alt = alt;
  i.loading = "lazy";
  i.decoding = "async";
  i.referrerPolicy = "no-referrer";
  i.addEventListener("error", () => i.classList.add("broken"), { once: true });
  i.src = src;
  return i;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
