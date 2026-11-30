import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { html } from "../admin/html.ts";
import { AdminTabView, adminTabsFor, type AdminTab } from "../admin/panel.ts";
import { SELLER_TABS, SellerTabView, useSellerData, type SellerTab } from "../seller/panel.ts";
import { configureUploads } from "../ui/upload.ts";
import { lockUi } from "../uiLock.ts";
import type { MeView } from "../../../shared/catalog.ts";
import type { DashMode } from "../dashboard.ts";
import { staffTitle } from "../../../shared/admin.ts";
import { ORDERS_REFRESH } from "../../../shared/notify.ts";
import "../admin/panel.css";
import "./drawer.css";

/**
 * Ngăn kéo bên phải trong chợ: cùng các tab của trang /admin/ và /seller/, không phải rời chợ.
 * Tách riêng (import động từ dashboard.ts) để người mua không phải tải Preact và code quản trị.
 * Khi mở: khóa phím di chuyển / chọn trong chợ (uiLock), cảnh chợ vẫn chạy phía sau nên thấy ngay thay đổi
 * của sạp, cổng, sân khấu (catalog/settings đồng bộ sau ~1 giây như khi sửa ở trang riêng).
 */

let host: HTMLDivElement | null = null;
let unlock: (() => void) | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;
let current: { mode: DashMode; me: MeView; imageBase: string; focus: number } | null = null;
const baseTitle = document.title;

export function isOpen() { return host !== null; }
/** Chế độ đang mở (null = đóng). */
export function openMode(): DashMode | null { return current?.mode ?? null; }

export function open(mode: DashMode, me: MeView, imageBase: string, anonKey: string): void {
  configureUploads(anonKey);
  current = { mode, me, imageBase, focus: current?.focus ?? 0 };
  if (!host) {
    host = document.createElement("div");
    host.className = "dash-host";
    document.body.append(host);
    unlock = lockUi();
    onKey = (e) => {
      if (e.key !== "Escape" || !host) return;
      if (host.querySelector(".lightbox")) return; // Esc đang đóng ảnh phóng to
      const t = document.activeElement?.tagName;
      if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT") return; // đang gõ: Esc không làm mất bản nháp
      close();
    };
    addEventListener("keydown", onKey);
  }
  paint();
}

export function close(): void {
  if (!host) return;
  render(null, host); // gỡ component → dừng các timer (đơn hàng tự tải lại…)
  host.remove();
  host = null;
  current = null;
  if (onKey) removeEventListener("keydown", onKey);
  onKey = null;
  unlock?.();
  unlock = null;
  document.title = baseTitle;
}

/** Người dùng đổi (đăng nhập lại, admin gỡ quyền / gỡ sạp): cập nhật hoặc đóng nếu không còn quyền. */
export function updateMe(me: MeView | null): void {
  if (!current) return;
  if (!me || !allowed(current.mode, me)) { close(); return; }
  current = { ...current, me };
  paint();
}

/** Mở (hoặc giữ) chế độ người bán và chuyển sang tab Đơn hàng, tải lại danh sách (bấm popup báo đơn). */
export function showSellerOrders(me: MeView, imageBase: string, anonKey: string): void {
  if (!allowed("seller", me)) return;
  const focus = (current?.focus ?? 0) + 1;
  open("seller", me, imageBase, anonKey);
  current = { ...current!, focus };
  paint();
  dispatchEvent(new Event(ORDERS_REFRESH));
}

export const allowed = (mode: DashMode, me: MeView) => (mode === "admin" ? !!me.staff : me.stallId !== null);

function paint() {
  if (!host || !current) return;
  render(html`<${Drawer} key=${current.mode} mode=${current.mode} me=${current.me} imageBase=${current.imageBase} focus=${current.focus} />`, host);
}

function switchMode(mode: DashMode) {
  if (!current || !allowed(mode, current.me)) return;
  current = { ...current, mode };
  paint();
}

function Drawer(p: { mode: DashMode; me: MeView; imageBase: string; focus: number }) {
  const other: DashMode = p.mode === "admin" ? "seller" : "admin";
  const title = p.mode === "admin" ? staffTitle(p.me.staff) : "Quản lý sạp";
  const page = p.mode === "admin" ? "/admin/" : "/seller/";
  useEffect(() => { (document.querySelector(".dash-drawer .dash-x") as HTMLButtonElement | null)?.focus(); }, []);
  return html`
    <aside class=${"dash dash-drawer" + (p.mode === "seller" ? " seller" : "")} role="dialog" aria-label=${title}>
      ${p.mode === "admin" ? html`<${AdminBody} me=${p.me} imageBase=${p.imageBase} title=${title} />`
        : html`<${SellerBody} me=${p.me} imageBase=${p.imageBase} title=${title} focus=${p.focus} />`}
      <div class="dash-foot">
        ${allowed(other, p.me) && html`<button type="button" onClick=${() => switchMode(other)}>
          ${other === "admin" ? `Chuyển sang ${staffTitle(p.me.staff)}` : "Chuyển sang Quản lý sạp"}</button>`}
        <span class="grow"></span>
        <a href=${page} target="_blank" rel="noopener">Mở trang riêng ↗</a>
      </div>
    </aside>`;
}

function Head<T extends string>(p: { title: string; tabs: [T, string][]; tab: T; setTab: (t: T) => void }) {
  return html`
    <header class="top dash-head">
      <b>${p.title}</b>
      <span class="grow"></span>
      <button type="button" class="dash-x" aria-label="Đóng (Esc)" title="Đóng (Esc)" onClick=${close}>×</button>
      <nav>${p.tabs.map(([id, label]) => html`<button type="button" class=${p.tab === id ? "on" : ""} onClick=${() => p.setTab(id)}>${label}</button>`)}</nav>
    </header>`;
}

function AdminBody(p: { me: MeView; imageBase: string; title: string }) {
  const [tab, setTab] = useState<AdminTab>("stalls");
  return html`
    <${Head} title=${p.title} tabs=${adminTabsFor(p.me.staff)} tab=${tab} setTab=${setTab} />
    <main class="dash-main"><${AdminTabView} tab=${tab} meId=${p.me.id} imageBase=${p.imageBase} staff=${p.me.staff} /></main>`;
}

function SellerBody(p: { me: MeView; imageBase: string; title: string; focus: number }) {
  const [tab, setTab] = useState<SellerTab>("orders");
  // Bấm popup báo đơn khi ngăn kéo đang mở ở tab khác → về tab Đơn hàng.
  useEffect(() => { if (p.focus) setTab("orders"); }, [p.focus]);
  // Không cần ping "online": người bán đang ở trong chợ nên server đã thấy (presence theo người trong phòng).
  const { data, err, reload } = useSellerData(`${p.me.id}:${p.me.stallId}`, close);
  return html`
    <${Head} title=${p.title} tabs=${SELLER_TABS} tab=${tab} setTab=${setTab} />
    <main class="dash-main">
      <${SellerTabView} tab=${tab} data=${data} err=${err} imageBase=${p.imageBase} baseTitle=${baseTitle} reload=${reload} />
    </main>`;
}
