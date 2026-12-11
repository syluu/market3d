import { useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { api, ApiError } from "../api.ts";
import { uploadSubmissionImage } from "../ui/upload.ts";
import { thumbPath } from "../../../shared/seller.ts";
import { BANKS } from "../../../shared/orders.ts";
import { LOT_DESC_MAX, LOT_IMAGES_MAX, LOT_TITLE_MAX, parseSubmissionInput, type MySubmission } from "../../../shared/auction.ts";

/** Số tiền gõ tay: bỏ dấu chấm / phẩy / khoảng trắng ("1.200.000" → 1200000). */
const money = (s: string) => Number(s.replace(/[.,\s]/g, ""));

interface Draft { title: string; description: string; images: string[]; startPrice: string; bank: string; account: string; accName: string }

const toDraft = (m: MySubmission | null): Draft => ({
  title: m?.title ?? "", description: m?.description ?? "", images: m ? [...m.images] : [],
  startPrice: m ? String(m.startPrice) : "", bank: m?.payout?.bank ?? "", account: m?.payout?.account ?? "", accName: m?.payout?.name ?? "",
});

const NOTE = "ℹ Người thắng chuyển khoản cho chủ chợ. Chủ chợ trả bạn đúng giá khởi điểm; phần chênh lệch được quyên góp cho quỹ thiện nguyện.";

/** Form đăng ký món (tạo mới khi `lot` = null, ngược lại sửa món đang chờ duyệt). onDenied: server trả 403 (không đủ quyền đăng ký). */
export function SubmitForm(p: {
  lot: MySubmission | null; imageBase: string; onDone: () => void; onCancel: () => void; onDenied: (msg: string) => void;
  /** 409: món không còn chờ duyệt (đã được duyệt / từ chối) hoặc quá giới hạn — đóng form, tải lại danh sách, hiện lý do. */
  onStale: (msg: string) => void;
}) {
  const [d, setD] = useState(() => toDraft(p.lot));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [upload, setUpload] = useState<number | null>(null);
  const set = (x: Partial<Draft>) => setD((cur) => ({ ...cur, ...x }));

  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, LOT_IMAGES_MAX - d.images.length);
    input.value = "";
    setErr("");
    for (const f of files) {
      setUpload(0);
      try {
        const path = await uploadSubmissionImage(f, (x) => setUpload(Math.round(x * 100)));
        setD((cur) => ({ ...cur, images: [...cur.images, path] }));
      } catch (er) {
        setErr(`Không tải được ảnh: ${errMsg(er)}`);
        if (er instanceof ApiError && er.status === 403) { p.onDenied(er.message); break; }
      }
    }
    setUpload(null);
  };
  const move = (i: number, dir: -1 | 1) => {
    const n = [...d.images];
    [n[i], n[i + dir]] = [n[i + dir], n[i]];
    set({ images: n });
  };

  const save = async (e: Event) => {
    e.preventDefault();
    setErr("");
    const filled = [d.bank, d.account.trim(), d.accName.trim()].filter(Boolean).length;
    if (filled > 0 && filled < 3) { setErr("Nhận tiền về: nhập đủ ngân hàng, số tài khoản và tên chủ tài khoản, hoặc để trống cả ba ô."); return; }
    const body = {
      title: d.title, description: d.description, images: d.images, startPrice: money(d.startPrice),
      payout: filled ? { bank: d.bank, account: d.account, name: d.accName } : null,
    };
    const checked = parseSubmissionInput(body, p.lot ? "update" : "create");
    if (!checked.ok) { setErr(checked.error); return; }
    setBusy(true);
    try {
      await api<MySubmission>(p.lot ? `/api/auctions/submissions/${p.lot.id}` : "/api/auctions/submissions",
        { method: p.lot ? "PATCH" : "POST", body: JSON.stringify(body) });
      p.onDone();
      return;
    } catch (er) {
      if (er instanceof ApiError && er.status === 403) p.onDenied(er.message);
      else if (er instanceof ApiError && er.status === 409 && p.lot) p.onStale(er.message);
      else setErr(errMsg(er));
    }
    setBusy(false);
  };

  return html`
    <form class="ap-form" onSubmit=${save}>
      <h3>${p.lot ? "Sửa món đăng ký" : "Đăng ký món đấu giá"}</h3>
      <div class="ap-field">Ảnh <small>(1–${LOT_IMAGES_MAX} ảnh, ảnh đầu là ảnh đại diện)</small>
        <div class="ap-thumbs">
          ${d.images.map((path, i) => html`<figure key=${path} class="ap-thumb">
            <img src=${p.imageBase + thumbPath(path)} alt="" />
            <div>
              <button type="button" disabled=${i === 0} aria-label="Lên trước" onClick=${() => move(i, -1)}>‹</button>
              <button type="button" disabled=${i === d.images.length - 1} aria-label="Ra sau" onClick=${() => move(i, 1)}>›</button>
              <button type="button" aria-label="Bỏ ảnh" onClick=${() => set({ images: d.images.filter((x) => x !== path) })}>✕</button>
            </div>
          </figure>`)}
          ${upload !== null && html`<figure class="ap-thumb job"><progress max="100" value=${upload}></progress><small>${upload}%</small></figure>`}
        </div>
        ${d.images.length < LOT_IMAGES_MAX && upload === null && !busy && html`<label class="ap-pick">+ Thêm ảnh
          <input type="file" accept="image/*" multiple hidden onChange=${pick} /></label>`}
      </div>
      <label class="ap-field">Tên món <input required maxLength=${LOT_TITLE_MAX} value=${d.title} onInput=${(e: Event) => set({ title: val(e) })} /></label>
      <label class="ap-field">Mô tả <textarea rows="3" maxLength=${LOT_DESC_MAX} value=${d.description} onInput=${(e: Event) => set({ description: val(e) })}></textarea></label>
      <label class="ap-field">Giá khởi điểm (đ) <input required inputmode="numeric" placeholder="1.200.000" value=${d.startPrice}
        onInput=${(e: Event) => set({ startPrice: val(e) })} /></label>
      <fieldset class="ap-field">
        <legend>Nhận tiền về <small>(không bắt buộc; đã nhập một ô thì nhập đủ ba)</small></legend>
        <label>Ngân hàng
          <select value=${d.bank} onChange=${(e: Event) => set({ bank: val(e) })}>
            <option value="">— Chọn ngân hàng —</option>
            ${BANKS.map((b) => html`<option key=${b.bin} value=${b.bin}>${b.name}</option>`)}
          </select></label>
        <label>Số tài khoản <input inputmode="numeric" value=${d.account} onInput=${(e: Event) => set({ account: val(e) })} /></label>
        <label>Tên chủ tài khoản <input value=${d.accName} onInput=${(e: Event) => set({ accName: val(e) })} /></label>
      </fieldset>
      <p class="ap-note">${NOTE}</p>
      <div class="ap-actions">
        <button class="ap-bid" disabled=${busy || upload !== null}>${busy ? "Đang gửi…" : p.lot ? "Lưu" : "Gửi duyệt"}</button>
        <button type="button" class="ap-ghost" onClick=${p.onCancel}>Hủy</button>
      </div>
      ${err && html`<p class="ap-err" role="alert">${err}</p>`}
    </form>`;
}
