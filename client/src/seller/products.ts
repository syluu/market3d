import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { api } from "../api.ts";
import { CATEGORIES } from "../../../shared/catalog.ts";
import { COUNTER_MAX, formatVnd, thumbPath, type SellerProduct, type SellerView } from "../../../shared/seller.ts";
import { ProductForm } from "./productForm.ts";
import { Lightbox } from "./lightbox.ts";

const CATEGORY_LABEL = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));

export function ProductsTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  /** null = không mở form; "new" = thêm mới; số = đang sửa sản phẩm đó */
  const [editId, setEditId] = useState<number | "new" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  /** Sản phẩm đang xem ảnh phóng to */
  const [zoom, setZoom] = useState<SellerProduct | null>(null);
  const list = p.data.products;
  const onCounter = list.filter((x) => x.onCounter).length;
  const editing = typeof editId === "number" ? list.find((x) => x.id === editId) ?? null : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try { await fn(); await p.reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = list.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    void run(() => api("/api/seller/products/order", { method: "PUT", body: JSON.stringify({ ids }) }));
  };
  const remove = (x: SellerProduct) => {
    if (!confirm(`Xóa "${x.name}"? Ảnh của sản phẩm cũng bị xóa.`)) return;
    if (editId === x.id) setEditId(null);
    void run(() => api(`/api/seller/products/${x.id}`, { method: "DELETE" }));
  };

  return html`
    <div class="bar">
      <span><b>${list.length}</b> sản phẩm · ${onCounter}/${COUNTER_MAX} món bày (quầy trước + kệ sau)</span>
      <span class="grow"></span>
      <button class="primary" disabled=${editId === "new"} onClick=${() => setEditId("new")}>+ Thêm sản phẩm</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${(editId === "new" || editing) && html`<${ProductForm} key=${String(editId)} product=${editing}
      imageBase=${p.imageBase} uploadsEnabled=${p.data.uploads} counterFull=${onCounter >= COUNTER_MAX}
      onSaved=${async (x: SellerProduct) => { await p.reload(); setEditId(x.id); }}
      onImagesChanged=${p.reload}
      onClose=${() => setEditId(null)} />`}
    ${list.length === 0
      ? html`<p class="muted">Chưa có sản phẩm nào. Bấm "+ Thêm sản phẩm".</p>`
      : html`<table>
          <thead><tr><th></th><th>Sản phẩm</th><th>Giá</th><th>Còn</th><th>Loại</th><th></th></tr></thead>
          <tbody>
            ${list.map((x, i) => html`<tr key=${x.id} class=${x.id === editId ? "editing" : ""}>
              <td class="pic">${x.imagePaths[0]
                ? html`<button type="button" class="zoom" title="Xem ảnh lớn" aria-label=${`Xem ảnh ${x.name}`} onClick=${() => setZoom(x)}>
                    <img src=${p.imageBase + thumbPath(x.imagePaths[0])} alt="" loading="lazy" /></button>`
                : html`<span class="noimg"></span>`}</td>
              <td>${x.name} ${x.onCounter && html`<span class="tag">Đang bày</span>`}<br />
                <small class="muted">${x.imagePaths.length} ảnh</small></td>
              <td>${formatVnd(x.price)}</td>
              <td>${x.stock === 0 ? html`<span class="err">Hết</span>` : x.stock}</td>
              <td>${CATEGORY_LABEL.get(x.category)}</td>
              <td class="act">
                <button disabled=${busy || i === 0} aria-label="Lên trên" onClick=${() => move(i, -1)}>↑</button>
                <button disabled=${busy || i === list.length - 1} aria-label="Xuống dưới" onClick=${() => move(i, 1)}>↓</button>
                <button onClick=${() => setEditId(x.id)}>Sửa</button>
                <button class="danger" disabled=${busy} onClick=${() => remove(x)}>Xóa</button>
              </td>
            </tr>`)}
          </tbody>
        </table>`}
    ${zoom && html`<${Lightbox} imageBase=${p.imageBase} paths=${zoom.imagePaths} start=${0} onClose=${() => setZoom(null)} />`}`;
}
