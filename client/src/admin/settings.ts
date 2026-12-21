import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { BOTS_OFF_AT, BOTS_ON_AT, CROWD_AOI_MAX, CROWD_OFF, CROWD_ON } from "../../../shared/crowd.ts";
import { ImageField } from "./imageField.ts";
import type { AoiStatus } from "../../../shared/admin.ts";
import {
  AVATAR_STYLES, BOTS_MAX, DONATION_MESSAGE_MAX, DONATION_TITLE_MAX, EFFECT_FIELDS, GATE_THEMES, GATE_TITLE_MAX, PERIOD_MODES,
  type AuctionChain, type AvatarStyle, type BotSettings, type EffectFlag, type Effects, type GateTheme, type MarketSettings, type PeriodMode,
} from "../../../shared/settings.ts";
import { BANKS, bankName, type PaymentInfo } from "../../../shared/orders.ts";
import { CHAIN_GAP_SEC, RESULT_SEC } from "../../../shared/auction.ts";
import { WebhookCard } from "../orders/webhookCard.ts";
import { fetchSettings, saveSettings, type SettingVersions } from "./settingsApi.ts";
import { TAROT_AI_MODELS, TAROT_LIMIT_PER_DAY, TAROT_LIMIT_PER_USER, TAROT_MODEL_RE, type TarotAiLimit, type TarotAiReply } from "../../../shared/tarotAi.ts";

/**
 * Đọc / lưu riêng một khóa cài đặt, giữ phiên bản đã đọc: lưu gửi kèm phiên bản → người khác vừa sửa khóa này thì
 * server trả 409 "Người khác vừa sửa cài đặt này — hãy tải lại." (hiện thẳng ở thẻ). Lưu xong dùng phiên bản mới.
 */
function useSettingKey<K extends keyof MarketSettings>(key: K) {
  const ver = useRef<SettingVersions>({});
  return {
    load: async (): Promise<MarketSettings[K]> => {
      const r = await fetchSettings();
      ver.current = { ...ver.current, [key]: r.versions[key] };
      return r.settings[key];
    },
    save: async (value: MarketSettings[K]): Promise<MarketSettings[K]> => {
      const r = await saveSettings({ [key]: value } as Partial<MarketSettings>, ver.current);
      ver.current = { ...ver.current, [key]: r.versions[key] };
      return r.settings[key];
    },
  };
}
const testHook = (target: "auction" | "auctionPublic" | "market" | "donation") => (url: string) =>
  api<void>("/api/admin/notify/test", { method: "POST", body: JSON.stringify({ webhook: url, target }) });

/**
 * Webhook thông tin đấu giá: Space chung cho mọi người trong chợ — món bắt đầu (kèm link trả giá) và món chốt (giá cuối,
 * tag người thắng). Công tắc riêng: tắt thì giữ link, bật lại dùng tiếp.
 */
function AuctionPublicWebhookCard() {
  const [on, setOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const notify = useSettingKey("auctionPublicNotify");
  const hook = useSettingKey("auctionPublicWebhook");
  const title = "Webhook thông tin đấu giá (Space cho mọi người trong chợ)";
  useEffect(() => { notify.load().then(setOn, (e) => setMsg({ text: errMsg(e), ok: false })); }, []);
  if (on === null) return html`<div class="card"><h3>${title}</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;
  const toggle = async (v: boolean) => {
    setBusy(true);
    try { setOn(await notify.save(v)); setMsg({ text: v ? "Đã bật gửi tin đấu giá" : "Đã tắt gửi tin đấu giá", ok: true }); }
    catch (e) { setMsg({ text: errMsg(e), ok: false }); }
    setBusy(false);
  };
  return html`
    <div class="card">
      <h3>${title}</h3>
      <label class="check">
        <input type="checkbox" checked=${on} disabled=${busy} onChange=${(e: Event) => { void toggle((e.currentTarget as HTMLInputElement).checked); }} />
        Bật gửi tin đấu giá
      </label>
      <p class="muted"><small>Khi một món bắt đầu: tin kèm link vào trả giá. Khi món chốt: giá cuối và tag người thắng (người thắng cần
        đã đăng nhập chợ bằng Google và ở trong Space). Tắt thì giữ link bên dưới, bật lại là gửi tiếp.</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>
    <${WebhookCard} title="Link webhook thông tin đấu giá"
      hint=${"Dán link Incoming Webhook của Space chung (mọi người trong chợ). Tin không có email hay hướng dẫn chuyển khoản của người thắng."}
      labels=${{ on: "Đã lưu link", off: "Chưa có link", clear: "Xóa link" }}
      load=${hook.load} save=${hook.save} test=${testHook("auctionPublic")} />`;
}

/** Webhook theo dõi thanh toán đấu giá: Space của admin — món chốt có người thắng, người thắng báo đã chuyển khoản, món chờ duyệt. */
function AuctionWebhookCard() {
  const hook = useSettingKey("auctionWebhook");
  return html`<${WebhookCard} title="Webhook theo dõi thanh toán đấu giá (Space admin)"
    hint=${"Dành cho admin: khi món chốt có người thắng, khi người thắng bấm \u201CTôi đã chuyển khoản\u201D (mã DG…, món, số tiền, người thắng) và khi có món mới chờ duyệt, chợ gửi tin vào Space này để kiểm tra tài khoản công ty."}
    load=${hook.load} save=${hook.save} test=${testHook("auction")} />`;
}

/**
 * Đơn của sạp: cho người bán tự khai webhook (mỗi sạp một Space) hoặc admin khai một webhook chung cho mọi sạp
 * (các người bán cùng một Space; tin luôn tag chủ sạp).
 */
function OrderWebhookCard() {
  const [own, setOwn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const sellerHooks = useSettingKey("sellerWebhooks");
  const marketHook = useSettingKey("marketWebhook");
  useEffect(() => { sellerHooks.load().then(setOwn, (e) => setMsg({ text: errMsg(e), ok: false })); }, []);
  if (own === null) return html`<div class="card"><h3>Đơn hàng: thông báo qua Google Chat</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;
  const toggle = async (v: boolean) => {
    setBusy(true);
    try { setOwn(await sellerHooks.save(v)); setMsg({ text: "Đã lưu", ok: true }); }
    catch (e) { setMsg({ text: errMsg(e), ok: false }); }
    setBusy(false);
  };
  return html`
    <div class="card">
      <h3>Đơn hàng: thông báo qua Google Chat</h3>
      <label class="check">
        <input type="checkbox" checked=${own} disabled=${busy} onChange=${(e: Event) => { void toggle((e.currentTarget as HTMLInputElement).checked); }} />
        Cho người bán tự khai webhook (tab Thanh toán của mỗi sạp)
      </label>
      <p class="muted"><small>${own
        ? "Mỗi sạp gửi vào Space riêng của người bán. Tắt để dùng một Space chung cho mọi sạp (khai link bên dưới); webhook người bán đã khai được giữ lại, bật lại thì dùng tiếp."
        : "Mọi sạp gửi vào webhook chung bên dưới. Tin luôn tag chủ sạp (người bán cần được mời vào Space và đã đăng nhập chợ ít nhất một lần)."}</small></p>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>
    ${!own && html`<${WebhookCard} title="Webhook chung cho đơn của mọi sạp"
      hint=${"Khi người mua bấm \u201CTôi đã chuyển khoản\u201D ở bất kỳ sạp nào, chợ gửi tin (sạp, mã đơn, số tiền, món) vào Space này và tag chủ sạp."}
      load=${marketHook.load} save=${marketHook.save} test=${testHook("market")} />`}`;
}

/** Đấu giá: tài khoản công ty nhận tiền, nối tiếp tự động, thời gian hiện kết quả. Không công khai (chỉ admin / người thắng). */
function AuctionCard() {
  const [pay, setPay] = useState<PaymentInfo>({ bank: BANKS[0].bin, account: "", name: "" });
  const [saved, setSaved] = useState<PaymentInfo | null | undefined>(undefined);
  const [chain, setChain] = useState<AuctionChain | null>(null);
  const [resultSec, setResultSec] = useState<number>(RESULT_SEC.default);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ver = useRef<SettingVersions>({});
  const apply = (s: MarketSettings) => {
    setSaved(s.auctionPayment);
    if (s.auctionPayment) setPay(s.auctionPayment);
    setChain(s.auctionChain);
    setResultSec(s.auctionResultSec);
  };
  useEffect(() => {
    fetchSettings().then((r) => { apply(r.settings); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (saved === undefined || !chain) return html`<div class="card"><h3>Đấu giá</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const put = async (body: Partial<MarketSettings>) => {
    setBusy(true);
    try {
      const r = await saveSettings(body, ver.current);
      ver.current = r.versions;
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
  const ver = useRef<SettingVersions>({});
  useEffect(() => {
    fetchSettings().then((r) => { setForm(r.settings); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  if (!form) return html`<div class="card"><h3>Cổng chào</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Chỉ gửi phần cổng: các thẻ khác (sân khấu, nhân vật…) lưu riêng, không bị ghi đè bằng giá trị cũ.
      const body = { gateTheme: form.gateTheme, gateTitle: form.gateTitle };
      const r = await saveSettings(body, ver.current);
      ver.current = r.versions;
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

/** Các mục của tab Cài đặt: id (lưu trạng thái mở), tiêu đề, mô tả ngắn hiện cả khi thu gọn. */
const SECTIONS = [
  { id: "gate", title: "Cổng chào", hint: "Chủ đề trang trí, chữ trên cổng" },
  { id: "look", title: "Nhân vật & không khí", hint: "Kiểu nhân vật, ánh sáng, hiệu ứng" },
  { id: "donation", title: "Ủng hộ quỹ", hint: "Tài khoản quỹ, mã QR, thông báo Google Chat" },
  { id: "orders", title: "Đơn hàng: thông báo qua Google Chat", hint: "Webhook riêng từng sạp hoặc chung" },
  { id: "auction", title: "Đấu giá", hint: "Tài khoản nhận tiền, nối tiếp tự động, tin Google Chat cho mọi người và cho admin" },
  { id: "tarot", title: "Thầy Tarot AI", hint: "AI viết lời giải theo câu hỏi của khách" },
  { id: "bots", title: "Bot dạo chợ", hint: "Thêm người đi dạo cho chợ đông, hoặc để thử tải" },
  { id: "aoi", title: "AOI – tầm nhìn", hint: "Số người và bán kính mỗi người thấy" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const OPEN_KEY = "dash.settingsOpen";
function loadOpen(): Set<string> {
  try { const v: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]"); return new Set(Array.isArray(v) ? v.map(String) : []); }
  catch { return new Set(); }
}

/**
 * Tab Cài đặt: mỗi nhóm là một mục bấm để mở / thu gọn (mặc định thu gọn, nhớ theo máy). Mục thu gọn vẫn giữ
 * nội dung đang sửa dở. Tiêu đề thẻ đầu tiên trong mục trùng tiêu đề mục nên được ẩn bằng CSS.
 */
export function SettingsTab({ imageBase }: { imageBase: string }) {
  const [open, setOpen] = useState(loadOpen);
  const update = (next: Set<string>) => {
    setOpen(next);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...next])); } catch { /* chế độ riêng tư: chỉ nhớ trong phiên */ }
  };
  const toggle = (id: string, on: boolean) => {
    if (open.has(id) === on) return;
    const next = new Set(open);
    if (on) next.add(id); else next.delete(id);
    update(next);
  };
  const body: Record<SectionId, unknown> = {
    gate: html`<${MarketCard} />`,
    look: html`<${LookCard} />`,
    donation: html`<${DonationCard} imageBase=${imageBase} />`,
    orders: html`<${OrderWebhookCard} />`,
    auction: html`<${AuctionCard} /><${AuctionPublicWebhookCard} /><${AuctionWebhookCard} />`,
    tarot: html`<${TarotAiCard} />`,
    bots: html`<${BotCard} />`,
    aoi: html`<${AoiCard} />`,
  };
  const allOpen = open.size >= SECTIONS.length;
  return html`
    <div class="bar fold-bar">
      <button type="button" onClick=${() => update(allOpen ? new Set() : new Set(SECTIONS.map((s) => s.id)))}>
        ${allOpen ? "Thu gọn tất cả" : "Mở tất cả"}</button>
    </div>
    ${SECTIONS.map((s) => html`
      <details class="fold" key=${s.id} open=${open.has(s.id)}
        onToggle=${(e: Event) => toggle(s.id, (e.currentTarget as HTMLDetailsElement).open)}>
        <summary><span class="fold-title">${s.title}</span><small class="fold-hint">${s.hint}</small></summary>
        <div class="fold-body">${body[s.id]}</div>
      </details>`)}`;
}

/** Thẻ cài đặt một object (đọc từ /api/admin/settings, lưu riêng khóa của nó). */
function useSettingForm<K extends "donation">(key: K) {
  const [form, setForm] = useState<MarketSettings[K] | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ver = useRef<SettingVersions>({});
  useEffect(() => {
    fetchSettings().then((r) => { setForm(r.settings[key]); ver.current = r.versions; }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);
  const edit = (p: Partial<MarketSettings[K]>) => { setForm((f) => f && { ...f, ...p }); setMsg(null); };
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await saveSettings({ [key]: form } as Partial<MarketSettings>, ver.current);
      ver.current = r.versions;
      setForm(r.settings[key]);
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  return { form, msg, setMsg, busy, setBusy, edit, save };
}

/**
 * Hòm công đức: tài khoản nhận ủng hộ (có thì người ủng hộ được tạo mã VietQR riêng và lên bảng vinh danh khi được xác nhận
 * ở tab Ủng hộ), mục tiêu quỹ, hoặc chỉ ảnh QR tĩnh như trước; tiêu đề + thông điệp rồi bật.
 * Bật thì trong chợ hiện hai hòm lớn (cạnh sân khấu, đối diện bàn thờ Thần Tài) và bảng "Quỹ thiện nguyện" ở góc phải.
 */
function DonationCard({ imageBase }: { imageBase: string }) {
  const { form, msg, setMsg, busy, setBusy, edit, save } = useSettingForm("donation");
  const hook = useSettingKey("donationWebhook");
  if (!form) return html`<div class="card"><h3>Ủng hộ quỹ</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;
  const pay = form.payment ?? { bank: BANKS[0].bin, account: "", name: "" };
  const editPay = (p: Partial<PaymentInfo>) => {
    const next = { ...pay, ...p };
    edit({ payment: next.account.trim() || next.name.trim() ? next : null });
  };
  const canEnable = !!form.image || !!form.payment;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>Ủng hộ quỹ (quyên góp)</h3>
      <p class="muted"><small>Bật thì trong chợ có bảng QR ủng hộ cạnh sân khấu và thùng ủng hộ hình hộp quà đối diện bàn thờ Thần Tài ở cổng và bảng
        "Quỹ thiện nguyện" ở góc phải. <b>Khai tài khoản nhận</b> để người ủng hộ được tạo mã QR riêng (số tiền + nội dung UH…),
        bấm "Tôi đã chuyển khoản", rồi admin / cộng tác viên xác nhận ở tab <b>Ủng hộ</b> → tên lên bảng vinh danh
        (hoặc "Người ẩn danh") và chạy chữ cảm ơn trên thanh trên cùng. Không khai tài khoản thì chỉ hiện ảnh QR tĩnh,
        không có bảng vinh danh theo tên.</small></p>
      <div class="field"><b>Tài khoản nhận ủng hộ</b> <small class="muted">(nên là tài khoản riêng của quỹ)</small></div>
      <label>Ngân hàng
        <select value=${pay.bank} onChange=${(e: Event) => editPay({ bank: val(e) })}>
          ${BANKS.map((b) => html`<option value=${b.bin}>${b.name}</option>`)}
        </select></label>
      <label>Số tài khoản <input inputmode="numeric" value=${pay.account} onInput=${(e: Event) => editPay({ account: val(e) })} /></label>
      <label>Tên chủ tài khoản <small class="muted">(tự viết hoa, bỏ dấu)</small>
        <input value=${pay.name} onInput=${(e: Event) => editPay({ name: val(e) })} /></label>
      <label>Mục tiêu quyên góp (đồng) <small class="muted">— 0 = không hiện thanh tiến độ</small>
        <input type="number" min="0" step="1000000" value=${form.goal} onInput=${(e: Event) => edit({ goal: Math.max(0, Math.round(Number(val(e)) || 0)) })} /></label>
      <label class="check">
        <input type="checkbox" checked=${form.showTotal} onChange=${(e: Event) => edit({ showTotal: (e.currentTarget as HTMLInputElement).checked })} />
        Hiện tổng tiền đã quyên góp (và thanh tiến độ) trên bảng vinh danh
      </label>
      <label class="check">
        <input type="checkbox" checked=${form.showAmounts} onChange=${(e: Event) => edit({ showAmounts: (e.currentTarget as HTMLInputElement).checked })} />
        Hiện số tiền từng lượt ủng hộ bên cạnh tên (bảng vinh danh, chữ chạy, màn hình sân khấu)
      </label>
      <${ImageField} image=${form.image} imageBase=${imageBase} label="Ảnh QR tĩnh (tùy chọn)"
        onChange=${(image: string) => edit({ image })} onMsg=${setMsg} onBusy=${setBusy} />
      <label>Tiêu đề
        <input value=${form.title} maxLength=${DONATION_TITLE_MAX} onInput=${(e: Event) => edit({ title: val(e) })} /></label>
      <label>Thông điệp
        <textarea rows="4" maxLength=${DONATION_MESSAGE_MAX} value=${form.message}
          onInput=${(e: Event) => edit({ message: (e.currentTarget as HTMLTextAreaElement).value })}></textarea></label>
      <label class="check">
        <input type="checkbox" checked=${form.enabled} disabled=${!canEnable && !form.enabled}
          onChange=${(e: Event) => edit({ enabled: (e.currentTarget as HTMLInputElement).checked })} />
        Bật ủng hộ quỹ trong chợ ${!canEnable && html`<small class="muted">(cần tài khoản hoặc ảnh QR)</small>`}
      </label>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>
    <${WebhookCard} title="Ủng hộ: thông báo qua Google Chat"
      hint=${"Khi người ủng hộ bấm \u201CTôi đã chuyển khoản\u201D, chợ gửi tin (mã UH…, số tiền, tên, email) vào Space này để kiểm tra tài khoản quỹ rồi xác nhận ở tab Ủng hộ."}
      load=${hook.load} save=${hook.save} test=${testHook("donation")} />`;
}

/**
 * Kiểu nhân vật và hiệu ứng không khí cho cả chợ. Người trong chợ thấy sau ~1 giây (không cần tải lại).
 * Ánh sáng theo giờ máy người xem: trước 12h trưa, 12–16h chiều, từ 16h tối.
 */
function LookCard() {
  const [form, setForm] = useState<{ avatarStyle: AvatarStyle; effects: Effects; showPerf: boolean; nameTagBox: boolean } | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ver = useRef<SettingVersions>({});
  useEffect(() => {
    fetchSettings().then(
      (r) => {
        ver.current = r.versions;
        setForm({ avatarStyle: r.settings.avatarStyle, effects: r.settings.effects, showPerf: r.settings.showPerf, nameTagBox: r.settings.nameTagBox });
      },
      (e) => setMsg({ text: errMsg(e), ok: false }),
    );
  }, []);
  if (!form) return html`<div class="card"><h3>Nhân vật & không khí</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await saveSettings(form, ver.current);
      ver.current = r.versions;
      setForm({ avatarStyle: r.settings.avatarStyle, effects: r.settings.effects, showPerf: r.settings.showPerf, nameTagBox: r.settings.nameTagBox });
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
      <label class="check">
        <input type="checkbox" checked=${form.nameTagBox}
          onChange=${(e: Event) => { const on = (e.currentTarget as HTMLInputElement).checked; setForm((f) => f && { ...f, nameTagBox: on }); }} />
        Tên trên đầu nhân vật có nền + viền
      </label>
      <p class="muted"><small>Tắt thì tên chỉ còn chữ (chữ trắng viền tối mảnh, tên của chính mình màu xanh nhạt), nhìn thoáng hơn.
        Bảng vàng "Chủ sạp đang dạo chợ" vẫn giữ nền.</small></p>
      <div class="row"><button class="primary" disabled=${busy}>Lưu</button></div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </form>`;
}

interface TarotStatus { keySet: boolean; usedToday: number }
type TarotTest = { ok: true; ms: number; question: string; reply: TarotAiReply } | { ok: false; ms: number; error: string };

/**
 * Thầy Tarot AI: bật thì khách gõ câu hỏi và model trên OpenRouter viết lời giải theo 3 lá đã rút; tắt (hoặc AI lỗi /
 * hết lượt) thì lời giải cố định như trước. Khóa OPENROUTER_API_KEY đặt trên server, không nhập ở đây.
 */
function TarotAiCard() {
  const [form, setForm] = useState<{ tarotAi: boolean; tarotAiModel: string; tarotAiLimit: TarotAiLimit } | null>(null);
  const [st, setSt] = useState<TarotStatus | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TarotTest | "running" | null>(null);
  const ver = useRef<SettingVersions>({});
  const loadStatus = () => api<TarotStatus>("/api/admin/tarot").then(setSt, () => {});
  useEffect(() => {
    fetchSettings().then(
      (r) => { ver.current = r.versions; setForm({ tarotAi: r.settings.tarotAi, tarotAiModel: r.settings.tarotAiModel, tarotAiLimit: r.settings.tarotAiLimit }); },
      (e) => setMsg({ text: errMsg(e), ok: false }),
    );
    void loadStatus();
  }, []);
  if (!form) return html`<div class="card"><h3>Thầy Tarot AI</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const modelOk = TAROT_MODEL_RE.test(form.tarotAiModel.trim());
  const lim = form.tarotAiLimit;
  const inRange = (v: number, r: { min: number; max: number }) => Number.isInteger(v) && v >= r.min && v <= r.max;
  const limitOk = inRange(lim.perUser, TAROT_LIMIT_PER_USER) && inRange(lim.perDay, TAROT_LIMIT_PER_DAY);
  const setLimit = (p: Partial<TarotAiLimit>) => { setForm((f) => f && { ...f, tarotAiLimit: { ...f.tarotAiLimit, ...p } }); setMsg(null); };
  const num = (e: Event) => { const v = (e.currentTarget as HTMLInputElement).value.trim(); return v === "" ? NaN : Number(v); };
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await saveSettings({ tarotAi: form.tarotAi, tarotAiModel: form.tarotAiModel.trim(), tarotAiLimit: form.tarotAiLimit }, ver.current);
      ver.current = r.versions;
      setForm({ tarotAi: r.settings.tarotAi, tarotAiModel: r.settings.tarotAiModel, tarotAiLimit: r.settings.tarotAiLimit });
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — người trong chợ thấy sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };
  const runTest = async () => {
    setTest("running");
    try { setTest(await api<TarotTest>("/api/admin/tarot/test", { method: "POST", body: JSON.stringify({ model: form.tarotAiModel.trim() }) })); }
    catch (err) { setTest({ ok: false, ms: 0, error: errMsg(err) }); }
    void loadStatus();
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Thầy Tarot AI</h3>
      ${st && (st.keySet
        ? html`<p class="ok"><small>✓ Server đã có khóa OpenRouter. Hôm nay cả chợ đã xem ${st.usedToday} lượt bằng AI.</small></p>`
        : html`<p class="err"><small>Server chưa có khóa OpenRouter: đặt biến môi trường <code>OPENROUTER_API_KEY</code> rồi khởi động lại server.
            Chưa có khóa thì lều Tarot vẫn dùng lời giải cố định dù bật ô dưới đây.</small></p>`)}
      <label class="check">
        <input type="checkbox" checked=${form.tarotAi}
          onChange=${(e: Event) => { const on = (e.currentTarget as HTMLInputElement).checked; setForm((f) => f && { ...f, tarotAi: on }); setMsg(null); }} />
        Dùng AI viết lời giải theo câu hỏi riêng của khách
      </label>
      <p class="muted"><small>Bật: chọn chủ đề xong khách được gõ câu hỏi (không bắt buộc), lật 3 lá xong thầy AI giải bài theo câu hỏi đó.
        Tắt, AI lỗi hoặc khách hết lượt trong ngày: dùng lời giải cố định như trước.</small></p>
      <div class="row">
        <label>Lượt mỗi người / ngày
          <input type="number" min=${TAROT_LIMIT_PER_USER.min} max=${TAROT_LIMIT_PER_USER.max} step="1"
            value=${Number.isNaN(lim.perUser) ? "" : lim.perUser} onInput=${(e: Event) => setLimit({ perUser: num(e) })} />
        </label>
        <label>Lượt cả chợ / ngày
          <input type="number" min=${TAROT_LIMIT_PER_DAY.min} max=${TAROT_LIMIT_PER_DAY.max} step="1"
            value=${Number.isNaN(lim.perDay) ? "" : lim.perDay} onInput=${(e: Event) => setLimit({ perDay: num(e) })} />
        </label>
      </div>
      ${!limitOk && html`<p class="err"><small>Lượt mỗi người: số nguyên ${TAROT_LIMIT_PER_USER.min}–${TAROT_LIMIT_PER_USER.max}.
        Lượt cả chợ: số nguyên ${TAROT_LIMIT_PER_DAY.min}–${TAROT_LIMIT_PER_DAY.max.toLocaleString("vi-VN")}.</small></p>`}
      <p class="muted"><small>Tính theo ngày giờ Việt Nam, sang ngày mới thì đếm lại. Hết lượt khách vẫn xem bói được, thầy giải theo sách
        (lời giải cố định). Khách thấy số lượt còn lại khi gõ câu hỏi.
        ${limitOk && ` Lượt cả chợ là trần chi phí: ${lim.perDay.toLocaleString("vi-VN")} lượt với model mặc định tối đa khoảng ${(lim.perDay * 0.0005).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} USD một ngày.`}</small></p>
      <label>Model (OpenRouter)
        <input list="tarot-models" value=${form.tarotAiModel} maxlength="100" spellcheck=${false}
          onInput=${(e: Event) => { const v = val(e); setForm((f) => f && { ...f, tarotAiModel: v }); setMsg(null); }} />
        <datalist id="tarot-models">${TAROT_AI_MODELS.map((m) => html`<option value=${m} />`)}</datalist>
      </label>
      ${!modelOk && html`<p class="err"><small>Tên model có dạng nhà-cung-cấp/tên-model, vd. anthropic/claude-haiku-5.5</small></p>`}
      <p class="muted"><small>Mặc định anthropic/claude-haiku-5.5: nhanh, viết tiếng Việt tốt, khoảng 0,0005 USD một lượt xem.
        Tên model xem ở openrouter.ai/models. Bấm "Thử" để kiểm tra model trước khi lưu.</small></p>
      <div class="row">
        <button class="primary" disabled=${busy || !modelOk || !limitOk}>Lưu</button>
        <button type="button" disabled=${test === "running" || !modelOk || !st?.keySet} onClick=${runTest}>
          ${test === "running" ? "Đang thử…" : "Thử một lượt"}</button>
      </div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
      ${test && test !== "running" && (test.ok
        ? html`<div class="tarot-test">
            <p class="ok"><small>Model trả lời sau ${(test.ms / 1000).toFixed(1)} giây. Câu hỏi thử: "${test.question}" (Chàng Khờ · Ẩn Sĩ · Mặt Trời)</small></p>
            ${test.reply.lines.map((l, i) => html`<p><b>${["Quá khứ", "Hiện tại", "Tương lai"][i]}:</b> ${l}</p>`)}
            <p><i>“${test.reply.advice}”</i></p>
          </div>`
        : html`<p class="err">Thử không được: ${test.error}</p>`)}
    </form>`;
}

/** Bot dạo chợ: bật / tắt và số bot. Lưu DB (server khởi động lại vẫn giữ), room thêm / bớt bot sau khoảng 1 giây. */
function BotCard() {
  const key = useSettingKey("bots");
  const [form, setForm] = useState<BotSettings | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { key.load().then(setForm, (e) => setMsg({ text: errMsg(e), ok: false })); }, []);
  if (!form) return html`<div class="card"><h3>Bot dạo chợ</h3><p class=${msg ? "err" : "muted"}>${msg?.text ?? "Đang tải…"}</p></div>`;

  const countOk = Number.isInteger(form.count) && form.count >= 0 && form.count <= BOTS_MAX;
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      setForm(await key.save(form));
      setMsg({ text: "Đã lưu lúc " + new Date().toLocaleTimeString("vi-VN") + " — trong chợ đổi sau khoảng 1 giây", ok: true });
    } catch (err) { setMsg({ text: errMsg(err), ok: false }); }
    setBusy(false);
  };

  return html`
    <form class="card" onSubmit=${save}>
      <h3>Bot dạo chợ</h3>
      <label class="check">
        <input type="checkbox" checked=${form.enabled}
          onChange=${(e: Event) => { setForm({ ...form, enabled: (e.currentTarget as HTMLInputElement).checked }); setMsg(null); }} />
        Bật bot dạo chợ
      </label>
      <label>Số bot (0–${BOTS_MAX})
        <input type="number" step="1" min="0" max=${BOTS_MAX} value=${form.count}
          onInput=${(e: Event) => { setForm({ ...form, count: Number(val(e)) }); setMsg(null); }} />
      </label>
      ${!countOk && html`<p class="err"><small>Số bot phải là số nguyên từ 0 đến ${BOTS_MAX}.</small></p>`}
      <p class="muted"><small>Bot có tên và trang phục ngẫu nhiên, trông như người thật: đi dọc chợ, ghé đứng xem các sạp, xuống xem sân khấu.
        Bot không chat, không mua hàng, không chơi trò nào. Số người online trong chợ tính cả bot; số online ở trang quản trị chỉ đếm người thật.</small></p>
      <p class="muted"><small>Mỗi người chỉ nhận dữ liệu của những người gần nhất (xem mục AOI), nên thêm bot không làm băng thông vượt mức đó.
        Máy yếu có thể giật hơn khi quanh mình đông người: hạ chất lượng hình ảnh xuống Thấp sẽ nhẹ hơn.</small></p>
      <div class="row"><button class="primary" disabled=${busy || !countOk}>Lưu</button></div>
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
    <p>Đang online: <b>${st.online}</b> · Mỗi người thấy trung bình: <b>${st.visibleAvg}</b> người</p>
    ${st.crowd?.crowded && html`<p class="ok"><small>Chợ đông: server đang tự giới hạn mỗi người thấy tối đa <b>${st.crowd.aoiMax}</b> người gần nhất
      (vắng lại thì tự trả về số bạn đặt ở trên).</small></p>`}
    ${st.crowd?.botsPaused && html`<p class="muted"><small>Đã đủ người thật: bot dạo chợ tạm rút, vắng lại thì tự quay lại.</small></p>`}
    <p class="muted"><small>Tự động khi đông: từ ${CROWD_ON} người mỗi người thấy tối đa ${CROWD_AOI_MAX} người (dưới ${CROWD_OFF} thì trả lại);
      từ ${BOTS_OFF_AT} người thật thì bot rút (dưới ${BOTS_ON_AT} thì quay lại).</small></p>`;
}
