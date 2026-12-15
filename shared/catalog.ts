import { MIN_ROWS, STALL_OFFSET_X, STALL_SPACING, type Look } from "./config.ts";

import { DEFAULT_SETTINGS, type PublicSettings } from "./settings.ts";

export { MIN_ROWS };

/** Loại sản phẩm: mỗi loại một mô hình bày trên quầy (client/src/counterModels.ts). Thứ tự = thứ tự trong form. */
export const CATEGORIES = [
  { id: "phone", label: "Điện thoại" },
  { id: "laptop", label: "Laptop" },
  { id: "headphones", label: "Tai nghe" },
  { id: "accessory", label: "Phụ kiện" },
  { id: "clothing", label: "Quần áo" },
  { id: "shoes", label: "Giày dép" },
  { id: "bag", label: "Túi xách" },
  { id: "cosmetics", label: "Mỹ phẩm" },
  { id: "book", label: "Sách" },
  { id: "toy", label: "Đồ chơi" },
  { id: "household", label: "Đồ gia dụng" },
  { id: "food", label: "Đồ ăn" },
  { id: "cake", label: "Bánh ngọt" },
  { id: "fruit", label: "Trái cây" },
  { id: "drink", label: "Đồ uống" },
  { id: "flower", label: "Hoa" },
  { id: "service", label: "Dịch vụ" },
  { id: "ticket", label: "Vé" },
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

/**
 * Số hàng cần dựng khi ô lớn nhất đang dùng là maxSlot (-1 = chưa có sạp): tối thiểu MIN_ROWS (10 ô),
 * dài thêm từng hàng (2 ô) cho tới hàng chứa ô xa nhất. Sạp mới luôn lấy ô trống nhỏ nhất
 * (server/admin/stalls.ts) nên với N sạp không chọn ô tay, dãy có đúng max(MIN_ROWS, ceil(N / 2)) hàng.
 */
export function rowsFor(maxSlot: number): number {
  return Math.max(MIN_ROWS, Math.floor(maxSlot / 2) + 1);
}

/** Như rowsFor nhưng nhận danh sách sạp (ô của từng sạp). */
export function rowsForStalls(stalls: readonly { slot: number }[]): number {
  return rowsFor(stalls.reduce((m, s) => Math.max(m, s.slot), -1));
}

// ---- Dữ liệu API dùng chung server/client ----

export type Role = "user" | "seller" | "admin";
/**
 * Quyền vào trang quản trị: "admin" = toàn quyền; "collab" = cộng tác viên (email có trong danh sách admin đặt ở tab
 * "Cộng tác viên"): vào mọi tab như admin trừ Cài đặt và Cộng tác viên; null = không có quyền.
 */
export type Staff = "admin" | "collab" | null;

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
  /**
   * Sạp nhận đặt hàng online (có người bán và đã khai tài khoản nhận tiền — shared/orders.ts acceptsOrders).
   * false → popup sản phẩm hiện "Sạp chưa nhận đặt hàng online" thay cho nút mua, giỏ không cho đặt.
   */
  acceptsOrders: boolean;
}

export interface CounterItem { productId: number; category: CategoryId; image: string | null }

export interface Catalog {
  /** Số hàng sạp đang dựng (rowsFor): tối thiểu MIN_ROWS, dài thêm theo ô xa nhất. */
  rows: number;
  stalls: CatalogStall[];
  /** Cài đặt công khai của chợ (cổng chào…), shared/settings.ts. Đổi cài đặt = catalog đổi → client tải lại. */
  settings: PublicSettings;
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
  /** Quyền vào trang quản trị (xem Staff). */
  staff: Staff;
  stallId: number | null;
  look: Look | null;
  /** false → lần đầu vào chợ, hỏi người dùng có muốn đổi tên Google không. */
  nameConfirmed: boolean;
}

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  imageBaseUrl: string;
  /** Gợi ý tên miền Google Workspace (tham số hd của Google OAuth) khi ALLOWED_EMAIL_DOMAINS có đúng một tên miền. */
  googleHd?: string;
  /** Có = đăng nhập bằng SSO công ty (Keycloak, client public + PKCE) thay cho Supabase. */
  keycloak?: KeycloakClientConfig;
  /** true = đăng nhập Google trực tiếp qua server (/auth/google/login), không qua Supabase. Keycloak được ưu tiên hơn. */
  googleLogin?: boolean;
}

/** Thông số công khai để trình duyệt đăng nhập Keycloak (không có bí mật nào). */
export interface KeycloakClientConfig {
  /** Gốc máy chủ, vd. https://sso.example.com */
  url: string;
  realm: string;
  clientId: string;
}

/** Server đã cấu hình đăng nhập (Keycloak, Google trực tiếp hoặc Supabase) chưa; chưa = ai cũng vào chợ như khách. */
export function loginConfigured(c: AppConfig): boolean {
  return !!c.keycloak || !!c.googleLogin || (!!c.supabaseUrl && !!c.supabaseAnonKey);
}

export const EMPTY_CATALOG: Catalog = { rows: MIN_ROWS, stalls: [], settings: DEFAULT_SETTINGS };
