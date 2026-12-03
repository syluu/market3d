import { h } from "./modal.ts";
import { addToCart, getCart, onCartChange, qtyInCart, replaceCart } from "./cart.ts";
import { openCheckout } from "./checkout.ts";
import { stockOf } from "./stockCache.ts";
import { MAX_QTY } from "../../shared/orders.ts";

type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

/**
 * "Còn N" + Thêm vào giỏ + Mua ngay. Popup sản phẩm (bước 4) gắn phần tử này thay cho nút "Sắp có".
 * Giỏ đã có bằng số còn trong kho → "Thêm vào giỏ" khoá, ghi "Đã có N trong giỏ"; "Mua ngay" chỉ mở giỏ.
 */
export function buyButton(stall: StallRef, product: ProductRef): HTMLElement {
  const info = h("small", { class: "buy-stock" }, "…");
  const add = h("button", { type: "button", class: "buy-add", disabled: true }, "Thêm vào giỏ");
  const now = h("button", { type: "button", class: "buy-now", disabled: true }, "Mua ngay");
  const root = h("div", { class: "buy" }, info, add, now);
  /** Số còn trong kho; undefined = chưa biết / lỗi mạng (server vẫn kiểm tra khi đặt). null = đang tải. */
  let left: number | undefined | null = null;
  let flashing = false;

  const full = () => typeof left === "number" && qtyInCart(stall.id, product.id) >= left;
  const render = () => {
    if (left === null) return;
    const inCart = qtyInCart(stall.id, product.id);
    add.disabled = left === 0 || full() || inCart >= MAX_QTY;
    now.disabled = left === 0;
    if (!flashing) add.textContent = left !== 0 && (full() || inCart >= MAX_QTY) ? `Đã có ${inCart} trong giỏ` : "Thêm vào giỏ";
  };

  const put = (): boolean => {
    const max = typeof left === "number" ? left : MAX_QTY;
    if (addToCart(stall, product, max) === "added") return true;
    const c = getCart();
    if (!confirm(`Giỏ đang có hàng của sạp "${c?.stallName}". Bỏ giỏ cũ để mua ở sạp này?`)) return false;
    replaceCart(stall, product, max);
    return true;
  };
  add.addEventListener("click", () => {
    if (full() || !put()) return;
    flashing = true;
    add.textContent = "Đã thêm ✓";
    setTimeout(() => { flashing = false; render(); }, 1200);
  });
  now.addEventListener("click", () => { if (full() || put()) openCheckout(); });

  // Giỏ đổi (bớt ở modal giỏ…) → cập nhật nút. Popup đổi sản phẩm thì phần tử này bị bỏ: tự gỡ listener lần đổi sau.
  const off = onCartChange(() => { if (root.isConnected) render(); else off(); });

  void stockOf(stall.id).then((s) => {
    left = s[product.id];
    info.textContent = left === undefined ? "" : left > 0 ? `Còn ${left}` : "Hết hàng";
    render();
  });
  return root;
}
