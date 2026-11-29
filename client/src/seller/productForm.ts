import { useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { api } from "../api.ts";
import { CATEGORIES, type CategoryId } from "../../../shared/catalog.ts";
import {
  COUNTER_FRONT, COUNTER_MAX, PRICE_MAX, PRODUCT_DESC_MAX, PRODUCT_IMAGES_MAX, PRODUCT_NAME_MAX, type SellerProduct,
} from "../../../shared/seller.ts";
import { MAX_STOCK } from "../../../shared/orders.ts";
import { ImageManager } from "./images.ts";

interface Draft { name: string; price: string; stock: string; description: string; category: CategoryId; onCounter: boolean }

const toDraft = (x: SellerProduct | null): Draft => x
  ? { name: x.name, price: String(x.price), stock: String(x.stock), description: x.description, category: x.category, onCounter: x.onCounter }
  : { name: "", price: "", stock: "1", description: "", category: "other", onCounter: false };

export function ProductForm(p: {
  product: SellerProduct | null;
  imageBase: string;
  uploadsEnabled: boolean;
  /** Sạp đã đủ COUNTER_MAX món bày (quầy trước + kệ sau) */
  counterFull: boolean;
  onSaved: (x: SellerProduct) => Promise<void>;
  onImagesChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState<Draft>(() => toDraft(p.product));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const set = (x: Partial<Draft>) => setD({ ...d, ...x });
  const lockCounter = p.counterFull && !p.product?.onCounter;

  const save = async (e: Event) => {
    e.preventDefault();
    const price = Number(d.price);
    if (d.price.trim() === "" || !Number.isInteger(price) || price < 0 || price > PRICE_MAX) {
      setMsg({ text: "Giá phải là số nguyên từ 0 đến 1.000.000.000 (đồng)", ok: false });
      return;
    }
    const stock = Number(d.stock);
    if (d.stock.trim() === "" || !Number.isInteger(stock) || stock < 0 || stock > MAX_STOCK) {
      setMsg({ text: `Số lượng phải là số nguyên từ 0 đến ${MAX_STOCK}`, ok: false });
      return;
    }
    setBusy(true);
    setMsg(null);
    // Khi sửa: chỉ gửi số lượng nếu người bán đổi nó — tránh ghi đè số đã giảm do có đơn mới trong lúc mở form.
    const stockChanged = !p.product || stock !== p.product.stock;
    const body = JSON.stringify({
      name: d.name, price, description: d.description, category: d.category, onCounter: d.onCounter,
      ...(stockChanged ? { stock } : {}),
    });
    try {
      const saved = p.product
        ? await api<SellerProduct>(`/api/seller/products/${p.product.id}`, { method: "PATCH", body })
        : await api<SellerProduct>("/api/seller/products", { method: "POST", body });
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN"), ok: true });
      await p.onSaved(saved);
    } catch (err) {
      setMsg({ text: errMsg(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const patchImages = async (body: object) => {
    await api(`/api/seller/products/${p.product!.id}`, { method: "PATCH", body: JSON.stringify(body) });
    await p.onImagesChanged();
  };

  return html`
    <form class="card wide" onSubmit=${save}>
      <h3>${p.product ? "Sửa sản phẩm" : "Thêm sản phẩm"}</h3>
      <label>Tên sản phẩm
        <input required maxLength=${PRODUCT_NAME_MAX} value=${d.name} onInput=${(e: Event) => set({ name: val(e) })} />
      </label>
      <div class="row2">
        <label>Giá (đồng)
          <input required type="number" inputMode="numeric" min="0" max=${PRICE_MAX} step="1" value=${d.price}
            onInput=${(e: Event) => set({ price: val(e) })} />
        </label>
        <label>Số lượng còn bán
          <input required type="number" inputMode="numeric" min="0" max=${MAX_STOCK} step="1" value=${d.stock}
            onInput=${(e: Event) => set({ stock: val(e) })} />
        </label>
      </div>
      <div class="row2">
        <label>Loại
          <select value=${d.category} onChange=${(e: Event) => set({ category: val(e) as CategoryId })}>
            ${CATEGORIES.map((c) => html`<option value=${c.id}>${c.label}</option>`)}
          </select>
        </label>
      </div>
      <label>Mô tả <small class="muted">(tối đa ${PRODUCT_DESC_MAX} ký tự)</small>
        <textarea rows="4" maxLength=${PRODUCT_DESC_MAX} value=${d.description}
          onInput=${(e: Event) => set({ description: (e.currentTarget as HTMLTextAreaElement).value })}></textarea>
      </label>
      <label class="check">
        <input type="checkbox" checked=${d.onCounter} disabled=${lockCounter}
          onChange=${(e: Event) => set({ onCounter: (e.currentTarget as HTMLInputElement).checked })} />
        Bày trong sạp <small class="muted">(${COUNTER_FRONT} món đầu theo thứ tự trên quầy trước, các món sau lên kệ sau lưng)</small>
        ${lockCounter && html`<small class="muted">(đã đủ ${COUNTER_MAX} món, bỏ bớt một món trước)</small>`}
      </label>
      <div class="field">Ảnh <small class="muted">(tối đa ${PRODUCT_IMAGES_MAX}, ảnh đầu tiên là ảnh chính)</small>
        ${p.product
          ? html`<${ImageManager} paths=${p.product.imagePaths} max=${PRODUCT_IMAGES_MAX}
              target=${{ kind: "product", productId: p.product.id }}
              imageBase=${p.imageBase} uploadsEnabled=${p.uploadsEnabled}
              onReorder=${(imagePaths: string[]) => patchImages({ imagePaths })}
              onRemove=${(path: string) => patchImages({ removeImagePaths: [path] })} onUploaded=${() => { void p.onImagesChanged(); }} />`
          : html`<p class="muted"><small>Lưu sản phẩm trước, rồi thêm ảnh.</small></p>`}
      </div>
      <div class="row">
        <button class="primary" disabled=${busy}>${busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" onClick=${p.onClose}>Đóng</button>
        ${msg && html`<span class=${msg.ok ? "ok" : "err"}>${msg.text}</span>`}
      </div>
    </form>`;
}
