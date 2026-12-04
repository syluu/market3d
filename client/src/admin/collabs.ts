import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { COLLABORATORS_MAX } from "../../../shared/settings.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tab "Cộng tác viên" (chỉ admin): danh sách email được vào trang quản trị như admin, trừ tab Cài đặt, Nhật ký và tab này;
 * không gỡ sạp, không đổi người bán của sạp.
 * Lưu ngay khi thêm / xóa. Người được thêm có quyền ở lần gọi API kế tiếp (tải lại trang hoặc mở lại ngăn quản trị).
 */
export function CollabsTab() {
  const [list, setList] = useState<string[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  /** Phiên bản danh sách đã tải: admin khác vừa thêm / bỏ → 409 "hãy tải lại" (không ghi đè mất người họ vừa thêm). */
  const ver = useRef<SettingVersions>({});
  useEffect(() => {
    fetchSettings().then((r) => { setList(r.settings.collaborators ?? []); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!list) return html`<p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p>`;

  const save = async (next: string[], text: string) => {
    setBusy(true);
    try {
      const r = await saveSettings({ collaborators: next }, ver.current);
      ver.current = r.versions;
      setList(r.settings.collaborators);
      setMsg({ text, ok: true });
      return true;
    } catch (e) { setMsg({ text: errMsg(e), ok: false }); return false; }
    finally { setBusy(false); }
  };
  const add = async (e: Event) => {
    e.preventDefault();
    // Dán nhiều email một lúc (cách nhau bởi dấu phẩy, chấm phẩy, khoảng trắng hoặc xuống dòng).
    const emails = email.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const bad = emails.find((x) => !EMAIL_RE.test(x));
    if (!emails.length) return;
    if (bad) { setMsg({ text: `Email không hợp lệ: ${bad}`, ok: false }); return; }
    const fresh = emails.filter((x) => !list.includes(x));
    if (!fresh.length) { setMsg({ text: "Email đã có trong danh sách", ok: false }); return; }
    if (await save([...list, ...fresh], `Đã thêm ${fresh.join(", ")}`)) setEmail("");
  };
  const remove = (x: string) => {
    if (!confirm(`Bỏ quyền cộng tác viên của ${x}?`)) return;
    void save(list.filter((y) => y !== x), `Đã bỏ ${x}`);
  };

  return html`
    <div class="card">
      <h3>Cộng tác viên</h3>
      <p class="muted"><small>Cộng tác viên đăng nhập Google bằng email trong danh sách này sẽ vào được trang quản trị (nút "Admin" trong chợ,
        hoặc trang /admin/) và dùng mọi tab như admin, <b>trừ</b> tab Cài đặt, Nhật ký và Cộng tác viên. Cộng tác viên không gỡ sạp,
        không đổi người bán của sạp, không cho người khác làm admin được và không khóa được admin. Mọi thao tác của cộng tác viên
        đều ghi ở tab Nhật ký. Tối đa ${COLLABORATORS_MAX} email.</small></p>
      <form class="row wrap" onSubmit=${add}>
        <input type="text" inputmode="email" placeholder="email@gmail.com (dán được nhiều email)" value=${email}
          onInput=${(e: Event) => setEmail(val(e))} style="flex:1;min-width:220px" />
        <button class="primary" disabled=${busy || !email.trim()}>Thêm</button>
      </form>
      ${list.length === 0 ? html`<p class="muted">Chưa có cộng tác viên.</p>` : html`
        <div class="table-wrap"><table>
          <thead><tr><th>Email</th><th></th></tr></thead>
          <tbody>${list.map((x) => html`<tr key=${x}><td>${x}</td>
            <td class="act"><button class="danger" disabled=${busy} onClick=${() => remove(x)}>Bỏ quyền</button></td></tr>`)}</tbody>
        </table></div>`}
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
