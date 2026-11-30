import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { sellerApi } from "../orders/api.ts";
import { vietQrPayload } from "../../../shared/vietqr.ts";
import { BANKS, bankName, type PaymentInfo } from "../../../shared/orders.ts";
import { WebhookCard } from "../orders/webhookCard.ts";

/** Thông báo Google Chat: tự khai webhook (admin cho phép) hoặc chỉ báo là admin đang gửi vào Space chung. */
function SellerNotifyCard() {
  const [info, setInfo] = useState<{ allowed: boolean; shared: boolean } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { sellerApi.notify().then(setInfo, (e) => setErr(errMsg(e))); }, []);
  if (!info) return html`<div class="card"><h3>Thông báo qua Google Chat</h3><p class=${err ? "err" : "muted"}>${err || "Đang tải…"}</p></div>`;
  if (!info.allowed) {
    return html`<div class="card">
      <h3>Thông báo qua Google Chat</h3>
      <p class="muted"><small>${info.shared
        ? "Admin đang gửi thông báo đơn của mọi sạp vào một Space Google Chat chung. Khi người mua báo đã chuyển khoản, tin sẽ tag tên bạn — hãy chắc là bạn đã được mời vào Space đó."
        : "Admin đang dùng webhook chung cho mọi sạp nhưng chưa khai link, nên tạm thời chưa có tin Google Chat. Bạn vẫn nhận popup trong chợ."}</small></p>
    </div>`;
  }
  return html`<${WebhookCard} title="Thông báo qua Google Chat"
    hint=${"Khi người mua bấm \u201CTôi đã chuyển khoản\u201D, chợ gửi tin vào Space Google Chat của bạn (mã đơn, số tiền, món) và tag tên bạn, để bạn mở app ngân hàng kiểm tra."}
    load=${async () => (await sellerApi.notify()).webhook} save=${sellerApi.setNotify} test=${sellerApi.testNotify} />`;
}

export function SellerPaymentTab() {
  const [form, setForm] = useState<PaymentInfo>({ bank: BANKS[0].bin, account: "", name: "" });
  const [saved, setSaved] = useState<PaymentInfo | null | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [qrFail, setQrFail] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    sellerApi.payment().then((p) => { setSaved(p); if (p) setForm(p); }, (e) => setErr(errMsg(e)));
  }, []);
  useEffect(() => {
    if (!saved) return;
    let live = true;
    setQrFail(false);
    void (async () => {
      try {
        const { toCanvas } = await import("qrcode"); // chỉ tải khi cần
        if (live && canvas.current) await toCanvas(canvas.current, vietQrPayload({ bin: saved.bank, account: saved.account }), { width: 200, margin: 2 });
      } catch { if (live) setQrFail(true); }
    })();
    return () => { live = false; };
  }, [saved]);

  const save = async (e: Event) => {
    e.preventDefault();
    try {
      const p = await sellerApi.setPayment(form);
      setSaved(p);
      if (p) setForm(p);
      setMsg("Đã lưu");
      setErr("");
    } catch (ex) { setErr(errMsg(ex)); setMsg(""); }
  };
  const clear = async () => {
    if (!confirm("Xoá thông tin nhận tiền? Người mua sẽ không đặt được hàng của sạp cho tới khi bạn nhập lại.")) return;
    try { await sellerApi.setPayment(null); setSaved(null); setMsg("Đã xoá"); setErr(""); } catch (ex) { setErr(errMsg(ex)); }
  };

  if (saved === undefined && !err) return html`<p class="muted">Đang tải…</p>`;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>Tài khoản nhận tiền</h3>
      ${saved === null && html`<p class="err">Chưa có tài khoản: người mua chưa đặt được hàng của sạp bạn.</p>`}
      <label>Ngân hàng
        <select value=${form.bank} onChange=${(e: Event) => setForm({ ...form, bank: val(e) })}>
          ${BANKS.map((b) => html`<option value=${b.bin}>${b.name}</option>`)}
        </select>
      </label>
      <label>Số tài khoản
        <input inputmode="numeric" value=${form.account} onInput=${(e: Event) => setForm({ ...form, account: val(e) })} />
      </label>
      <label>Tên chủ tài khoản <small class="muted">(tự viết hoa, bỏ dấu)</small>
        <input value=${form.name} onInput=${(e: Event) => setForm({ ...form, name: val(e) })} />
      </label>
      <div class="row">
        <button class="primary">Lưu</button>
        ${saved && html`<button type="button" class="danger" onClick=${clear}>Xoá</button>`}
        ${msg && html`<span class="ok">${msg}</span>`}
      </div>
      ${err && html`<p class="err">${err}</p>`}
    </form>
    ${saved && html`<div class="card">
      <h3>Xem trước mã QR</h3>
      ${qrFail ? html`<p class="muted">Không tạo được mã QR xem trước. Thông tin tài khoản bên dưới vẫn đã được lưu.</p>` : html`<canvas ref=${canvas}></canvas>`}
      <p>${bankName(saved.bank)} · <b>${saved.account}</b> · ${saved.name}</p>
      <p class="muted"><small>
        Quét thử bằng app ngân hàng để chắc chắn đúng tài khoản và tên. Mỗi đơn sẽ có mã QR riêng,
        kèm số tiền và nội dung là mã đơn.
      </small></p>
    </div>`}
    <${SellerNotifyCard} />`;
}
