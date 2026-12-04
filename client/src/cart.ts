import { MAX_QTY } from "../../shared/orders.ts";

export interface CartItem { productId: number; name: string; price: number; qty: number }
/** Giỏ chỉ chứa hàng của một sạp (mỗi sạp một tài khoản nhận tiền). */
export interface Cart { stallId: number; stallName: string; items: CartItem[] }
type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

// sessionStorage: giữ giỏ qua lần chuyển hướng đăng nhập Google, mất khi đóng tab.
const KEY = "cho3d.cart";
const listeners = new Set<() => void>();

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isItem = (v: unknown): v is CartItem => {
  const i = v as Partial<CartItem> | null;
  return typeof i === "object" && i !== null && isInt(i.productId) && typeof i.name === "string"
    && typeof i.price === "number" && Number.isFinite(i.price) && i.price >= 0
    && isInt(i.qty) && i.qty >= 1 && i.qty <= MAX_QTY;
};

/** Đọc giỏ từ chuỗi đã lưu; sai cấu trúc (bị sửa tay, phiên bản cũ) → null. */
export function parseCart(raw: string | null): Cart | null {
  if (!raw) return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  const c = v as Partial<Cart> | null;
  if (typeof c !== "object" || c === null || !isInt(c.stallId) || typeof c.stallName !== "string") return null;
  if (!Array.isArray(c.items) || !c.items.length || !c.items.every(isItem)) return null;
  return { stallId: c.stallId, stallName: c.stallName, items: c.items.map((i) => ({ productId: i.productId, name: i.name, price: i.price, qty: i.qty })) };
}

function load(): Cart | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    const c = parseCart(raw);
    if (raw !== null && !c) sessionStorage.removeItem(KEY); // giỏ hỏng: bỏ đi để chợ vẫn chạy
    return c;
  } catch { return null; }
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

/** Số món `productId` của sạp `stallId` đang có trong giỏ (giỏ của sạp khác → 0). */
export function qtyInCart(stallId: number, productId: number): number {
  if (!cart || cart.stallId !== stallId) return 0;
  return cart.items.find((i) => i.productId === productId)?.qty ?? 0;
}

/** Thêm một món; `max` = số còn trong kho (không biết → chỉ giới hạn MAX_QTY). */
export function addToCart(stall: StallRef, p: ProductRef, max = MAX_QTY): "added" | "other-stall" {
  if (cart && cart.stallId !== stall.id) return "other-stall";
  if (!cart) cart = { stallId: stall.id, stallName: stall.name, items: [] };
  const it = cart.items.find((i) => i.productId === p.id);
  if (it) it.qty = Math.max(1, Math.min(MAX_QTY, max, it.qty + 1));
  else cart.items.push({ productId: p.id, name: p.name, price: p.price, qty: 1 });
  changed();
  return "added";
}

/** Bỏ giỏ cũ (của sạp khác) rồi thêm món này. */
export function replaceCart(stall: StallRef, p: ProductRef, max = MAX_QTY) {
  cart = null;
  addToCart(stall, p, max);
}

/** Có dòng nào đặt nhiều hơn số còn trong kho (món không biết tồn kho thì bỏ qua: server vẫn kiểm tra). */
export function overStock(items: readonly CartItem[], stock: Record<number, number>): boolean {
  return items.some((i) => stock[i.productId] !== undefined && i.qty > stock[i.productId]);
}

/**
 * Giảm số lượng các dòng về số còn trong kho. Món đã hết hẳn (còn 0) giữ nguyên dòng để người mua thấy và tự bỏ
 * (nút Đặt hàng khóa trong lúc còn dòng vượt kho). Trả true nếu có dòng bị giảm.
 */
export function clampToStock(stock: Record<number, number>): boolean {
  if (!cart) return false;
  let reduced = false;
  cart.items = cart.items.map((i) => {
    const left = stock[i.productId];
    if (left === undefined || left < 1 || i.qty <= left) return i;
    reduced = true;
    return { ...i, qty: left };
  });
  if (reduced) changed();
  return reduced;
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

/**
 * Sạp có nhận đặt hàng online không (cờ CatalogStall.acceptsOrders). main.ts gắn hàm đọc catalog hiện tại và gọi lại
 * mỗi lần catalog đổi; chưa gắn / sạp không có trong catalog → coi như nhận (server vẫn kiểm tra khi đặt).
 */
let acceptsOf: (stallId: number) => boolean | undefined = () => undefined;
export function setOrderGate(fn: (stallId: number) => boolean | undefined): void {
  acceptsOf = fn;
  for (const l of listeners) l(); // nút mua / giỏ đang mở cập nhật theo
}
export const stallAcceptsOrders = (stallId: number): boolean => acceptsOf(stallId) !== false;

export function onCartChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
