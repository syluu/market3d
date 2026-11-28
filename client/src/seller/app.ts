import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ApiError, api, getMe } from "../api.ts";
import { authEnabled, onAuthChange, signInWithGoogle, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import type { SellerView } from "../../../shared/seller.ts";
import { StallTab } from "./stall.ts";
import { ProductsTab } from "./products.ts";
import { MenuTab } from "./menu.ts";
import { BannerTab } from "./banner.ts";
import { SellerOrdersTab } from "./orders.ts";
import { SellerRevenueTab } from "./revenue.ts";
import { SellerPaymentTab } from "./payment.ts";
import { startPresencePing } from "./presence.ts";

type Tab = "orders" | "stall" | "products" | "menu" | "banner" | "revenue" | "payment";
const TABS: [Tab, string][] = [
  ["orders", "Đơn hàng"], ["stall", "Sạp của tôi"], ["products", "Sản phẩm"], ["menu", "Menu"], ["banner", "Banner"],
  ["revenue", "Doanh thu"], ["payment", "Thanh toán"],
];

export function App(p: { imageBase: string }) {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [data, setData] = useState<SellerView | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("orders");

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  const reload = async () => {
    try {
      setData(await api<SellerView>("/api/seller/stall"));
      setErr("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setMe(null); return; } // hết phiên → nút đăng nhập
      setErr(errMsg(e));
    }
  };
  useEffect(() => { if (me && me.stallId !== null) void reload(); }, [me?.id, me?.stallId]);
  // Đang mở trang này (và đang hiện) → người trong chợ thấy người bán online, không phải "(vắng)".
  useEffect(() => (me && me.stallId !== null ? startPresencePing() : undefined), [me?.id, me?.stallId]);

  const logout = async () => { await signOut(); setMe(null); setData(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản lý sạp</h1><p>Server chưa cấu hình đăng nhập (SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Đăng nhập bằng email Google mà admin đã gán cho sạp của bạn.</p>
      <button class="primary" onClick=${() => { void signInWithGoogle(); }}>Đăng nhập Google</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (me.stallId === null) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Tài khoản <b>${me.email}</b> chưa được gán sạp nào. Nhờ admin gán sạp cho email này.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }

  const BASE_TITLE = "Quản lý sạp – Chợ 3D";
  const view = (t: Tab) => {
    // ba tab này không cần dữ liệu sạp nên hiện ngay
    if (t === "orders") return html`<${SellerOrdersTab} baseTitle=${BASE_TITLE} />`;
    if (t === "revenue") return html`<${SellerRevenueTab} />`;
    if (t === "payment") return html`<${SellerPaymentTab} />`;
    if (!data) return html`<p class="muted">Đang tải…</p>`;
    switch (t) {
      case "stall": return html`<${StallTab} data=${data} />`;
      case "products": return html`<${ProductsTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
      case "menu": return html`<${MenuTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
      case "banner": return html`<${BannerTab} data=${data} imageBase=${p.imageBase} reload=${reload} />`;
      default: return null;
    }
  };

  return html`
    <header class="top">
      <b class="brand">Quản lý sạp</b>
      <nav>${TABS.map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => setTab(id)}>${label}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      ${me.role === "admin" && html`<a href="/admin/">Admin</a>`}
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    <main>
      ${err && html`<p class="err">${err} <button onClick=${() => { void reload(); }}>Thử lại</button></p>`}
      ${view(tab)}
    </main>`;
}
