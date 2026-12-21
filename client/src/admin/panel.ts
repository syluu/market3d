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
import { BroadcastCard } from "./broadcast.ts";
import { EventsTab } from "./events.ts";
import { StreetBannersCard } from "./streetBanners.ts";
import { DonationsTab } from "./donations.ts";
import { CollabsTab } from "./collabs.ts";
import { RentalsTab } from "./rentals.ts";
import { AuditTab } from "./audit.ts";
import { GamesTab } from "./games.ts";
import type { Staff } from "../../../shared/catalog.ts";

/** Các tab quản trị — dùng chung cho trang /admin/ và ngăn kéo trong chợ (dashboard.ts). */
export type AdminTab = "stalls" | "rentals" | "orders" | "revenue" | "users" | "banners" | "stage" | "auctions" | "donations" | "announcements" | "events" | "games" | "settings" | "collabs" | "audit";
export const ADMIN_TABS: [AdminTab, string][] = [
  ["stalls", "Sạp"], ["rentals", "Thuê sạp"], ["orders", "Đơn hàng"], ["revenue", "Doanh thu"], ["users", "Người dùng"],
  ["banners", "Duyệt banner"], ["stage", "Sân khấu"], ["auctions", "Đấu giá"], ["donations", "Ủng hộ"], ["announcements", "Thông báo"], ["events", "Sự kiện"], ["games", "Trò chơi"], ["settings", "Cài đặt"],
  ["collabs", "Cộng tác viên"], ["audit", "Nhật ký"],
];
/** Tab chỉ admin thấy; cộng tác viên thấy các tab còn lại (server cũng chặn các thao tác này). */
const ADMIN_ONLY: readonly AdminTab[] = ["settings", "collabs", "audit"];
export const isAdminTab = (v: unknown): v is AdminTab => ADMIN_TABS.some(([id]) => id === v);
export const adminTabsFor = (staff: Staff): [AdminTab, string][] =>
  staff === "admin" ? ADMIN_TABS : ADMIN_TABS.filter(([id]) => !ADMIN_ONLY.includes(id));

export function AdminTabView(p: { tab: AdminTab; meId: string; imageBase: string; staff: Staff }) {
  if (p.staff !== "admin" && ADMIN_ONLY.includes(p.tab)) return html`<p class="err">Chỉ admin mới vào được mục này.</p>`;
  switch (p.tab) {
    case "stalls": return html`<${StallsTab} staff=${p.staff} />`;
    case "rentals": return html`<${RentalsTab} />`;
    case "orders": return html`<${OrdersTab} canDelete=${p.staff === "admin"} />`;
    case "revenue": return html`<${RevenueTab} />`;
    case "users": return html`<${UsersTab} meId=${p.meId} staff=${p.staff} />`;
    case "banners": return html`<${BannersTab} />`;
    case "stage": return html`<${StageTab} imageBase=${p.imageBase} />`;
    case "auctions": return html`<${AuctionsTab} imageBase=${p.imageBase} />`;
    case "donations": return html`<${DonationsTab} canDelete=${p.staff === "admin"} />`;
    case "announcements": return html`<${BroadcastCard} /><${AnnouncementsTab} imageBase=${p.imageBase} /><${StreetBannersCard} imageBase=${p.imageBase} />`;
    case "events": return html`<${EventsTab} />`;
    case "games": return html`<${GamesTab} />`;
    case "settings": return html`<${SettingsTab} imageBase=${p.imageBase} />`;
    case "collabs": return html`<${CollabsTab} />`;
    case "audit": return html`<${AuditTab} />`;
  }
}
