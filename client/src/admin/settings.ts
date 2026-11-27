import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AoiStatus } from "../../../shared/admin.ts";

export function SettingsTab() {
  const [st, setSt] = useState<AoiStatus | null>(null);
  const [form, setForm] = useState<AoiStatus["settings"] | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = async (resetForm: boolean) => {
    try {
      const s = await api<AoiStatus>("/api/admin/aoi");
      setSt(s);
      // Lần đầu lỗi thì form còn null → lần poll thành công sau đó sẽ điền form.
      setForm((f) => (resetForm || !f ? s.settings : f));
    } catch (e) { setMsg({ text: errMsg(e), ok: false }); }
  };
  useEffect(() => {
    void load(true);
    const t = setInterval(() => { void load(false); }, 5000); // số liệu online cập nhật mỗi 5 giây
    return () => clearInterval(t);
  }, []);

  if (!st || !form) return html`<p class="muted">${msg?.text ?? "Đang tải…"}</p>`;

  const save = async (e: Event) => {
    e.preventDefault();
    try {
      const s = await api<AoiStatus>("/api/admin/aoi", { method: "POST", body: JSON.stringify(form) });
      setSt(s); setForm(s.settings);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN"), ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>AOI – tầm nhìn</h3>
      <label class="check">
        <input type="checkbox" checked=${form.enabled}
          onChange=${(e: Event) => setForm({ ...form, enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Bật AOI — mỗi người chỉ nhận dữ liệu của người ở gần
      </label>
      <p class="muted"><small>Tắt: ai cũng thấy cả chợ, nhưng băng thông tăng theo số người² (100 người ≈ 4× so với bật).</small></p>
      <label>Số người tối đa mỗi người thấy
        <input type="number" step="1" min=${st.limits.max.min} max=${st.limits.max.max} value=${form.max}
          onInput=${(e: Event) => setForm({ ...form, max: Number(val(e)) })} />
      </label>
      <label>Bán kính tầm nhìn (m)
        <input type="number" step="1" min=${st.limits.radius.min} max=${st.limits.radius.max} value=${form.radius}
          onInput=${(e: Event) => setForm({ ...form, radius: Number(val(e)) })} />
      </label>
      <div class="row"><button class="primary">Lưu</button></div>
      <p class="muted"><small>Có hiệu lực sau ≤ 0.25 giây. Chỉ lưu trong RAM: server khởi động lại sẽ về giá trị biến môi trường AOI_*.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>
    <p>Đang online: <b>${st.online}</b> · Mỗi người thấy trung bình: <b>${st.visibleAvg}</b> người</p>`;
}
