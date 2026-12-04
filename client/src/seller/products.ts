import { useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { api } from "../api.ts";
import { sellerApi } from "../orders/api.ts";
import { MAX_STOCK } from "../../../shared/orders.ts";
import { CATEGORIES } from "../../../shared/catalog.ts";
import { COUNTER_FRONT, COUNTER_MAX, formatVnd, thumbPath, type SellerProduct, type SellerView } from "../../../shared/seller.ts";
import { ProductForm } from "./productForm.ts";
import { Lightbox } from "./lightbox.ts";

const CATEGORY_LABEL = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));
const COUNTER_FRONT_NOTE = `Món đang bày: ${COUNTER_FRONT} món đầu theo thứ tự lên quầy trước, các món sau lên kệ sau lưng.`;
/** So tên không phân biệt hoa thường, dấu ("banh mi" tìm được "Bánh mì"). */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

export function ProductsTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  /** null = không mở form; "new" = thêm mới; số = đang sửa sản phẩm đó */
  const [editId, setEditId] = useState<number | "new" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  /** Sản phẩm đang xem ảnh phóng to */
  const [zoom, setZoom] = useState<SellerProduct | null>(null);
  const [search, setSearch] = useState("");
  /** Số còn bán đang sửa trong bảng (chưa lưu), theo id sản phẩm */
  const [stockEdits, setStockEdits] = useState<Record<number, string>>({});
  /** Ảnh chọn lúc thêm sản phẩm: upload trong form sửa của sản phẩm vừa tạo (ImageManager nhận một lần rồi xóa). */
  const [queued, setQueued] = useState<{ id: number; files: File[] } | null>(null);
  const list = p.data.products;
  const term = fold(search.trim());
  const shown = term ? list.filter((x) => fold(x.name).includes(term)) : list;
  const onCounter = list.filter((x) => x.onCounter).length;
  const editing = typeof editId === "number" ? list.find((x) => x.id === editId) ?? null : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try { await fn(); await p.reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  /** Một lần PUT thứ tự mới cho cả danh sách. */
  const reorder = (ids: number[]) => run(() => api("/api/seller/products/order", { method: "PUT", body: JSON.stringify({ ids }) }));
  const move = (x: SellerProduct, d: -1 | 1) => {
    const ids = list.map((y) => y.id);
    const i = ids.indexOf(x.id);
    if (i + d < 0 || i + d >= ids.length) return;
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    void reorder(ids);
  };
  const moveTo = (x: SellerProduct, where: "top" | "bottom") => {
    const rest = list.map((y) => y.id).filter((id) => id !== x.id);
    void reorder(where === "top" ? [x.id, ...rest] : [...rest, x.id]);
  };
  const toggleCounter = (x: SellerProduct, on: boolean) =>
    void run(() => api(`/api/seller/products/${x.id}`, { method: "PATCH", body: JSON.stringify({ onCounter: on }) }));
  const saveStock = (x: SellerProduct) => {
    const raw = stockEdits[x.id];
    const n = Number(raw);
    if (raw === undefined || raw.trim() === "" || !Number.isInteger(n) || n < 0 || n > MAX_STOCK) {
      setErr(`Số còn bán của "${x.name}" phải là số nguyên từ 0 đến ${MAX_STOCK}`);
      return;
    }
    void run(async () => {
      await sellerApi.setStock(x.id, n);
      setStockEdits(({ [x.id]: _, ...rest }) => rest);
    });
  };
  const remove = (x: SellerProduct) => {
    if (!confirm(`Xóa "${x.name}"? Ảnh của sản phẩm cũng bị xóa.`)) return;
    if (editId === x.id) setEditId(null);
    void run(() => api(`/api/seller/products/${x.id}`, { method: "DELETE" }));
  };

  return html`
    <div class="bar wrap">
      <span><b>${list.length}</b> sản phẩm · ${onCounter}/${COUNTER_MAX} món bày (quầy trước + kệ sau)</span>
      ${list.length > 5 && html`<input class="search" type="search" placeholder="Tìm theo tên" aria-label="Tìm sản phẩm theo tên"
        value=${search} onInput=${(e: Event) => setSearch(val(e))} />`}
      <span class="grow"></span>
      <button class="primary" disabled=${editId === "new"} onClick=${() => setEditId("new")}>+ Thêm sản phẩm</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${(editId === "new" || editing) && html`<${ProductForm} key=${String(editId)} product=${editing}
      imageBase=${p.imageBase} uploadsEnabled=${p.data.uploads} counterFull=${onCounter >= COUNTER_MAX}
      onSaved=${async (x: SellerProduct, files: File[]) => { if (files.length) setQueued({ id: x.id, files }); await p.reload(); setEditId(x.id); }}
      onImagesChanged=${p.reload}
      initialFiles=${queued && editing && queued.id === editing.id ? queued.files : undefined}
      onInitialTaken=${() => setQueued(null)}
      onClose=${() => setEditId(null)} />`}
    ${list.length === 0
      ? html`<p class="muted">Chưa có sản phẩm nào. Bấm "+ Thêm sản phẩm".</p>`
      : shown.length === 0 ? html`<p class="muted">Không có sản phẩm nào tên có "${search.trim()}".</p>`
      : html`<div class="table-wrap"><table>
          <thead><tr><th></th><th>Sản phẩm</th><th>Giá</th><th>Còn</th><th class="hide-sm">Loại</th><th></th></tr></thead>
          <tbody>
            ${shown.map((x) => { const i = list.indexOf(x); return html`<tr key=${x.id} class=${x.id === editId ? "editing" : ""}>
              <td class="pic">${x.imagePaths[0]
                ? html`<button type="button" class="zoom" title="Xem ảnh lớn" aria-label=${`Xem ảnh ${x.name}`} onClick=${() => setZoom(x)}>
                    <img src=${p.imageBase + thumbPath(x.imagePaths[0])} alt="" loading="lazy" /></button>`
                : html`<span class="noimg"></span>`}</td>
              <td>${x.name} <small class="muted">· ${x.imagePaths.length} ảnh</small><br />
                <label class="inline-check" title="Bày trong sạp (quầy trước + kệ sau)">
                  <input type="checkbox" checked=${x.onCounter} disabled=${busy || (!x.onCounter && onCounter >= COUNTER_MAX)}
                    onChange=${(e: Event) => toggleCounter(x, (e.currentTarget as HTMLInputElement).checked)} />
                  ${x.onCounter ? "Đang bày" : !x.onCounter && onCounter >= COUNTER_MAX ? `Không bày (đã đủ ${COUNTER_MAX} món)` : "Không bày"}
                </label></td>
              <td class="money">${formatVnd(x.price)}</td>
              <td>
                <form class="stock-edit" onSubmit=${(e: Event) => { e.preventDefault(); saveStock(x); }}>
                  <input type="number" inputMode="numeric" min="0" max=${MAX_STOCK} step="1" aria-label=${`Số còn bán của ${x.name}`}
                    class=${x.stock === 0 && stockEdits[x.id] === undefined ? "err" : ""}
                    value=${stockEdits[x.id] ?? String(x.stock)} disabled=${busy}
                    onInput=${(e: Event) => setStockEdits({ ...stockEdits, [x.id]: val(e) })} />
                  ${stockEdits[x.id] !== undefined && stockEdits[x.id] !== String(x.stock) && html`<button class="primary" disabled=${busy}>Lưu</button>`}
                </form>
                ${x.stock === 0 && html`<small class="err">Hết</small>`}</td>
              <td class="hide-sm">${CATEGORY_LABEL.get(x.category)}</td>
              <td class="act">
                <span class="move">
                  <button disabled=${busy || i === 0} title="Lên đầu" aria-label="Lên đầu" onClick=${() => moveTo(x, "top")}>⤒</button>
                  <button disabled=${busy || i === 0} title="Lên trên" aria-label="Lên trên" onClick=${() => move(x, -1)}>↑</button>
                  <button disabled=${busy || i === list.length - 1} title="Xuống dưới" aria-label="Xuống dưới" onClick=${() => move(x, 1)}>↓</button>
                  <button disabled=${busy || i === list.length - 1} title="Xuống cuối" aria-label="Xuống cuối" onClick=${() => moveTo(x, "bottom")}>⤓</button>
                </span>
                <button onClick=${() => setEditId(x.id)}>Sửa</button>
                <button class="danger" disabled=${busy} onClick=${() => remove(x)}>Xóa</button>
              </td>
            </tr>`; })}
          </tbody>
        </table></div>
        <p class="muted"><small>⤒ / ⤓: đưa lên đầu / xuống cuối danh sách. ${COUNTER_FRONT_NOTE}
          Sửa "Còn" rồi bấm Lưu (hoặc Enter) để đặt lại số còn bán được.</small></p>`}
    ${zoom && html`<${Lightbox} imageBase=${p.imageBase} paths=${zoom.imagePaths} start=${0} onClose=${() => setZoom(null)} />`}`;
}
