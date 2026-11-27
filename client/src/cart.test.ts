import { beforeEach, expect, it } from "vitest";
import { addToCart, cartCount, clearCart, getCart, onCartChange, parseCart, replaceCart, setQty } from "./cart.ts";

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

it("setQty 0 xoá món; hết món thì giỏ rỗng; báo thay đổi", () => {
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
