import { STALL_OFFSET_X, STALL_SPACING, STALLS_PER_SIDE, type Look } from "./config.ts";

/** Dãy chợ luôn có ít nhất chừng này hàng (mỗi hàng 2 ô: A bên trái, B bên phải). */
export const MIN_ROWS = STALLS_PER_SIDE;

export const CATEGORIES = [
  { id: "phone", label: "Điện thoại" },
  { id: "headphones", label: "Tai nghe" },
  { id: "laptop", label: "Laptop" },
  { id: "food", label: "Đồ ăn" },
  { id: "drink", label: "Đồ uống" },
  { id: "toy", label: "Đồ chơi" },
  { id: "clothing", label: "Quần áo" },
  { id: "other", label: "Khác" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];

export function isCategory(v: unknown): v is CategoryId {
  return typeof v === "string" && CATEGORIES.some((c) => c.id === v);
}

export interface SlotPos {
  slot: number;
  /** -1 = bên trái (A), 1 = bên phải (B) */
  side: -1 | 1;
  row: number;
  x: number;
  z: number;
  code: string;
}

/** Ô 0=A01, 1=B01, 2=A02, 3=B02… Server và client dùng chung công thức này. */
export function slotPosition(slot: number): SlotPos {
  if (!Number.isInteger(slot) || slot < 0) throw new Error(`slot không hợp lệ: ${slot}`);
  const side = slot % 2 === 0 ? -1 : 1;
  const row = Math.floor(slot / 2);
  return {
    slot, side, row,
    x: side * STALL_OFFSET_X,
    z: row * STALL_SPACING,
    code: `${side < 0 ? "A" : "B"}${String(row + 1).padStart(2, "0")}`,
  };
}

/** Số hàng cần dựng khi ô lớn nhất đang dùng là maxSlot (-1 = chưa có sạp). */
export function rowsFor(maxSlot: number): number {
  return Math.max(MIN_ROWS, Math.floor(maxSlot / 2) + 1);
}

// ---- Dữ liệu API dùng chung server/client ----

export type Role = "user" | "seller" | "admin";

export interface CatalogStall {
  id: number;
  slot: number;
  name: string;
  /** Chỉ số vào AWNING_COLORS */
  awningColor: number;
  seller: { name: string; look: Look | null } | null;
  bannerUrl: string | null;
  /**
   * Đồ bày trên quầy theo thứ tự người bán sắp. `image`: ảnh đầu tiên của sản phẩm, là đường dẫn trong bucket
   * (chưa ghép AppConfig.imageBaseUrl, để catalog gửi cho mọi người nhỏ hơn); null nếu chưa có ảnh.
   */
  counter: CounterItem[];
  version: number;
}

export interface CounterItem { productId: number; category: CategoryId; image: string | null }

export interface Catalog {
  rows: number;
  stalls: CatalogStall[];
}

export interface ProductView {
  id: number;
  name: string;
  price: number;
  description: string;
  category: CategoryId;
  images: string[];
}

export interface StallDetail extends CatalogStall {
  menu: string[];
  products: ProductView[];
}

export interface MeView {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  stallId: number | null;
  look: Look | null;
  /** false → lần đầu vào chợ, hỏi người dùng có muốn đổi tên Google không. */
  nameConfirmed: boolean;
}

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  imageBaseUrl: string;
}

export const EMPTY_CATALOG: Catalog = { rows: MIN_ROWS, stalls: [] };
