import { useState } from "preact/hooks";
import { api } from "../api.ts";
import { errMsg, html, val } from "./html.ts";
import { SHOUT_BODY_MAX, SHOUT_TITLE_MAX, SHOUT_URL_MAX, type ShoutMsg } from "../../../shared/shout.ts";

type Msg = { text: string; ok: boolean } | null;

/**
 * Thẻ "Phát thông báo ngay" (tab Thông báo): gửi popup + tiếng chuông tới mọi người đang mở chợ 3D hoặc trang Đấu giá.
 * Không lưu lại — người vào sau không thấy. Server giới hạn 1 lần / 10 giây và ghi nhật ký.
 */
export function BroadcastCard() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const send = async () => {
    if (!confirm("Gửi thông báo này tới mọi người đang online?")) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ shout: ShoutMsg; online: number; auction: number }>("/api/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({ title: title.trim(), body: body.trim(), url: url.trim() }),
      });
      setMsg({ text: `Đã gửi tới ${r.online} người trong chợ 3D và ${r.auction} người đang mở trang Đấu giá lúc ${new Date().toLocaleTimeString("vi-VN")}`, ok: true });
      setTitle(""); setBody(""); setUrl("");
    } catch (er) { setMsg({ text: errMsg(er), ok: false }); }
    setBusy(false);
  };

  return html`
    <div class="card">
      <h3>📣 Phát thông báo ngay</h3>
      <p class="muted"><small>Hiện popup kèm tiếng chuông cho mọi người đang ở chợ 3D và trang Đấu giá ngay lúc gửi. Người vào sau sẽ không thấy — muốn hiện lâu thì dùng box bên dưới.</small></p>
      <label>Tiêu đề
        <input value=${title} maxLength=${SHOUT_TITLE_MAX} required onInput=${(e: Event) => { setTitle(val(e)); setMsg(null); }} /></label>
      <label>Nội dung
        <textarea rows="3" maxLength=${SHOUT_BODY_MAX} value=${body}
          onInput=${(e: Event) => { setBody((e.currentTarget as HTMLTextAreaElement).value); setMsg(null); }}></textarea></label>
      <label>Link
        <input value=${url} maxLength=${SHOUT_URL_MAX} placeholder="/auction/ hoặc https://…" onInput=${(e: Event) => { setUrl(val(e)); setMsg(null); }} /></label>
      <div class="row">
        <button type="button" class="primary" disabled=${busy || !title.trim()} onClick=${send}>Gửi ngay</button>
      </div>
      ${msg && html`<p class=${msg.ok ? "ok" : "err"}>${msg.text}</p>`}
    </div>`;
}
