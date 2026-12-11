import { useEffect, useRef, useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { api, ApiError, serverNow } from "../api.ts";
import { onAuctionEvent, vnd } from "../auction/store.ts";
import { submissionStatus } from "./submissionStatus.ts";
import { thumbPath } from "../../../shared/seller.ts";
import type { MySubmission } from "../../../shared/auction.ts";

/**
 * "Món tôi đăng ký": tải khi mở, khi `rev` đổi (vừa gửi / sửa / rút / xóa) và khi món bắt đầu / kết thúc / hủy / lịch đổi
 * (không tải lại theo từng lượt trả giá). onDenied: server trả 403 (không đủ quyền đăng ký).
 */
export function MySubmissions(p: {
  imageBase: string; rev: number; notice: string; onEdit: (m: MySubmission) => void; onChanged: () => void; onDenied: (msg: string) => void;
  /** Server báo người này không (còn) được đăng ký món: ẩn nút "+ Đăng ký món". */
  onCanSubmit?: (ok: boolean) => void;
}) {
  const [lots, setLots] = useState<MySubmission[] | null>(null);
  const [err, setErr] = useState("");
  const [actErr, setActErr] = useState("");
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const seq = useRef(0);
  const onDenied = useRef(p.onDenied);
  onDenied.current = p.onDenied;
  const onCanSubmit = useRef(p.onCanSubmit);
  onCanSubmit.current = p.onCanSubmit;

  const load = () => {
    const mine = ++seq.current;
    api<{ lots: MySubmission[]; canSubmit?: boolean }>("/api/auctions/mine").then(
      (r) => { if (mine === seq.current) { setLots(r.lots); setErr(""); onCanSubmit.current?.(r.canSubmit !== false); } },
      (e) => {
        if (mine !== seq.current) return;
        if (e instanceof ApiError && e.status === 403) onDenied.current(e.message);
        else setErr(errMsg(e));
      },
    );
  };
  useEffect(load, [p.rev]);
  useEffect(() => onAuctionEvent((e) => { if (e.type !== "bid") load(); }), []);

  const remove = async (m: MySubmission) => {
    setBusyId(m.id); setActErr("");
    try {
      await api(`/api/auctions/submissions/${m.id}`, { method: "DELETE" });
      setConfirming(null);
      p.onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) p.onDenied(e.message);
      else { setActErr(errMsg(e)); if (e instanceof ApiError && e.status === 409) { setConfirming(null); p.onChanged(); } }
    }
    setBusyId(null);
  };

  const msg = p.notice || actErr || err;
  const note = msg ? html`<p class="ap-err" role="alert">${msg}</p>` : null;
  if (!lots) return note;
  if (!lots.length) return html`${note}${msg ? null : html`<p class="ap-empty">Bạn chưa đăng ký món nào.</p>`}`;
  const now = serverNow();
  return html`<div class="ap-mine">
    ${lots.map((m) => html`<article key=${m.id} class="ap-card ap-sub">
      ${m.images[0] ? html`<img class="ap-img" src=${p.imageBase + thumbPath(m.images[0])} alt="" />` : html`<span class="ap-img none">🔨</span>`}
      <div class="ap-main">
        <h3>${m.title}</h3>
        <p class="ap-meta">Khởi điểm ${vnd(m.startPrice)}</p>
        <p class=${"ap-status " + m.status}>${submissionStatus(m, now)}</p>
        ${m.status === "pending" || m.status === "rejected" ? html`<div class="ap-actions">
          ${m.status === "pending" && confirming !== m.id ? html`
            <button class="ap-ghost" onClick=${() => p.onEdit(m)}>Sửa</button>
            <button class="ap-ghost" onClick=${() => setConfirming(m.id)}>Rút</button>` : null}
          ${m.status === "pending" && confirming === m.id ? html`
            <button class="ap-bid" disabled=${busyId === m.id} onClick=${() => remove(m)}>✓ Rút món</button>
            <button class="ap-ghost" onClick=${() => setConfirming(null)}>Hủy</button>` : null}
          ${m.status === "rejected" ? html`<button class="ap-ghost" disabled=${busyId === m.id} onClick=${() => remove(m)}>Xóa</button>` : null}
        </div>` : null}
      </div>
    </article>`)}
    ${note}
  </div>`;
}
