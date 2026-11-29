import { useEffect, useState } from "preact/hooks";
import { html } from "./html.ts";
import { getMe } from "../api.ts";
import { authEnabled, onAuthChange, signInWithGoogle, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import { StallsTab } from "./stalls.ts";
import { UsersTab } from "./users.ts";
import { SettingsTab } from "./settings.ts";
import { OrdersTab } from "./orders.ts";
import { RevenueTab } from "./revenue.ts";
import { BannersTab } from "./banners.ts";
import { StageTab } from "./stage.ts";

type Tab = "stalls" | "orders" | "revenue" | "users" | "banners" | "stage" | "settings";
const TABS: [Tab, string][] = [
  ["stalls", "Sạp"], ["orders", "Đơn hàng"], ["revenue", "Doanh thu"], ["users", "Người dùng"],
  ["banners", "Duyệt banner"], ["stage", "Sân khấu"], ["settings", "Cài đặt"],
];

export function App({ imageBase = "" }: { imageBase?: string }) {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("stalls");

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  const logout = async () => { await signOut(); setMe(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản trị chợ 3D</h1><p>Server chưa cấu hình đăng nhập (SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <button class="primary" onClick=${() => { void signInWithGoogle(); }}>Đăng nhập Google</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (me.role !== "admin") {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <p>Tài khoản <b>${me.email}</b> không có quyền admin.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }
  return html`
    <header class="top">
      <b class="brand">Quản trị chợ 3D</b>
      <nav>${TABS.map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => setTab(id)}>${label}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    <main>${view(tab, me.id, imageBase)}</main>`;
}

function view(tab: Tab, meId: string, imageBase: string) {
  switch (tab) {
    case "stalls": return html`<${StallsTab} />`;
    case "orders": return html`<${OrdersTab} />`;
    case "revenue": return html`<${RevenueTab} />`;
    case "users": return html`<${UsersTab} meId=${meId} />`;
    case "banners": return html`<${BannersTab} />`;
    case "stage": return html`<${StageTab} imageBase=${imageBase} />`;
    case "settings": return html`<${SettingsTab} />`;
  }
}
