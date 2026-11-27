import { h } from "./modal.ts";
import { addToCart, getCart, replaceCart } from "./cart.ts";
import { openCheckout } from "./checkout.ts";
import { stallStock } from "./orders/api.ts";

// Cache tồn kho 10 giây mỗi sạp: lật qua lại các sản phẩm không gọi API liên tục.
const cache = new Map<number, { at: number; stock: Promise<Record<number, number>> }>();
function stockOf(stallId: number) {
  const c = cache.get(stallId);
  if (c && Date.now() - c.at < 10_000) return c.stock;
  const stock = stallStock(stallId).catch(() => {
    if (cache.get(stallId)?.stock === stock) cache.delete(stallId); // lỗi thì không giữ trong cache
    return {} as Record<number, number>;
  });
  cache.set(stallId, { at: Date.now(), stock });
  return stock;
}

/** Bỏ cache tồn kho của sạp (sau khi đặt hàng, tồn kho đã đổi). */
export function invalidateStock(stallId: number) {
  cache.delete(stallId);
}

type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

/** "Còn N" + Thêm vào giỏ + Mua ngay. Popup sản phẩm (bước 4) gắn phần tử này thay cho nút "Sắp có". */
export function buyButton(stall: StallRef, product: ProductRef): HTMLElement {
  const info = h("small", { class: "buy-stock" }, "…");
  const add = h("button", { type: "button", disabled: true }, "Thêm vào giỏ");
  const now = h("button", { type: "button", class: "primary", disabled: true }, "Mua ngay");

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
