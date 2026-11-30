import type { MeView } from "../../shared/catalog.ts";

/** Ngăn kéo nào: quản trị chợ (admin) hay quản lý sạp (người bán). */
export type DashMode = "admin" | "seller";

type DrawerModule = typeof import("./dashboard/drawer.ts");
let mod: DrawerModule | null = null;
let loading: Promise<DrawerModule> | null = null;

/** Tải phần ngăn kéo (Preact + các tab quản trị) lần đầu cần tới; người mua không bao giờ tải. */
function load(): Promise<DrawerModule> {
  loading ??= import("./dashboard/drawer.ts").then((m) => (mod = m)).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Mở ngăn kéo bên phải (đang mở thì chuyển sang chế độ này). Bấm lại đúng nút đang mở thì đóng. */
export async function toggleDashboard(mode: DashMode, me: MeView, imageBase: string, anonKey: string): Promise<void> {
  const m = await load();
  if (m.openMode() === mode) { m.close(); return; }
  if (!m.allowed(mode, me)) return;
  m.open(mode, me, imageBase, anonKey);
}

/** Thông tin người dùng đổi (vd. admin vừa gỡ sạp của mình): ngăn kéo tự cập nhật hoặc đóng. */
export function dashboardMeChanged(me: MeView | null): void {
  mod?.updateMe(me);
}

export const dashboardOpen = () => mod?.isOpen() ?? false;

/** Bấm popup báo đơn: mở ngăn kéo Quản lý sạp ở tab Đơn hàng (đang mở thì chỉ chuyển tab, không đóng). */
export async function showSellerOrders(me: MeView, imageBase: string, anonKey: string): Promise<void> {
  const m = await load();
  m.showSellerOrders(me, imageBase, anonKey);
}
