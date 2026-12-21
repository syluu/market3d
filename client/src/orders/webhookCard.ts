import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { parseChatWebhook } from "../../../shared/notify.ts";

/**
 * Thẻ "Thông báo Google Chat": dán link Incoming Webhook, Lưu / Gửi thử / Tắt. Dùng ở tab Thanh toán của người bán
 * (đơn của sạp) và tab Cài đặt của admin (đấu giá).
 */
export function WebhookCard(p: {
  title: string;
  /** Câu mô tả khi nào có tin. */
  hint: string;
  load: () => Promise<string | null>;
  save: (url: string | null) => Promise<string | null>;
  test: (url: string) => Promise<void>;
  /** Chữ trạng thái / nút xóa link khi việc bật-tắt nằm ở công tắc riêng (mặc định: "Đang bật" / "Chưa bật" / "Tắt"). */
  labels?: { on: string; off: string; clear: string };
}) {
  const lb = p.labels ?? { on: "Đang bật", off: "Chưa bật", clear: "Tắt" };
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    p.load().then((u) => { setSaved(u); setUrl(u ?? ""); }, (e) => setMsg({ text: errMsg(e), ok: false }));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { setMsg({ text: errMsg(e), ok: false }); }
    setBusy(false);
  };
  const check = (): string | null | false => {
    const r = parseChatWebhook(url);
    if (!r.ok) { setMsg({ text: r.error, ok: false }); return false; }
    return r.value;
  };
  const save = (e: Event) => {
    e.preventDefault();
    const v = check();
    if (v === false) return;
    void run(async () => {
      const s = await p.save(v);
      setSaved(s); setUrl(s ?? "");
      setMsg({ text: s ? "Đã lưu" : "Đã tắt thông báo", ok: true });
    });
  };
  const test = () => {
    const v = check();
    if (v === false) return;
    if (!v) { setMsg({ text: "Dán link webhook trước khi gửi thử", ok: false }); return; }
    void run(async () => { await p.test(v); setMsg({ text: "Đã gửi tin thử — xem trong Space Google Chat", ok: true }); });
  };
  const off = () => {
    if (!confirm("Tắt thông báo Google Chat?")) return;
    void run(async () => { await p.save(null); setSaved(null); setUrl(""); setMsg({ text: "Đã tắt thông báo", ok: true }); });
  };

  if (saved === undefined && !msg) return html`<div class="card"><h3>${p.title}</h3><p class="muted">Đang tải…</p></div>`;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>${p.title}</h3>
      <p class="muted"><small>${p.hint}</small></p>
      <label>Link Incoming Webhook
        <input type="url" placeholder="https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…"
          value=${url} onInput=${(e: Event) => setUrl(val(e))} />
      </label>
      <p class=${saved ? "ok" : "muted"}><small>${saved ? lb.on : lb.off}</small></p>
      <div class="row">
        <button class="primary" disabled=${busy}>Lưu</button>
        <button type="button" disabled=${busy} onClick=${test}>Gửi thử</button>
        ${saved && html`<button type="button" class="danger" disabled=${busy} onClick=${off}>${lb.clear}</button>`}
      </div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
      <details>
        <summary><small>Cách lấy link webhook</small></summary>
        <ol class="muted"><small>
          <li>Mở Google Chat, vào (hoặc tạo) một Space — ví dụ "Đơn sạp A01".</li>
          <li>Bấm tên Space → <b>Apps & integrations</b> (Ứng dụng và tích hợp) → <b>Webhooks</b> → <b>Add webhook</b>.</li>
          <li>Đặt tên (nên trùng tên chợ — đây là tên người gửi hiện trong Google Chat), bấm Save, rồi chép link webhook dán vào ô trên.</li>
          <li>Bấm <b>Gửi thử</b> để chắc chắn tin tới được Space, rồi <b>Lưu</b>.</li>
        </small></ol>
        <p class="muted"><small>Nội dung tin luôn mở đầu bằng tên chợ (chữ trên cổng chào trong Cài đặt). Tên người gửi do Google Chat lấy
          theo tên webhook: muốn đổi thì sửa webhook trong Space (Apps & integrations → Webhooks).</small></p>
        <p class="muted"><small>Webhook chỉ có ở tài khoản Google Workspace (email công ty / tổ chức), Gmail cá nhân không tạo được.</small></p>
      </details>
    </form>`;
}
