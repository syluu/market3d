import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { html } from "../admin/html.ts";
import { AdminTabView, adminTabsFor, isAdminTab, type AdminTab } from "../admin/panel.ts";
import { SELLER_TABS, SellerTabView, useSellerData, type SellerTab } from "../seller/panel.ts";
import { confirmDiscard } from "../admin/dirty.ts";
import { tabLabel, usePendingCounts } from "../admin/pendingCounts.ts";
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
  // Đang mở chế độ khác (quản trị ↔ quản lý sạp) và còn thay đổi chưa lưu → hỏi trước khi gỡ các tab đang sửa.
  if (current && current.mode !== mode && !confirmDiscard("Còn thay đổi chưa lưu, vẫn chuyển?")) return;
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
      close(); // còn thay đổi chưa lưu → hỏi lại
    };
    addEventListener("keydown", onKey);
  }
  paint();
}

/**
 * Đóng ngăn kéo. Còn thay đổi chưa lưu (Thông báo, Sân khấu, Băng rôn…) thì hỏi lại, trừ khi force (mất quyền, hết phiên).
 * Trả về false nếu người dùng chọn ở lại.
 */
export function close(force = false): boolean {
  if (!host) return true;
  if (!force && !confirmDiscard()) return false;
  render(null, host); // gỡ component → dừng các timer (đơn hàng tự tải lại…)
  host.remove();
  host = null;
  current = null;
  if (onKey) removeEventListener("keydown", onKey);
  onKey = null;
  unlock?.();
  unlock = null;
  document.title = baseTitle;
  return true;
}

/** Người dùng đổi (đăng nhập lại, admin gỡ quyền / gỡ sạp): cập nhật hoặc đóng nếu không còn quyền. */
export function updateMe(me: MeView | null): void {
  if (!current) return;
  if (!me || !allowed(current.mode, me)) { close(true); return; }
  current = { ...current, me };
  paint();
}

/** Mở (hoặc giữ) chế độ người bán và chuyển sang tab Đơn hàng, tải lại danh sách (bấm popup báo đơn). */
export function showSellerOrders(me: MeView, imageBase: string, anonKey: string): void {
  if (!allowed("seller", me)) return;
  const focus = (current?.focus ?? 0) + 1;
  open("seller", me, imageBase, anonKey);
  if (current?.mode !== "seller") return; // người dùng chọn ở lại (còn thay đổi chưa lưu)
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
  if (!confirmDiscard("Còn thay đổi chưa lưu, vẫn chuyển?")) return;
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
  const nav = useRef<HTMLElement>(null);
  // Hàng tab cuộn ngang một dòng: tab đang chọn luôn trong tầm nhìn (mở lại ngăn kéo ở tab cuối hàng).
  useEffect(() => {
    (nav.current?.querySelector("button.on") as HTMLElement | null)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [p.tab]);
  const pick = (id: T) => { if (id !== p.tab && confirmDiscard("Còn thay đổi chưa lưu, vẫn chuyển tab?")) p.setTab(id); };
  return html`
    <header class="top dash-head">
      <b>${p.title}</b>
      <span class="grow"></span>
      <button type="button" class="dash-x" aria-label="Đóng (Esc)" title="Đóng (Esc)" onClick=${() => { close(); }}>×</button>
      <nav ref=${nav}>${p.tabs.map(([id, label]) => html`<button type="button" class=${p.tab === id ? "on" : ""} onClick=${() => pick(id)}>${label}</button>`)}</nav>
    </header>`;
}

/** Tab mở gần nhất (ngăn kéo mở lại đúng tab đó). localStorage có thể bị chặn → bỏ qua. */
const LAST_TAB_KEY = "dash.adminTab";
function lastAdminTab(): AdminTab {
  try { const v = localStorage.getItem(LAST_TAB_KEY); if (isAdminTab(v)) return v; } catch { /* bị chặn */ }
  return "stalls";
}
function rememberAdminTab(t: AdminTab) {
  try { localStorage.setItem(LAST_TAB_KEY, t); } catch { /* bị chặn */ }
}

function AdminBody(p: { me: MeView; imageBase: string; title: string }) {
  const tabs = adminTabsFor(p.me.staff);
  const [tab, setTabState] = useState<AdminTab>(() => {
    const t = lastAdminTab();
    return tabs.some(([id]) => id === t) ? t : "stalls"; // cộng tác viên không mở lại tab chỉ admin
  });
  const setTab = (t: AdminTab) => { setTabState(t); rememberAdminTab(t); };
  const counts = usePendingCounts(tab);
  return html`
    <${Head} title=${p.title} tabs=${tabs.map(([id, label]) => [id, tabLabel(id, label, counts)] as [AdminTab, string])} tab=${tab} setTab=${setTab} />
    <main class="dash-main"><${AdminTabView} tab=${tab} meId=${p.me.id} imageBase=${p.imageBase} staff=${p.me.staff} /></main>`;
}

function SellerBody(p: { me: MeView; imageBase: string; title: string; focus: number }) {
  const [tab, setTab] = useState<SellerTab>("orders");
  // Bấm popup báo đơn khi ngăn kéo đang mở ở tab khác → về tab Đơn hàng.
  useEffect(() => { if (p.focus) setTab("orders"); }, [p.focus]);
  // Không cần ping "online": người bán đang ở trong chợ nên server đã thấy (presence theo người trong phòng).
  const { data, err, reload } = useSellerData(`${p.me.id}:${p.me.stallId}`, () => close(true));
  return html`
    <${Head} title=${p.title} tabs=${SELLER_TABS} tab=${tab} setTab=${setTab} />
    <main class="dash-main">
      <${SellerTabView} tab=${tab} data=${data} err=${err} imageBase=${p.imageBase} baseTitle=${baseTitle} reload=${reload} />
    </main>`;
}
