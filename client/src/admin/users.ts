import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AdminUser } from "../../../shared/admin.ts";
import type { Staff } from "../../../shared/catalog.ts";

const ROLE_LABEL = { user: "Người dùng", seller: "Người bán", admin: "Admin" } as const;

/** Cộng tác viên (staff "collab"): xem và khóa / mở khóa người không phải admin; không đổi vai trò. */
export function UsersTab(p: { meId: string; staff: Staff }) {
  const full = p.staff === "admin";
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState("");

  const load = async (query: string) => {
    try {
      setUsers((await api<{ users: AdminUser[] }>(`/api/admin/users?q=${encodeURIComponent(query)}`)).users);
      setErr("");
    } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(""); }, []);

  const patch = async (u: AdminUser, body: { role?: "user" | "admin"; disabled?: boolean }) => {
    try { await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify(body) }); await load(q); }
    catch (e) { setErr(errMsg(e)); }
  };

  return html`
    <form class="bar" onSubmit=${(e: Event) => { e.preventDefault(); void load(q); }}>
      <input placeholder="Tìm theo email hoặc tên" value=${q} onInput=${(e: Event) => setQ(val(e))} />
      <button>Tìm</button>
    </form>
    ${err && html`<p class="err">${err}</p>`}
    ${!users ? html`<p class="muted">Đang tải…</p>` : html`
      <div class="table-wrap"><table>
        <thead><tr><th>Người dùng</th><th>Vai trò</th><th class="hide-sm">Sạp</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>
          ${users.map((u) => html`<tr key=${u.id} class=${u.disabled ? "vacant" : ""}>
            <td>${u.displayName}<br /><small class="muted">${u.email}</small></td>
            <td>${ROLE_LABEL[u.role]}</td>
            <td class="hide-sm">${u.stallCode ?? "—"}</td>
            <td>${u.disabled ? "Đã khóa" : "Hoạt động"}</td>
            <td class="act">${u.id === p.meId ? html`<i class="muted">Bạn</i>` : !full && u.role === "admin" ? html`<i class="muted">—</i>` : html`
              ${full && html`<button onClick=${() => { void patch(u, { role: u.role === "admin" ? "user" : "admin" }); }}>
                ${u.role === "admin" ? "Bỏ admin" : "Cho làm admin"}</button>`}
              <button class="danger" onClick=${() => { void patch(u, { disabled: !u.disabled }); }}>
                ${u.disabled ? "Mở khóa" : "Khóa"}</button>`}
            </td>
          </tr>`)}
        </tbody>
      </table></div>
      ${users.length === 50 && html`<p class="muted"><small>Hiện 50 người mới nhất — tìm để thu hẹp.</small></p>`}`}
    <p class="muted"><small>
      Vai trò "Người bán" do việc gán sạp quyết định (tab Sạp). Email trong biến môi trường ADMIN_EMAILS
      luôn được cấp lại quyền admin khi đăng nhập.
    </small></p>`;
}
