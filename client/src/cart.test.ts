import { beforeEach, expect, it } from "vitest";
import {
  addToCart, cartCount, clampToStock, clearCart, getCart, onCartChange, overStock, parseCart, qtyInCart, replaceCart, setOrderGate,
  setQty, stallAcceptsOrders,
} from "./cart.ts";

const A = { id: 1, name: "Sạp A" };
const B = { id: 2, name: "Sạp B" };
const tea = { id: 10, name: "Trà", price: 30000 };
const cake = { id: 11, name: "Bánh", price: 20000 };

beforeEach(() => clearCart());

it("gộp số lượng cùng món, đếm tổng", () => {
  addToCart(A, tea); addToCart(A, tea); addToCart(A, cake);
  expect(cartCount()).toBe(3);
  expect(getCart()).toMatchObject({ stallId: 1, stallName: "Sạp A", items: [{ productId: 10, qty: 2 }, { productId: 11, qty: 1 }] });
});

it("món của sạp khác → other-stall; replaceCart đổi sang sạp mới", () => {
  addToCart(A, tea);
  expect(addToCart(B, cake)).toBe("other-stall");
  expect(getCart()!.stallId).toBe(1);
  replaceCart(B, cake);
  expect(getCart()).toMatchObject({ stallId: 2, items: [{ productId: 11, qty: 1 }] });
});

it("setQty 0 xóa món; hết món thì giỏ rỗng; báo thay đổi", () => {
  let n = 0;
  const off = onCartChange(() => n++);
  addToCart(A, tea);
  setQty(10, 5);
  expect(getCart()!.items[0].qty).toBe(5);
  setQty(10, 0);
  expect(getCart()).toBeNull();
  expect(n).toBe(3);
  off();
});

it("không quá 99 mỗi món", () => {
  addToCart(A, tea);
  setQty(10, 500);
  expect(getCart()!.items[0].qty).toBe(99);
});

it("parseCart: nhận giỏ hợp lệ, bỏ JSON hỏng và sai cấu trúc", () => {
  const ok = { stallId: 1, stallName: "Sạp A", items: [{ productId: 10, name: "Trà", price: 30000, qty: 2 }] };
  expect(parseCart(JSON.stringify(ok))).toEqual(ok);
  expect(parseCart(null)).toBeNull();
  expect(parseCart("")).toBeNull();
  expect(parseCart("{not json")).toBeNull();
  expect(parseCart("null")).toBeNull();
  expect(parseCart("[]")).toBeNull();
  expect(parseCart('{"stallId":1}')).toBeNull();
  const bad = (patch: object) => parseCart(JSON.stringify({ ...ok, ...patch }));
  expect(bad({ stallId: "1" })).toBeNull();
  expect(bad({ stallId: 1.5 })).toBeNull();
  expect(bad({ stallName: 3 })).toBeNull();
  expect(bad({ items: [] })).toBeNull();
  expect(bad({ items: "x" })).toBeNull();
  const item = (patch: object) => bad({ items: [{ ...ok.items[0], ...patch }] });
  expect(item({ productId: "10" })).toBeNull();
  expect(item({ name: null })).toBeNull();
  expect(item({ price: -1 })).toBeNull();
  expect(item({ price: "5" })).toBeNull();
  expect(item({ qty: 0 })).toBeNull();
  expect(item({ qty: 100 })).toBeNull();
  expect(item({ qty: 1.5 })).toBeNull();
  expect(bad({ items: [null] })).toBeNull();
});

it("thêm vào giỏ không vượt số còn trong kho; qtyInCart theo đúng sạp", () => {
  addToCart(A, tea, 2); addToCart(A, tea, 2); addToCart(A, tea, 2);
  expect(qtyInCart(1, 10)).toBe(2);
  expect(qtyInCart(2, 10)).toBe(0);
  replaceCart(B, cake, 1);
  expect(qtyInCart(2, 11)).toBe(1);
});

it("clampToStock giảm dòng về số còn lại, giữ dòng hết hàng; overStock nhận ra dòng vượt kho", () => {
  addToCart(A, tea); setQty(10, 5);
  addToCart(A, cake); setQty(11, 3);
  expect(overStock(getCart()!.items, { 10: 2, 11: 0 })).toBe(true);
  expect(clampToStock({ 10: 2, 11: 0 })).toBe(true);
  expect(getCart()!.items).toMatchObject([{ productId: 10, qty: 2 }, { productId: 11, qty: 3 }]);
  expect(overStock(getCart()!.items, { 10: 2, 11: 0 })).toBe(true); // món hết hàng: người mua tự bỏ
  setQty(11, 0);
  expect(overStock(getCart()!.items, { 10: 2, 11: 0 })).toBe(false);
  expect(clampToStock({ 10: 2 })).toBe(false);
  expect(overStock(getCart()!.items, {})).toBe(false); // không biết tồn kho: để server kiểm tra
});

it("cờ nhận đặt hàng: chưa gắn / sạp lạ → coi như nhận; false → chặn; gắn lại thì báo giỏ cập nhật", () => {
  setOrderGate(() => undefined);
  expect(stallAcceptsOrders(1)).toBe(true);
  let n = 0;
  const off = onCartChange(() => n++);
  const accepts = new Map([[1, true], [2, false]]);
  setOrderGate((id) => accepts.get(id));
  expect(n).toBe(1); // nút mua / giỏ đang mở vẽ lại theo cờ mới
  expect(stallAcceptsOrders(1)).toBe(true);
  expect(stallAcceptsOrders(2)).toBe(false);
  expect(stallAcceptsOrders(3)).toBe(true); // không có trong catalog: server vẫn kiểm tra khi đặt
  off();
  setOrderGate(() => undefined);
});
