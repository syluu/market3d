import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import type { AoiStatus } from "../../../shared/admin.ts";
import { GATE_THEMES, GATE_TITLE_MAX, type GateTheme, type MarketSettings } from "../../../shared/settings.ts";

/** Cài đặt chung của chợ (lưu DB): chủ đề và chữ trên cổng chào. Mọi người trong chợ thấy sau ~1 giây. */
function MarketCard() {
  const [form, setForm] = useState<MarketSettings | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then((r) => setForm(r.settings), (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!form) return html`<div class="card"><h3>Cổng chào</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(form) });
      setForm(r.settings);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Cổng chào</h3>
      <label>Chủ đề
        <select value=${form.gateTheme} onChange=${(e: Event) => setForm({ ...form, gateTheme: val(e) as GateTheme })}>
          ${GATE_THEMES.map((t) => html`<option value=${t.id}>${t.label}</option>`)}
        </select>
      </label>
      <label>Chữ trên cổng
        <input value=${form.gateTitle} maxLength=${GATE_TITLE_MAX} required
          onInput=${(e: Event) => setForm({ ...form, gateTitle: val(e) })} />
      </label>
      <p class="muted"><small>Mặc định: quanh năm. Giáng sinh: cây thông, tuyết, đèn đỏ–xanh, hộp quà. Năm mới / Tết: đèn lồng đỏ, câu đối, hoa mai, hoa đào, pháo hoa.
        Trung thu: trăng, đèn ông sao, đèn lồng. Tối đa ${GATE_TITLE_MAX} ký tự.</small></p>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}

export function SettingsTab() {
  return html`<${MarketCard} /><${AoiCard} />`;
}

function AoiCard() {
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
