import { useEffect, useState } from "preact/hooks";
import { errMsg, hex, html, val } from "./html.ts";
import { api } from "../api.ts";
import { AWNING_COLORS } from "../../../shared/config.ts";
import { MIN_ROWS, rowsFor, slotPosition } from "../../../shared/catalog.ts";
import { MAX_SLOT, STALL_NAME_MAX, type AdminStall } from "../../../shared/admin.ts";
import type { Staff } from "../../../shared/catalog.ts";

interface Draft { id: number | null; slot: number; name: string; awningColor: number; sellerEmail: string }

const newDraft = (slot: number): Draft => ({ id: null, slot, name: "", awningColor: 0, sellerEmail: "" });

function StallForm(p: {
  draft: Draft; slots: number[]; busy: boolean;
  /** Cộng tác viên: không đổi được người bán của sạp đã có (chỉ admin). */
  lockSeller: boolean;
  onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void;
}) {
  const d = p.draft;
  const set = (x: Partial<Draft>) => p.onChange({ ...d, ...x });
  return html`
    <form class="card" onSubmit=${(e: Event) => { e.preventDefault(); p.onSave(); }}>
      <h3>${d.id === null ? "Tạo sạp" : "Sửa sạp"}</h3>
      <label>Ô
        <select value=${d.slot} onChange=${(e: Event) => set({ slot: Number(val(e)) })}>
          ${p.slots.map((i) => html`<option value=${i}>${slotPosition(i).code}</option>`)}
        </select>
      </label>
      <label>Tên sạp
        <input required maxLength=${STALL_NAME_MAX} value=${d.name} onInput=${(e: Event) => set({ name: val(e) })} />
      </label>
      <div class="field">Màu mái
        <div class="colors">
          ${AWNING_COLORS.map((c, i) => html`<button type="button" aria-label=${"Màu " + (i + 1)}
            class=${"sw" + (i === d.awningColor ? " on" : "")} style=${{ background: hex(c) }}
            onClick=${() => set({ awningColor: i })}></button>`)}
        </div>
      </div>
      <label>Email của người bán <small class="muted">${p.lockSeller ? "(chỉ admin đổi được người bán)" : "(để trống nếu chưa có)"}</small>
        <input type="email" value=${d.sellerEmail} disabled=${p.lockSeller} onInput=${(e: Event) => set({ sellerEmail: val(e) })} />
      </label>
      <div class="row">
        <button class="primary" disabled=${p.busy}>${p.busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" onClick=${p.onCancel}>Hủy</button>
      </div>
    </form>`;
}

/** Hậu quả của việc đổi người bán (hiện trong hộp xác nhận). */
const SELLER_CHANGE_NOTE = [
  "• Tài khoản nhận tiền và webhook Google Chat của sạp bị xóa — người bán mới phải tự khai lại trước khi nhận đơn.",
  "• Banner của sạp bị gỡ.",
  "• Người bán mới chỉ thấy đơn hàng và doanh thu từ lúc nhận sạp; đơn cũ vẫn xem được ở tab Đơn hàng.",
  "• Người bán cũ mất quyền quản lý sạp.",
].join("\n");

export function StallsTab({ staff = "admin" }: { staff?: Staff }) {
  const isAdmin = staff === "admin";
  const [stalls, setStalls] = useState<AdminStall[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setStalls((await api<{ stalls: AdminStall[] }>("/api/admin/stalls")).stalls); setErr(""); }
    catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, []);

  if (!stalls) return html`<p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p>`;

  const bySlot = new Map(stalls.map((s) => [s.slot, s]));
  const rows = rowsFor(stalls.reduce((m, s) => Math.max(m, s.slot), -1));
  const slots = Array.from({ length: rows * 2 }, (_, i) => i);
  const free = slots.filter((i) => !bySlot.has(i));
  // Thêm 2 ô của hàng kế tiếp để dãy có thể dài ra.
  for (const i of [rows * 2, rows * 2 + 1]) if (i <= MAX_SLOT) free.push(i);

  const save = async () => {
    if (!draft) return;
    const sellerEmail = draft.sellerEmail.trim().toLowerCase() || null;
    const cur = draft.id === null ? null : stalls.find((s) => s.id === draft.id) ?? null;
    const sellerChanges = !!cur && sellerEmail !== (cur.sellerEmail ?? null);
    // Còn đơn chưa xong thì server từ chối (409) kèm số đơn — không chặn theo số đã tải (có thể cũ).
    if (cur && sellerChanges) {
      const to = sellerEmail ? `sang ${sellerEmail}` : "(bỏ trống, sạp chưa có người bán)";
      if (!confirm(`Đổi người bán của sạp "${cur.name}" (${cur.code}) ${to}?\n\n${SELLER_CHANGE_NOTE}\n\nKhông đổi được khi sạp còn đơn chưa xong.`)) return;
    }
    setBusy(true); setErr("");
    const body = JSON.stringify({
      slot: draft.slot, name: draft.name, awningColor: draft.awningColor,
      // Cộng tác viên không gửi email người bán khi sửa (server chỉ cho admin đổi).
      ...(isAdmin || draft.id === null ? { sellerEmail } : {}),
    });
    try {
      if (draft.id === null) await api("/api/admin/stalls", { method: "POST", body });
      else await api(`/api/admin/stalls/${draft.id}`, { method: "PATCH", body });
      setDraft(null);
      await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const remove = async (s: AdminStall) => {
    const open = s.openOrders ?? 0;
    const base = `Gỡ sạp "${s.name}" (${s.code})? Ô sẽ thành "Cho thuê", người bán mất quyền quản lý sạp, banner bị gỡ.`;
    const ask = open > 0
      ? `${base}\n\nSạp đang có ${open} đơn chưa xong (chờ chuyển khoản, chờ xác nhận hoặc đã trả tiền chưa giao). ` +
        "Người bán sẽ không xử lý được các đơn này nữa — admin phải tự xác nhận / hoàn tiền / hủy ở tab Đơn hàng.\n\nVẫn gỡ?"
      : base;
    if (!confirm(ask)) return;
    try { await api(`/api/admin/stalls/${s.id}${open > 0 ? "?force=1" : ""}`, { method: "DELETE" }); await load(); }
    catch (e) { setErr(errMsg(e)); await load(); }
  };

  const edit = (s: AdminStall) => setDraft({
    id: s.id, slot: s.slot, name: s.name, awningColor: s.awningColor, sellerEmail: s.sellerEmail ?? "",
  });

  return html`
    <div class="bar">
      <span><b>${stalls.length}</b> sạp · ${rows} hàng</span>
      <span class="grow"></span>
      <button class="primary" disabled=${free.length === 0} onClick=${() => setDraft(newDraft(free[0]))}>+ Thêm sạp</button>
    </div>
    <p class="muted"><small>Chợ mặc định ${MIN_ROWS} hàng (${MIN_ROWS * 2} ô). "+ Thêm sạp" lấy ô trống nhỏ nhất; có sạp ở hàng mới thì dãy dài thêm một hàng (2 ô),
      gỡ hết sạp ở các hàng cuối thì dãy ngắn lại (không dưới ${MIN_ROWS} hàng). Sạp đang có không bao giờ đổi chỗ.</small></p>
    ${err && html`<p class="err">${err}</p>`}
    ${draft && html`<${StallForm} draft=${draft} busy=${busy} lockSeller=${!isAdmin && draft.id !== null}
      slots=${draft.id === null ? free : [draft.slot, ...free].sort((a, b) => a - b)}
      onChange=${setDraft} onSave=${save} onCancel=${() => setDraft(null)} />`}
    <div class="table-wrap"><table>
      <thead><tr><th>Ô</th><th>Tên sạp</th><th class="hide-sm">Mái</th><th>Người bán</th><th></th></tr></thead>
      <tbody>
        ${slots.map((i) => {
          const s = bySlot.get(i);
          const code = slotPosition(i).code;
          if (!s) {
            return html`<tr key=${i} class="vacant">
              <td>${code}</td><td><i class="muted">Cho thuê</i></td><td class="hide-sm"></td><td></td>
              <td class="act"><button onClick=${() => setDraft(newDraft(i))}>Tạo sạp</button></td>
            </tr>`;
          }
          return html`<tr key=${i}>
            <td>${code}</td>
            <td>${s.name}</td>
            <td class="hide-sm"><span class="sw" style=${{ background: hex(AWNING_COLORS[s.awningColor]) }}></span></td>
            <td>${s.sellerEmail
              ? html`${s.sellerName ?? html`<i class="muted">chưa đăng nhập</i>`}<br /><small class="muted">${s.sellerEmail}</small>`
              : html`<i class="muted">—</i>`}
              ${(s.openOrders ?? 0) > 0 && html`<br /><small class="muted">${s.openOrders} đơn chưa xong</small>`}</td>
            <td class="act">
              <button onClick=${() => edit(s)}>Sửa</button>
              <button onClick=${() => { window.open(`/seller/?stall=${s.id}`, "_blank", "noopener"); }}>Quản lý sạp</button>
              ${isAdmin && html`<button class="danger" onClick=${() => { void remove(s); }}>Gỡ</button>`}
            </td>
          </tr>`;
        })}
      </tbody>
    </table></div>
    ${!isAdmin && html`<p class="muted"><small>Đổi người bán và gỡ sạp chỉ admin làm được.</small></p>`}`;
}
