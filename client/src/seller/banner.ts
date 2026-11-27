import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ApiError, api } from "../api.ts";
import { thumbPath, type BannerStatus, type SellerView } from "../../../shared/seller.ts";
import { uploadBanner } from "../ui/upload.ts";

const STATUS: Record<BannerStatus, string> = {
  none: "Chưa có banner",
  pending: "Đang chờ admin duyệt",
  approved: "Đang hiện trong chợ",
  rejected: "Bị từ chối",
};

/** Banner của sạp: đang hiện, bản chờ duyệt, lý do từ chối, gửi ảnh mới (cắt 2:1), hủy, gỡ. */
export function BannerTab(p: { data: SellerView; imageBase: string; reload: () => Promise<void> }) {
  const b = p.data.banner;
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  // Ảnh vừa upload lỗi: giữ lại để bấm Thử lại.
  const [failed, setFailed] = useState<File | null>(null);

  const run = async (op: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await op();
      await p.reload();
    } catch (e) {
      setErr(errMsg(e));
      if (e instanceof ApiError && e.status === 409) await p.reload(); // trạng thái đã đổi → tải lại
    } finally {
      setBusy(false);
    }
  };

  const upload = (f: File) => run(async () => {
    setFailed(f);
    setPct(0);
    try {
      await uploadBanner(f, (x) => setPct(Math.round(x * 100)));
      setFailed(null);
    } finally {
      setPct(null);
    }
  });
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = "";
    if (f) void upload(f);
  };
  const cancel = () => {
    if (confirm("Hủy banner đang chờ duyệt?")) void run(() => api("/api/seller/banner/pending", { method: "DELETE" }));
  };
  const dismiss = () => { void run(() => api("/api/seller/banner/pending", { method: "DELETE" })); };
  const remove = () => {
    if (confirm("Gỡ banner khỏi sạp? Người trong chợ sẽ không thấy banner này nữa.")) {
      void run(() => api("/api/seller/banner", { method: "DELETE" }));
    }
  };

  const label = b.status === "pending" ? "Thay ảnh đang chờ duyệt" : b.path ? "Gửi banner mới" : "+ Chọn ảnh banner";
  return html`
    <div class="card wide">
      <h3>Banner quảng cáo</h3>
      <p class="muted"><small>
        Banner là tấm bảng dựng phía sau mái sạp; người trong chợ thấy từ xa (≤ 40 m).
        Ảnh được cắt giữa theo tỉ lệ 2:1 (ví dụ 1600×800). Admin duyệt rồi banner mới hiện.
      </small></p>
      <p>Trạng thái: <b>${STATUS[b.status]}</b></p>
      ${b.status === "rejected" && b.rejectReason && html`
        <p class="err">Lý do: ${b.rejectReason} <button disabled=${busy} onClick=${dismiss}>Đã hiểu</button></p>`}
      <div class="banner-figs">
        ${b.path && html`<figure class="banner-fig big">
          <img src=${p.imageBase + thumbPath(b.path)} alt="Banner đang hiện" />
          <figcaption>Đang hiện trong chợ
            <button class="danger" disabled=${busy} onClick=${remove}>Gỡ banner</button></figcaption>
        </figure>`}
        ${b.status === "pending" && html`<figure class="banner-fig big">
          ${b.pendingThumbUrl
            ? html`<img src=${b.pendingThumbUrl} alt="Banner chờ duyệt" />`
            : html`<div class="banner-empty">Không xem trước được</div>`}
          <figcaption>Chờ duyệt
            <button disabled=${busy} onClick=${cancel}>Hủy yêu cầu</button></figcaption>
        </figure>`}
      </div>
      ${pct !== null && html`<p><progress max="100" value=${pct}></progress> <small>${pct}%</small></p>`}
      ${!p.data.uploads
        ? html`<p class="muted"><small>Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY).</small></p>`
        : html`<label class="pick">${label}
            <input type="file" accept="image/*" hidden disabled=${busy} onChange=${pick} /></label>`}
      ${err && html`<p class="err">${err}
        ${failed && !busy && html` <button onClick=${() => { void upload(failed); }}>Thử lại</button>`}</p>`}
      ${b.path && html`<p class="muted"><small>Gửi banner mới thì banner hiện tại vẫn hiện cho tới khi admin duyệt bản mới.</small></p>`}
    </div>`;
}
