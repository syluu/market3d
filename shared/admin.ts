import type { Role } from "./catalog.ts";

/** Ô lớn nhất cho phép (128 ô = 64 hàng; atlas biển tên cao 64×128 = 4096 px). */
export const MAX_SLOT = 127;
export const STALL_NAME_MAX = 40;

export interface AdminStall {
  id: number;
  slot: number;
  code: string;
  name: string;
  awningColor: number;
  /** Email Google đã gán (có thể chưa đăng nhập lần nào) */
  sellerEmail: string | null;
  /** Tên hiển thị khi người bán đã đăng nhập và được nối với sạp */
  sellerName: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  stallId: number | null;
  stallCode: string | null;
}

export interface AoiStatus {
  settings: { enabled: boolean; max: number; radius: number };
  limits: { max: { min: number; max: number }; radius: { min: number; max: number } };
  online: number;
  visibleAvg: number;
}
