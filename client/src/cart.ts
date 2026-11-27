import { MAX_QTY } from "../../shared/orders.ts";

export interface CartItem { productId: number; name: string; price: number; qty: number }
/** Giỏ chỉ chứa hàng của một sạp (mỗi sạp một tài khoản nhận tiền). */
export interface Cart { stallId: number; stallName: string; items: CartItem[] }
type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

// sessionStorage: giữ giỏ qua lần chuyển hướng đăng nhập Google, mất khi đóng tab.
const KEY = "cho3d.cart";
const listeners = new Set<() => void>();

function load(): Cart | null {
  try { const s = sessionStorage.getItem(KEY); return s ? (JSON.parse(s) as Cart) : null; } catch { return null; }
}
let cart: Cart | null = load();

function changed() {
  try {
    if (cart) sessionStorage.setItem(KEY, JSON.stringify(cart));
    else sessionStorage.removeItem(KEY);
  } catch { /* bỏ qua: chế độ riêng tư hoặc môi trường test */ }
  for (const fn of listeners) fn();
}

export const getCart = (): Cart | null => cart;
export const cartCount = (): number => cart?.items.reduce((s, i) => s + i.qty, 0) ?? 0;

export function addToCart(stall: StallRef, p: ProductRef): "added" | "other-stall" {
  if (cart && cart.stallId !== stall.id) return "other-stall";
  if (!cart) cart = { stallId: stall.id, stallName: stall.name, items: [] };
  const it = cart.items.find((i) => i.productId === p.id);
  if (it) it.qty = Math.min(MAX_QTY, it.qty + 1);
  else cart.items.push({ productId: p.id, name: p.name, price: p.price, qty: 1 });
  changed();
  return "added";
}

/** Bỏ giỏ cũ (của sạp khác) rồi thêm món này. */
export function replaceCart(stall: StallRef, p: ProductRef) {
  cart = null;
  addToCart(stall, p);
}

export function setQty(productId: number, qty: number) {
  if (!cart) return;
  cart.items = qty <= 0
    ? cart.items.filter((i) => i.productId !== productId)
    : cart.items.map((i) => (i.productId === productId ? { ...i, qty: Math.min(MAX_QTY, qty) } : i));
  if (!cart.items.length) cart = null;
  changed();
}

export function clearCart() {
  cart = null;
  changed();
}

export function onCartChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
