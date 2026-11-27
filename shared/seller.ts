import type { CategoryId } from "./catalog.ts";

export const PRODUCT_NAME_MAX = 80;
export const PRODUCT_DESC_MAX = 2000;
/** Giá (đồng) là số nguyên 0…1 tỷ. */
export const PRICE_MAX = 1_000_000_000;
/** Spec không nêu; chặn để danh sách và Storage không phình vô hạn. */
export const PRODUCTS_MAX = 100;
export const PRODUCT_IMAGES_MAX = 10;
export const MENU_IMAGES_MAX = 5;
/** Số món tối đa bày trên quầy mỗi sạp. */
export const COUNTER_MAX = 5;
/** Giới hạn mỗi file (khớp file_size_limit của bucket). */
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const IMAGE_FULL_PX = 1600;
export const IMAGE_THUMB_PX = 400;
export const IMAGE_QUALITY = 0.82;

/** Mỗi ảnh là hai file `<uuid>.webp` và `<uuid>_s.webp`. DB chỉ lưu đường dẫn bản lớn. */
export const thumbPath = (path: string) => path.replace(/\.webp$/, "_s.webp");

export function formatVnd(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(n) + " ₫";
}

export interface SellerProduct {
  id: number;
  name: string;
  price: number;
  description: string;
  category: CategoryId;
  /** Đường dẫn trong bucket public-images; phần tử đầu là ảnh chính. */
  imagePaths: string[];
  onCounter: boolean;
}

export type BannerStatus = "none" | "pending" | "approved" | "rejected";

export interface SellerStall {
  id: number;
  slot: number;
  code: string;
  name: string;
  awningColor: number;
  version: number;
  menuPaths: string[];
  bannerStatus: BannerStatus;
  bannerRejectReason: string | null;
}

/** GET /api/seller/stall */
export interface SellerView {
  stall: SellerStall;
  products: SellerProduct[];
  /** false = server chưa có SUPABASE_SERVICE_ROLE_KEY → không upload được ảnh. */
  uploads: boolean;
}

/**
 * Body tạo/sửa sản phẩm sau khi kiểm tra. Chỉ dùng khi sửa: imagePaths = đổi thứ tự (phải là hoán vị
 * của danh sách hiện có), removeImagePaths = bớt đúng những ảnh này.
 */
export interface ProductInput {
  name?: string;
  price?: number;
  description?: string;
  category?: CategoryId;
  onCounter?: boolean;
  imagePaths?: string[];
  removeImagePaths?: string[];
}

/** PUT /api/seller/menu: đúng một trong hai. */
export type MenuEdit = { paths: string[]; remove?: undefined } | { remove: string[]; paths?: undefined };

export type UploadTarget = { kind: "product"; productId: number } | { kind: "menu" };
export type UploadConfirm = UploadTarget & { path: string };

/** POST /api/uploads → vé upload: đường dẫn + signed URL cho bản lớn và bản nhỏ. */
export interface UploadTicket {
  path: string;
  uploadUrl: string;
  thumbUploadUrl: string;
}
