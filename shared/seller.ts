import type { CategoryId } from "./catalog.ts";

export const PRODUCT_NAME_MAX = 80;
export const PRODUCT_DESC_MAX = 2000;
/** Giá (đồng) là số nguyên 0…1 tỷ. */
export const PRICE_MAX = 1_000_000_000;
/** Spec không nêu; chặn để danh sách và Storage không phình vô hạn. */
export const PRODUCTS_MAX = 100;
export const PRODUCT_IMAGES_MAX = 10;
export const MENU_IMAGES_MAX = 5;
/** Số món bày được mỗi sạp: COUNTER_FRONT món đầu (theo thứ tự sắp) trên quầy trước mặt người bán, phần còn lại trên kệ sau lưng. */
export const COUNTER_MAX = 10;
/** Số món trên quầy trước; từ món thứ COUNTER_FRONT + 1 lên kệ sau lưng người bán (client/src/counterLayout.ts). */
export const COUNTER_FRONT = 5;
/** Giới hạn mỗi file (khớp file_size_limit của bucket). */
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const IMAGE_FULL_PX = 1600;
export const IMAGE_THUMB_PX = 400;
export const IMAGE_QUALITY = 0.82;
/** Banner: cắt giữa theo tỉ lệ rộng:cao = 2:1. Bản lớn có cạnh ngang ≤ IMAGE_FULL_PX, bản nhỏ đúng 400×200 (chợ 3D dùng bản nhỏ). */
export const BANNER_RATIO = 2;
/** Lý do từ chối banner (admin nhập, người bán đọc). */
export const BANNER_REASON_MAX = 200;
/** Hạn của signed URL xem trước banner chờ duyệt, tính bằng giây. */
export const BANNER_PREVIEW_TTL_S = 600;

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
  /** Số còn bán được (tồn kho). */
  stock: number;
}

export type BannerStatus = "none" | "pending" | "approved" | "rejected";
/** Banner của sạp, cho trang người bán. */
export interface SellerBanner {
  status: BannerStatus;
  /** Banner đang hiện trong chợ (bucket public-images, client ghép imageBase). null = chưa có. */
  path: string | null;
  /** Bản chờ duyệt (bucket riêng tư): signed URL hạn 10 phút. null khi không có bản chờ, hoặc server thiếu khóa Storage. */
  pendingUrl: string | null;
  pendingThumbUrl: string | null;
  /** Lý do admin từ chối bản gần nhất (status = rejected). */
  rejectReason: string | null;
}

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
  banner: SellerBanner;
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
  /** Tồn kho 0–MAX_STOCK */
  stock?: number;
  imagePaths?: string[];
  removeImagePaths?: string[];
}

/** PUT /api/seller/menu: đúng một trong hai. */
export type MenuEdit = { paths: string[]; remove?: undefined } | { remove: string[]; paths?: undefined };

export type UploadTarget = { kind: "product"; productId: number } | { kind: "menu" };
export type UploadConfirm = UploadTarget & { path: string };
/** Banner không gắn với sản phẩm/menu và vào bucket `pending`, nên tách khỏi UploadTarget (uploads.ts giữ nguyên). */
export type BannerTarget = { kind: "banner" };
/** POST /api/uploads và /api/uploads/confirm nhận cả ba loại. */
export type UploadRequest = UploadTarget | BannerTarget;

/** POST /api/uploads → vé upload: đường dẫn + signed URL cho bản lớn và bản nhỏ. */
export interface UploadTicket {
  path: string;
  uploadUrl: string;
  thumbUploadUrl: string;
  /** Chỉ có khi kho là S3/MinIO: field của presigned POST (xem putFile ở client/src/ui/upload.ts). */
  uploadFields?: Record<string, string>;
  thumbUploadFields?: Record<string, string>;
}
