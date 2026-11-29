import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ApiError, api } from "../api.ts";
import type { SellerView } from "../../../shared/seller.ts";
import { StallTab } from "./stall.ts";
import { ProductsTab } from "./products.ts";
import { MenuTab } from "./menu.ts";
import { BannerTab } from "./banner.ts";
import { SellerOrdersTab } from "./orders.ts";
import { SellerRevenueTab } from "./revenue.ts";
import { SellerPaymentTab } from "./payment.ts";

/** Các tab quản lý sạp — dùng chung cho trang /seller/ và ngăn kéo trong chợ (dashboard.ts). */
export type SellerTab = "orders" | "stall" | "products" | "menu" | "banner" | "revenue" | "payment";
export const SELLER_TABS: [SellerTab, string][] = [
  ["orders", "Đơn hàng"], ["stall", "Sạp của tôi"], ["products", "Sản phẩm"], ["menu", "Menu"], ["banner", "Banner"],
  ["revenue", "Doanh thu"], ["payment", "Thanh toán"],
];

/**
 * Dữ liệu sạp của người bán (`/api/seller/stall`). `key` đổi (người dùng / sạp khác) thì tải lại; null = chưa tải.
 * 401 → gọi onUnauthorized (hết phiên).
 */
export function useSellerData(key: string | null, onUnauthorized: () => void) {
  const [data, setData] = useState<SellerView | null>(null);
  const [err, setErr] = useState("");
  const reload = async () => {
    try {
      setData(await api<SellerView>("/api/seller/stall"));
      setErr("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onUnauthorized(); return; }
      setErr(errMsg(e));
    }
  };
  useEffect(() => { if (key !== null) void reload(); else setData(null); }, [key]);
  return { data, err, reload };
}

export function SellerTabView(p: {
  tab: SellerTab; data: SellerView | null; err: string; imageBase: string; baseTitle: string; reload: () => Promise<void>;
}) {
  const errBox = p.err && html`<p class="err">${p.err} <button onClick=${() => { void p.reload(); }}>Thử lại</button></p>`;
  const body = (() => {
    // ba tab này không cần dữ liệu sạp nên hiện ngay
    if (p.tab === "orders") return html`<${SellerOrdersTab} baseTitle=${p.baseTitle} />`;
    if (p.tab === "revenue") return html`<${SellerRevenueTab} />`;
    if (p.tab === "payment") return html`<${SellerPaymentTab} />`;
    if (!p.data) return html`<p class="muted">Đang tải…</p>`;
    switch (p.tab) {
      case "stall": return html`<${StallTab} data=${p.data} />`;
      case "products": return html`<${ProductsTab} data=${p.data} imageBase=${p.imageBase} reload=${p.reload} />`;
      case "menu": return html`<${MenuTab} data=${p.data} imageBase=${p.imageBase} reload=${p.reload} />`;
      case "banner": return html`<${BannerTab} data=${p.data} imageBase=${p.imageBase} reload=${p.reload} />`;
      default: return null;
    }
  })();
  return html`${errBox}${body}`;
}
