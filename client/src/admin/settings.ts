import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { uploadStageImage } from "../ui/upload.ts";
import type { AoiStatus } from "../../../shared/admin.ts";
import {
  ANNOUNCE_DESC_MAX, ANNOUNCE_TITLE_MAX, AVATAR_STYLES, DONATION_MESSAGE_MAX, DONATION_TITLE_MAX, EFFECT_FIELDS, GATE_THEMES, GATE_TITLE_MAX, PERIOD_MODES,
  type AuctionChain, type AvatarStyle, type EffectFlag, type Effects, type GateTheme, type MarketSettings, type PeriodMode,
} from "../../../shared/settings.ts";
import { BANKS, bankName, type PaymentInfo } from "../../../shared/orders.ts";
import { CHAIN_GAP_SEC, RESULT_SEC } from "../../../shared/auction.ts";

/** Đấu giá: tài khoản công ty nhận tiền, nối tiếp tự động, thời gian hiện kết quả. Không công khai (chỉ admin / người thắng). */
function AuctionCard() {
  const [pay, setPay] = useState<PaymentInfo>({ bank: BANKS[0].bin, account: "", name: "" });
  const [saved, setSaved] = useState<PaymentInfo | null | undefined>(undefined);
  const [chain, setChain] = useState<AuctionChain | null>(null);
  const [resultSec, setResultSec] = useState<number>(RESULT_SEC.default);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = (s: MarketSettings) => {
    setSaved(s.auctionPayment);
    if (s.auctionPayment) setPay(s.auctionPayment);
    setChain(s.auctionChain);
    setResultSec(s.auctionResultSec);
  };
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then((r) => apply(r.settings), (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (saved === undefined || !chain) return html`<div class="card"><h3>Đấu giá</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const put = async (body: Partial<MarketSettings>) => {
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
      apply(r.settings);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN"), ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  const save = (e: Event) => {
    e.preventDefault();
    const hasPay = pay.account.trim() !== "" || pay.name.trim() !== "";
    void put({ auctionPayment: hasPay ? pay : saved, auctionChain: chain, auctionResultSec: resultSec });
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Đấu giá</h3>
      <div class="field"><b>Tài khoản nhận tiền</b> <small class="muted">(người thắng chuyển khoản vào đây, nội dung là mã DG…)</small></div>
      ${saved === null && html`<p class="err">Chưa có: người thắng chưa thấy mã QR thanh toán.</p>`}
      <label>Ngân hàng
        <select value=${pay.bank} onChange=${(e: Event) => setPay({ ...pay, bank: val(e) })}>
          ${BANKS.map((b) => html`<option value=${b.bin}>${b.name}</option>`)}
        </select>
      </label>
      <label>Số tài khoản <input inputmode="numeric" value=${pay.account} onInput=${(e: Event) => setPay({ ...pay, account: val(e) })} /></label>
      <label>Tên chủ tài khoản <small class="muted">(tự viết hoa, bỏ dấu)</small>
        <input value=${pay.name} onInput=${(e: Event) => setPay({ ...pay, name: val(e) })} /></label>
      ${saved && html`<p class="muted"><small>Đang dùng: ${bankName(saved.bank)} · ${saved.account} · ${saved.name}</small></p>`}
      <label class="check">
        <input type="checkbox" checked=${chain.enabled} onChange=${(e: Event) => setChain({ ...chain, enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Nối tiếp tự động — món chốt xong thì món kế tiếp mở sau
      </label>
      <label>Khoảng nghỉ giữa hai món (giây)
        <input type="number" min=${CHAIN_GAP_SEC.min} max=${CHAIN_GAP_SEC.max} value=${chain.gapSec} disabled=${!chain.enabled}
          onInput=${(e: Event) => setChain({ ...chain, gapSec: Number(val(e)) })} /></label>
      <label>Hiện kết quả trên màn hình ít nhất (giây)
        <input type="number" min=${RESULT_SEC.min} max=${RESULT_SEC.max} value=${resultSec} onInput=${(e: Event) => setResultSec(Number(val(e)))} /></label>
      <p class="muted"><small>Tắt nối tiếp tự động thì mỗi món mở đúng giờ hẹn. Dù bật hay tắt, món kế tiếp luôn chờ ít nhất thời gian hiện kết quả
        sau khi món trước chốt.</small></p>
      <div class="row">
        <button class="primary" disabled=${busy}>Lưu</button>
        ${saved && html`<button type="button" class="danger" disabled=${busy}
          onClick=${() => { if (confirm("Xóa tài khoản nhận tiền đấu giá?")) { setPay({ bank: BANKS[0].bin, account: "", name: "" }); void put({ auctionPayment: null }); } }}>Xóa tài khoản</button>`}
      </div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}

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
      // Chỉ gửi phần cổng: các thẻ khác (sân khấu, nhân vật…) lưu riêng, không bị ghi đè bằng giá trị cũ.
      const body = { gateTheme: form.gateTheme, gateTitle: form.gateTitle };
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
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

export function SettingsTab({ imageBase }: { imageBase: string }) {
  return html`<${MarketCard} /><${LookCard} /><${AnnounceCard} imageBase=${imageBase} /><${DonationCard} imageBase=${imageBase} />
    <${AuctionCard} /><${AoiCard} />`;
}

/** URL ảnh để xem trước: ảnh đã upload (`stage/…`) ghép imageBase, link http(s) giữ nguyên. Dùng ảnh gốc (QR cần rõ nét). */
export const previewUrl = (image: string, imageBase: string) => (!image ? "" : /^https?:\/\//i.test(image) ? image : imageBase + image);

/** Ô ảnh: xem trước + nút tải ảnh lên (luồng ảnh slide sân khấu, `stage/{uuid}.webp`) + nút bỏ ảnh. */
function ImageField(p: {
  image: string; imageBase: string; label: string; onChange: (path: string) => void; onMsg: (m: { text: string; ok: boolean } | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [pct, setPct] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const url = previewUrl(p.image, p.imageBase);
  useEffect(() => setBroken(false), [url]);
  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setPct(0); p.onBusy(true); p.onMsg(null);
    try {
      const path = await uploadStageImage(file, (f) => setPct(Math.round(f * 100)));
      p.onChange(path);
      p.onMsg({ text: "Đã tải ảnh lên — bấm Lưu để dùng", ok: true });
    } catch (er) { p.onMsg({ text: `Không tải được ảnh: ${errMsg(er)}`, ok: false }); }
    setPct(null); p.onBusy(false);
  };
  const name = p.label.toLowerCase();
  return html`
    <div class="row wrap">
      ${url && !broken
        ? html`<a href=${url} target="_blank" rel="noopener" title="Mở ảnh gốc">
            <img src=${url} alt=${p.label} class="setting-img" onError=${() => setBroken(true)} /></a>`
        : html`<span class="muted">${url ? "Không tải được ảnh xem trước" : `Chưa có ${name}`}</span>`}
      <input ref=${fileRef} type="file" accept="image/*" hidden onChange=${pick} />
      <button type="button" disabled=${pct !== null} onClick=${() => fileRef.current?.click()}>
        ${pct !== null ? `Đang tải… ${pct}%` : url ? `Đổi ${name}` : `Tải ${name} lên`}</button>
      ${url && pct === null && html`<button type="button" onClick=${() => p.onChange("")}>Bỏ ảnh</button>`}
    </div>`;
}

/** Thẻ cài đặt một object (đọc từ /api/admin/settings, lưu riêng khóa của nó). */
function useSettingForm<K extends "donation" | "announcement">(key: K) {
  const [form, setForm] = useState<MarketSettings[K] | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then((r) => setForm(r.settings[key]), (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  const edit = (p: Partial<MarketSettings[K]>) => { setForm((f) => f && { ...f, ...p }); setMsg(null); };
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify({ [key]: form }) });
      setForm(r.settings[key]);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  return { form, msg, setMsg, busy, setBusy, edit, save };
}

/**
 * Hòm công đức: admin tải ảnh QR, nhập tiêu đề + thông điệp rồi bật.
 * Bật thì trong chợ hiện hai hòm lớn (cạnh sân khấu, đối diện bàn thờ Thần Tài); bấm vào hòm hiện popup QR.
 */
function DonationCard({ imageBase }: { imageBase: string }) {
  const { form, msg, setMsg, busy, setBusy, edit, save } = useSettingForm("donation");
  if (!form) return html`<div class="card"><h3>Hòm công đức</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>Hòm công đức (QR ủng hộ)</h3>
      <p class="muted"><small>Bật thì trong chợ có hai hòm công đức lớn: cạnh sân khấu và đối diện bàn thờ Thần Tài ở cổng.
        Người chơi bấm vào hòm để xem mã QR và thông điệp.</small></p>
      <${ImageField} image=${form.image} imageBase=${imageBase} label="Ảnh QR"
        onChange=${(image: string) => edit(image ? { image } : { image, enabled: false })} onMsg=${setMsg} onBusy=${setBusy} />
      <label>Tiêu đề
        <input value=${form.title} maxLength=${DONATION_TITLE_MAX} onInput=${(e: Event) => edit({ title: val(e) })} /></label>
      <label>Thông điệp
        <textarea rows="4" maxLength=${DONATION_MESSAGE_MAX} value=${form.message}
          onInput=${(e: Event) => edit({ message: (e.currentTarget as HTMLTextAreaElement).value })}></textarea></label>
      <label class="check">
        <input type="checkbox" checked=${form.enabled} disabled=${!form.image}
          onChange=${(e: Event) => edit({ enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Bật hòm công đức trong chợ
      </label>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}

/** Box thông báo / quảng cáo góc trên bên phải trong chợ: tiêu đề, ảnh, mô tả, link "Xem chi tiết"; bật / tắt. */
function AnnounceCard({ imageBase }: { imageBase: string }) {
  const { form, msg, setMsg, busy, setBusy, edit, save } = useSettingForm("announcement");
  if (!form) return html`<div class="card"><h3>Box thông báo</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>Box thông báo / quảng cáo</h3>
      <p class="muted"><small>Hiện ở góc trên bên phải trong chợ (dưới bảng Độ mượt) cho mọi người: quảng cáo, thông báo sự kiện.
        Người chơi thu gọn được; đổi nội dung thì box tự mở lại cho mọi người. Cần tiêu đề hoặc ảnh để bật.</small></p>
      <label>Tiêu đề
        <input value=${form.title} maxLength=${ANNOUNCE_TITLE_MAX} placeholder="vd. Đêm nhạc cuối tuần 20h thứ Bảy"
          onInput=${(e: Event) => edit({ title: val(e) })} /></label>
      <${ImageField} image=${form.image} imageBase=${imageBase} label="Ảnh"
        onChange=${(image: string) => edit({ image })} onMsg=${setMsg} onBusy=${setBusy} />
      <label>Mô tả
        <textarea rows="4" maxLength=${ANNOUNCE_DESC_MAX} value=${form.description}
          onInput=${(e: Event) => edit({ description: (e.currentTarget as HTMLTextAreaElement).value })}></textarea></label>
      <label>Link (URL) <small class="muted">— nút "Xem chi tiết"; bấm vào ảnh cũng mở link này</small>
        <input type="url" value=${form.url} placeholder="https://…" onInput=${(e: Event) => edit({ url: val(e) })} /></label>
      <label class="check">
        <input type="checkbox" checked=${form.enabled} disabled=${!form.title.trim() && !form.image}
          onChange=${(e: Event) => edit({ enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Hiện box thông báo trong chợ
      </label>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}

/**
 * Kiểu nhân vật và hiệu ứng không khí cho cả chợ. Người trong chợ thấy sau ~1 giây (không cần tải lại).
 * Ánh sáng theo giờ máy người xem: trước 12h trưa, 12–16h chiều, từ 16h tối.
 */
function LookCard() {
  const [form, setForm] = useState<{ avatarStyle: AvatarStyle; effects: Effects; showPerf: boolean } | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ settings: MarketSettings }>("/api/admin/settings").then(
      (r) => setForm({ avatarStyle: r.settings.avatarStyle, effects: r.settings.effects, showPerf: r.settings.showPerf }),
      (e) => setMsg({ text: errMsg(e), ok: false }),
    );
  }, []);
  if (!form) return html`<div class="card"><h3>Nhân vật & không khí</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ settings: MarketSettings }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(form) });
      setForm({ avatarStyle: r.settings.avatarStyle, effects: r.settings.effects, showPerf: r.settings.showPerf });
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  // Cập nhật theo giá trị mới nhất (đổi nhiều ô liền nhau không mất thay đổi trước).
  const setEffect = (key: EffectFlag, on: boolean) => setForm((f) => f && { ...f, effects: { ...f.effects, [key]: on } });
  const setPeriod = (period: PeriodMode) => setForm((f) => f && { ...f, effects: { ...f.effects, period } });

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Nhân vật & không khí</h3>
      <label>Kiểu nhân vật
        <select value=${form.avatarStyle} onChange=${(e: Event) => { const v = val(e) as AvatarStyle; setForm((f) => f && { ...f, avatarStyle: v }); }}>
          ${AVATAR_STYLES.map((t) => html`<option value=${t.id}>${t.label}</option>`)}
        </select>
      </label>
      <p class="muted"><small>Máy yếu (người chơi chọn hoặc tự hạ chất lượng "Thấp") luôn thấy nhân vật hình hộp cho mượt.</small></p>
      ${EFFECT_FIELDS.map((f) => html`
        <label class="check">
          <input type="checkbox" checked=${form.effects[f.key]}
            disabled=${f.key !== "dayCycle" && !form.effects.dayCycle}
            onChange=${(e: Event) => setEffect(f.key, (e.currentTarget as HTMLInputElement).checked)} />
          ${f.label}
        </label>
        ${f.key === "dayCycle" && html`
          <label>Buổi
            <select value=${form.effects.period} disabled=${!form.effects.dayCycle}
              onChange=${(e: Event) => setPeriod(val(e) as PeriodMode)}>
              ${PERIOD_MODES.map((m) => html`<option value=${m.id}>${m.label}</option>`)}
            </select>
          </label>`}`)}
      <p class="muted"><small>"Theo giờ máy người xem": trước 12h là trưa, 12h–16h là chiều, từ 16h là tối. Chọn một buổi cố định thì mọi người đều thấy buổi đó.
        Tắt "Ánh sáng trưa / chiều / tối" thì về ánh sáng ban ngày như trước và các hiệu ứng khác cũng tắt theo.
        Máy chất lượng "Thấp" tự bỏ bóng đổ, glow và viền tối.</small></p>
      <label class="check">
        <input type="checkbox" checked=${form.showPerf}
          onChange=${(e: Event) => { const on = (e.currentTarget as HTMLInputElement).checked; setForm((f) => f && { ...f, showPerf: on }); }} />
        Hiện bảng "Độ mượt" (FPS, ping…) ở góc trên bên phải
      </label>
      <p class="muted"><small>Tắt thì người chơi không thấy bảng (và nút đổi chất lượng Cao / Thấp trong bảng); máy yếu vẫn tự hạ chất lượng khi FPS thấp.</small></p>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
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
