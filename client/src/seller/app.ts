import { useEffect, useState } from "preact/hooks";
import { html } from "../admin/html.ts";
import { getMe } from "../api.ts";
import { authEnabled, loginName, onAuthChange, signIn, signOut } from "../auth.ts";
import type { MeView } from "../../../shared/catalog.ts";
import { SELLER_TABS, SellerTabView, useSellerData, type SellerTab } from "./panel.ts";
import { staffTitle } from "../../../shared/admin.ts";
import { startPresencePing } from "./presence.ts";
import { parseManageParam, setManagedStall } from "../manageStall.ts";

/** /seller/?stall=<id>: admin / cộng tác viên quản lý hộ sạp đó. */
const MANAGE = parseManageParam(location.search);

const BASE_TITLE = "Quản lý sạp – Chợ 3D";

/** Trang riêng /seller/. Trong chợ, người bán mở cùng các tab này ở ngăn kéo bên phải (dashboard.ts). */
export function App(p: { imageBase: string }) {
  // undefined = đang tải, null = chưa đăng nhập
  const [me, setMe] = useState<MeView | null | undefined>(undefined);
  const [tab, setTab] = useState<SellerTab>("orders");

  useEffect(() => {
    const refresh = () => { void getMe().then(setMe); };
    refresh();
    onAuthChange(refresh);
  }, []);

  const managing = !!me?.staff && MANAGE !== null;
  setManagedStall(managing ? MANAGE : null);
  const key = !me ? null : managing ? `${me.id}:m${MANAGE}` : me.stallId !== null ? `${me.id}:${me.stallId}` : null;
  const { data, err, reload } = useSellerData(key, () => setMe(null)); // hết phiên → nút đăng nhập
  // Đang mở trang này (và đang hiện) → người trong chợ thấy người bán online, không phải "(vắng)".
  // Quản lý hộ thì không ping: khách không tưởng chủ sạp đang có mặt.
  useEffect(() => (key !== null && !managing ? startPresencePing() : undefined), [key]);

  const logout = async () => { await signOut(); setMe(null); };

  if (!authEnabled()) {
    return html`<main class="center"><h1>Quản lý sạp</h1><p>Server chưa cấu hình đăng nhập (KC_ISSUER hoặc SUPABASE_URL).</p><a href="/">Về chợ</a></main>`;
  }
  if (me === undefined) return html`<main class="center"><p class="muted">Đang tải…</p></main>`;
  if (me === null) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Đăng nhập bằng email mà admin đã gán cho sạp của bạn.</p>
      <button class="primary" onClick=${() => { void signIn(); }}>Đăng nhập ${loginName()}</button>
      <a href="/">Về chợ</a>
    </main>`;
  }
  if (MANAGE !== null && !me.staff) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Chỉ admin / cộng tác viên quản lý hộ sạp được.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }
  if (me.stallId === null && !managing) {
    return html`<main class="center">
      <h1>Quản lý sạp</h1>
      <p>Tài khoản <b>${me.email}</b> chưa được gán sạp nào. Nhờ admin gán sạp cho email này.</p>
      <div class="row"><button onClick=${logout}>Đăng xuất</button><a href="/">Về chợ</a></div>
    </main>`;
  }

  return html`
    <header class="top">
      <b class="brand">Quản lý sạp</b>
      <nav>${SELLER_TABS.map(([id, label]) => html`<button class=${tab === id ? "on" : ""} onClick=${() => setTab(id)}>${label}</button>`)}</nav>
      <span class="grow"></span>
      <span class="muted">${me.email}</span>
      ${me.staff && html`<a href="/admin/">${staffTitle(me.staff)}</a>`}
      <a href="/">Về chợ</a>
      <button onClick=${logout}>Đăng xuất</button>
    </header>
    ${managing && html`<p class="manage-note">Bạn đang quản lý hộ sạp
      <b>${data ? `${data.stall.code} · ${data.stall.name}` : `#${MANAGE}`}</b> · <a href="/admin/">Về Admin</a></p>`}
    <main>
      <${SellerTabView} tab=${tab} data=${data} err=${err} imageBase=${p.imageBase} baseTitle=${BASE_TITLE} reload=${reload} />
    </main>`;
}
