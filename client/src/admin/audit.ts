import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { AUDIT_ACTION_LABEL, type AuditEntry } from "../../../shared/admin.ts";

const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit" });
const actionLabel = (a: string) => AUDIT_ACTION_LABEL[a] ?? a;

/** Chi tiết gọn một dòng (JSON rút ngắn), bấm để xem đủ. */
function Detail({ d }: { d: Record<string, unknown> }) {
  const text = JSON.stringify(d);
  if (!text || text === "{}") return html`<span class="muted">—</span>`;
  if (text.length <= 80) return html`<code class="audit-detail">${text}</code>`;
  return html`<details><summary><code class="audit-detail">${text.slice(0, 80)}…</code></summary>
    <pre class="audit-detail">${JSON.stringify(d, null, 2)}</pre></details>`;
}

/** Tab "Nhật ký" (chỉ admin): 200 thao tác mới nhất của admin / cộng tác viên, lọc theo người làm và thao tác. */
export function AuditTab() {
  const [actor, setActor] = useState("");
  const [text, setText] = useState("");
  const [action, setAction] = useState("");
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [actions, setActions] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const seq = useRef(0);
  const load = async () => {
    const n = ++seq.current;
    try {
      const p = new URLSearchParams();
      if (actor) p.set("actor", actor);
      if (action) p.set("action", action);
      const r = await api<{ entries: AuditEntry[]; actions: string[] }>(`/api/admin/audit?${p}`);
      if (n !== seq.current) return;
      setRows(r.entries); setActions(r.actions); setErr("");
    } catch (e) { if (n === seq.current) setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, [actor, action]);

  // Nhóm theo đối tượng ("stall." = mọi thao tác với sạp) rồi từng thao tác.
  const groups = [...new Set(actions.map((a) => a.split(".")[0] + "."))];
  return html`
    <form class="bar wrap" onSubmit=${(e: Event) => { e.preventDefault(); setActor(text.trim()); }}>
      <input placeholder="Email người làm" aria-label="Email người làm" value=${text} onInput=${(e: Event) => setText(val(e))} />
      <select aria-label="Thao tác" value=${action} onChange=${(e: Event) => setAction(val(e))}>
        <option value="">Mọi thao tác</option>
        ${groups.map((g) => html`<optgroup label=${g.slice(0, -1)}>
          <option value=${g}>Mọi thao tác "${g.slice(0, -1)}"</option>
          ${actions.filter((a) => a.startsWith(g)).map((a) => html`<option value=${a}>${actionLabel(a)}</option>`)}
        </optgroup>`)}
      </select>
      <button>Lọc</button>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
    </form>
    ${err && html`<p class="err">${err}</p>`}
    ${!rows ? html`<p class="muted">Đang tải…</p>` : !rows.length ? html`<p class="muted">Chưa có thao tác nào.</p>` : html`
      <div class="table-wrap"><table>
        <thead><tr><th>Lúc</th><th>Người làm</th><th>Thao tác</th><th>Đối tượng</th><th class="hide-sm">Chi tiết</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr key=${r.id}>
          <td>${when(r.at)}</td>
          <td>${r.actor || html`<i class="muted">hệ thống</i>`}</td>
          <td>${actionLabel(r.action)}</td>
          <td>${r.target || html`<span class="muted">—</span>`}</td>
          <td class="hide-sm"><${Detail} d=${r.detail} /></td>
        </tr>`)}</tbody>
      </table></div>`}
    <p class="muted"><small>Ghi mọi thao tác thay đổi dữ liệu của admin và cộng tác viên (sạp, người dùng, đơn hàng, ủng hộ, banner, thuê sạp,
      đấu giá, cài đặt). Hiện 200 dòng mới nhất.</small></p>`;
}
