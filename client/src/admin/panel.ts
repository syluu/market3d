import { html } from "./html.ts";
import { StallsTab } from "./stalls.ts";
import { UsersTab } from "./users.ts";
import { SettingsTab } from "./settings.ts";
import { OrdersTab } from "./orders.ts";
import { RevenueTab } from "./revenue.ts";
import { BannersTab } from "./banners.ts";
import { StageTab } from "./stage.ts";
import { AuctionsTab } from "./auctions.ts";
import { AnnouncementsTab } from "./announcements.ts";

/** Các tab quản trị — dùng chung cho trang /admin/ và ngăn kéo trong chợ (dashboard.ts). */
export type AdminTab = "stalls" | "orders" | "revenue" | "users" | "banners" | "stage" | "auctions" | "announcements" | "settings";
export const ADMIN_TABS: [AdminTab, string][] = [
  ["stalls", "Sạp"], ["orders", "Đơn hàng"], ["revenue", "Doanh thu"], ["users", "Người dùng"],
  ["banners", "Duyệt banner"], ["stage", "Sân khấu"], ["auctions", "Đấu giá"], ["announcements", "Thông báo"], ["settings", "Cài đặt"],
];

export function AdminTabView(p: { tab: AdminTab; meId: string; imageBase: string }) {
  switch (p.tab) {
    case "stalls": return html`<${StallsTab} />`;
    case "orders": return html`<${OrdersTab} />`;
    case "revenue": return html`<${RevenueTab} />`;
    case "users": return html`<${UsersTab} meId=${p.meId} />`;
    case "banners": return html`<${BannersTab} />`;
    case "stage": return html`<${StageTab} imageBase=${p.imageBase} />`;
    case "auctions": return html`<${AuctionsTab} imageBase=${p.imageBase} />`;
    case "announcements": return html`<${AnnouncementsTab} imageBase=${p.imageBase} />`;
    case "settings": return html`<${SettingsTab} imageBase=${p.imageBase} />`;
  }
}
