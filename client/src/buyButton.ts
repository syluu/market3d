import { h } from "./modal.ts";
import { addToCart, getCart, replaceCart } from "./cart.ts";
import { openCheckout } from "./checkout.ts";
import { stockOf } from "./stockCache.ts";

type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

/** "Còn N" + Thêm vào giỏ + Mua ngay. Popup sản phẩm (bước 4) gắn phần tử này thay cho nút "Sắp có". */
export function buyButton(stall: StallRef, product: ProductRef): HTMLElement {
  const info = h("small", { class: "buy-stock" }, "…");
  const add = h("button", { type: "button", class: "buy-add", disabled: true }, "Thêm vào giỏ");
  const now = h("button", { type: "button", class: "buy-now", disabled: true }, "Mua ngay");

  const put = (): boolean => {
    if (addToCart(stall, product) === "added") return true;
    const c = getCart();
    if (!confirm(`Giỏ đang có hàng của sạp "${c?.stallName}". Bỏ giỏ cũ để mua ở sạp này?`)) return false;
    replaceCart(stall, product);
    return true;
  };
  add.addEventListener("click", () => {
    if (!put()) return;
    add.textContent = "Đã thêm ✓";
    setTimeout(() => { add.textContent = "Thêm vào giỏ"; }, 1200);
  });
  now.addEventListener("click", () => { if (put()) openCheckout(); });

  void stockOf(stall.id).then((s) => {
    const left = s[product.id];
    if (left === undefined) { info.textContent = ""; add.disabled = now.disabled = false; return; } // lỗi mạng: server vẫn kiểm tra
    info.textContent = left > 0 ? `Còn ${left}` : "Hết hàng";
    add.disabled = now.disabled = left <= 0;
  });
  return h("div", { class: "buy" }, info, add, now);
}
