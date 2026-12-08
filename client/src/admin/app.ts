import { useEffect, useState } from "preact/hooks";
import { html } from "./html.ts";
import { getMe } from "../api.ts";
import { authEnabled, loginName, onAuthChange, signIn, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import { AdminTabView, adminTabsFor, type AdminTab } from "./panel.ts";
import { confirmDiscard, guardUnload } from "./dirty.ts";
import { tabLabel, usePendingCounts } from "./pendingCounts.ts";
import { staffTitle } from "../../../shared/admin.ts";

/** Trang riêng /admin/. Trong chợ, admin mở cùng các tab này ở ngăn kéo bên phải (dashboard.ts). */
export function App({ imageBase = "" }: { imageBase?: string }) {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [tab, setTab] = useState<AdminTab>("stalls");
  const counts = usePendingCounts(tab, !!me?.staff);
  // Còn thay đổi chưa lưu (Thông báo, Sân khấu…) → hỏi trước khi rời / tải lại trang.
  useEffect(() => guardUnload(), []);
  const pick = (id: AdminTab) => { if (id !== tab && confirmDiscard("Còn thay đổi chưa lưu, vẫn chuyển tab?")) setTab(id); };

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  // Tab trình duyệt: cộng tác viên thấy "Quản lý chợ", admin "Quản trị chợ".
  useEffect(() => { document.title = `${staffTitle(me?.staff)} – Chợ 3D`; }, [me?.staff]);
  const logout = async () => { if (!confirmDiscard("Còn thay đổi chưa lưu, vẫn đăng xuất?")) return; await signOut(); setMe(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản trị chợ 3D</h1><p>Server chưa cấu hình đăng nhập (KC_ISSUER hoặc SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <button class="primary" onClick=${() => { void signIn(); }}>Đăng nhập ${loginName()}</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (!me.staff) {
    return html`<main class="center">
      <h1>Quản trị chợ 3D</h1>
      <p>Tài khoản <b>${me.email}</b> không có quyền quản trị (admin / cộng tác viên).</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }
  return html`
    <header class="top">
      <b class="brand">${staffTitle(me.staff)} 3D${me.staff === "collab" ? html` <small class="muted">· Cộng tác viên</small>` : ""}</b>
      <nav>${adminTabsFor(me.staff).map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => pick(id)}>${tabLabel(id, label, counts)}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    <main><${AdminTabView} tab=${tab} meId=${me.id} imageBase=${imageBase} staff=${me.staff} /></main>`;
}
