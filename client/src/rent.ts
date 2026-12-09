import * as THREE from "three";
import { loginName } from "./auth.ts";
import type { MeView } from "../../shared/catalog.ts";
import { STALL_NAME_MAX } from "../../shared/admin.ts";
import { RENT_NOTE_MAX, type MyRentRequest, type RentSlotInfo } from "../../shared/rent.ts";
import { api } from "./api.ts";
import { errMsg, h, openModal } from "./modal.ts";
import { stallFront, type SlotLike } from "./counterLayout.ts";
import { SIGN_BOTTOM, signX } from "./stallLayout.ts";

/**
 * Thuê sạp ở ô trống: đứng gần ô "CHO THUÊ" (≤ RENT_RADIUS m tính từ mép trước sạp) thì hiện nút "Thuê sạp" ngay dưới
 * biển tên của ô đó (nút HTML bám theo vị trí 3D). Bấm → popup đăng ký: ô (cố định), tên sạp, email tài khoản (cố định),
 * ghi chú loại hàng → gửi → chờ chủ chợ duyệt. Người đến sau vẫn đăng ký được khi ô chưa được duyệt, và thấy số người
 * đang đăng ký ô đó (trên nút và trong popup).
 */

export const RENT_RADIUS = 4.5;
/** Số người đăng ký mỗi ô được nhớ chừng này (ms) rồi mới hỏi lại server. */
const INFO_TTL = 20_000;

export interface VacantSlot extends SlotLike { slot: number; code: string }

/** Ô trống gần người chơi nhất trong bán kính (đo tới giữa mép trước sạp), hoặc null. Hàm thuần để test. */
export function nearestVacant<T extends VacantSlot>(slots: readonly T[], px: number, pz: number, radius = RENT_RADIUS): T | null {
  let best: T | null = null, bestD = radius;
  for (const s of slots) {
    const d = Math.hypot(stallFront(s) - px, s.z - pz);
    if (d <= bestD) { bestD = d; best = s; }
  }
  return best;
}

/** Chữ trên nút: số người đang chờ duyệt (không tính chính mình khi mình đang chờ ô này). */
export function rentButtonLabel(info: Pick<RentSlotInfo, "pending" | "mine"> | null): string {
  if (info?.mine?.status === "pending") {
    const others = info.pending - 1;
    return others > 0 ? `Đã đăng ký · chờ duyệt (+${others} người)` : "Đã đăng ký · chờ duyệt";
  }
  const n = info?.pending ?? 0;
  return n > 0 ? `Thuê sạp · ${n} người đã đăng ký` : "Thuê sạp";
}

export interface RentHost {
  me: () => MeView | null;
  /** Mở đăng nhập (khi chưa đăng nhập). */
  login: () => void;
  /** Đang có popup / bảng chọn trang phục / chế độ chụp ảnh… → ẩn nút. */
  blocked: () => boolean;
}

const _v = new THREE.Vector3();

export class RentButton {
  private el: HTMLButtonElement;
  private cur: VacantSlot | null = null;
  private info = new Map<number, { at: number; info: RentSlotInfo | null; loading: boolean }>();
  private shown = false;
  private label = "";

  constructor(private host: RentHost) {
    this.el = h("button", { type: "button", class: "rent-btn hidden" }, "Thuê sạp");
    this.el.addEventListener("click", () => { if (this.cur) this.open(this.cur); });
    document.body.append(this.el);
  }

  /** Gọi mỗi khung hình (sau khi đặt camera). */
  update(camera: THREE.Camera, slots: readonly VacantSlot[], px: number, pz: number) {
    const s = this.host.blocked() ? null : nearestVacant(slots, px, pz);
    this.cur = s;
    if (!s) { this.show(false); return; }
    // Ngay dưới mép dưới biển tên, phía lối đi.
    _v.set(signX(s) - s.side * 0.05, SIGN_BOTTOM - 0.28, s.z).project(camera);
    if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) { this.show(false); return; }
    this.el.style.left = `${((_v.x + 1) / 2) * innerWidth}px`;
    this.el.style.top = `${((1 - _v.y) / 2) * innerHeight}px`;
    const e = this.info.get(s.slot);
    if (!e || (!e.loading && performance.now() - e.at > INFO_TTL)) void this.fetch(s.slot);
    this.setLabel(rentButtonLabel(e?.info ?? null));
    this.show(true);
  }

  /** Catalog đổi (ô vừa có sạp): bỏ số liệu cũ. */
  reset() { this.info.clear(); }

  private show(v: boolean) {
    if (v === this.shown) return;
    this.shown = v;
    this.el.classList.toggle("hidden", !v);
  }
  private setLabel(t: string) {
    if (t === this.label) return;
    this.label = t;
    this.el.textContent = t;
  }

  private async fetch(slot: number): Promise<RentSlotInfo | null> {
    const prev = this.info.get(slot);
    this.info.set(slot, { at: prev?.at ?? 0, info: prev?.info ?? null, loading: true });
    try {
      const info = await api<RentSlotInfo>(`/api/rent/${slot}`);
      this.info.set(slot, { at: performance.now(), info, loading: false });
      return info;
    } catch {
      this.info.set(slot, { at: performance.now(), info: prev?.info ?? null, loading: false });
      return null;
    }
  }

  private async open(s: VacantSlot) {
    const m = openModal(`Thuê sạp ô ${s.code}`);
    m.body.classList.add("rent");
    m.body.append(h("p", { class: "muted" }, "Đang tải…"));
    const info = await this.fetch(s.slot);
    m.body.replaceChildren();
    if (!info) { m.body.append(h("p", { class: "err" }, "Không tải được thông tin ô, thử lại sau.")); return; }
    if (!info.vacant) { m.body.append(h("p", {}, `Ô ${info.code} vừa có người thuê.`)); return; }
    const me = this.host.me();
    const count = h("p", { class: "rent-count" }, info.pending > 0
      ? `Đang có ${info.pending} người đăng ký ô này, chờ chủ chợ duyệt. Bạn vẫn đăng ký được — chủ chợ sẽ chọn một người.`
      : "Chưa có ai đăng ký ô này.");

    if (!me) {
      m.body.append(count, h("p", {}, `Đăng nhập ${loginName()} để đăng ký thuê sạp.`),
        h("div", { class: "rent-actions" }, h("button", { type: "button", class: "primary", onclick: () => { m.close(); this.host.login(); } }, `Đăng nhập ${loginName()}`)));
      return;
    }
    if (me.stallId !== null) {
      m.body.append(h("p", {}, "Bạn đã có sạp trong chợ, không đăng ký thêm được."));
      return;
    }
    if (info.mine?.status === "pending") { this.renderPending(m, info.mine, info.pending); return; }
    if (info.pendingElsewhere) {
      m.body.append(count, h("p", { class: "err" },
        `Bạn đang có một đăng ký chờ duyệt ở ô ${info.pendingElsewhere.code}. Hủy đăng ký đó (đến ô ${info.pendingElsewhere.code} và bấm "Hủy đăng ký") trước khi đăng ký ô khác.`));
      return;
    }

    const name = h("input", { maxLength: STALL_NAME_MAX, required: true, placeholder: "vd. Tạp hóa Cô Ba" }) as HTMLInputElement;
    const note = h("textarea", { rows: 3, maxLength: RENT_NOTE_MAX, placeholder: "vd. Đồ ăn vặt, trà sữa; quần áo trẻ em…" }) as HTMLTextAreaElement;
    const err = h("p", { class: "err" });
    const submit = h("button", { type: "submit", class: "primary" }, "Đăng ký") as HTMLButtonElement;
    const rejected = info.mine?.status === "rejected"
      ? h("p", { class: "err" }, `Đăng ký trước của bạn cho ô này đã bị từ chối${info.mine.rejectReason ? `: ${info.mine.rejectReason}` : ""}.`)
      : null;
    const form = h("form", { class: "rent-form" },
      h("label", {}, "Ô", h("input", { value: info.code, readOnly: true, disabled: true })),
      h("label", {}, "Tên sạp", name),
      h("label", {}, "Email người bán", h("input", { value: me.email, readOnly: true, disabled: true })),
      h("label", {}, "Loại hàng muốn bán (ghi chú)", note),
      err,
      h("div", { class: "rent-actions" }, submit));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      submit.disabled = true; err.textContent = "";
      try {
        const mine = await api<MyRentRequest>("/api/rent", { method: "POST", body: JSON.stringify({ slot: s.slot, stallName: name.value, note: note.value }) });
        this.info.delete(s.slot);
        const fresh = await this.fetch(s.slot);
        m.body.replaceChildren();
        this.renderPending(m, mine, fresh?.pending ?? info.pending + 1, true);
      } catch (er) { err.textContent = errMsg(er); submit.disabled = false; }
    });
    m.body.append(count, ...(rejected ? [rejected] : []), form);
    name.focus();
  }

  private renderPending(m: { body: HTMLElement; close: () => void }, mine: MyRentRequest, pending: number, justSent = false) {
    const others = pending - 1;
    const cancel = h("button", { type: "button", class: "danger" }, "Hủy đăng ký") as HTMLButtonElement;
    cancel.addEventListener("click", async () => {
      if (!confirm(`Hủy đăng ký thuê ô ${mine.code}?`)) return;
      cancel.disabled = true;
      try {
        await api(`/api/rent/${mine.id}/cancel`, { method: "POST" });
        this.info.delete(mine.slot);
        m.close();
      } catch (er) { alert(errMsg(er)); cancel.disabled = false; }
    });
    m.body.append(
      h("p", { class: "ok" }, justSent ? "Đã gửi đăng ký! Đang chờ chủ chợ duyệt." : "Bạn đã đăng ký ô này, đang chờ chủ chợ duyệt."),
      h("dl", { class: "rent-summary" },
        h("dt", {}, "Ô"), h("dd", {}, mine.code),
        h("dt", {}, "Tên sạp"), h("dd", {}, mine.stallName),
        h("dt", {}, "Loại hàng"), h("dd", {}, mine.note || "—")),
      h("p", { class: "muted" }, others > 0 ? `Có thêm ${others} người khác cũng đăng ký ô này.` : "Hiện chỉ có bạn đăng ký ô này."),
      h("p", { class: "muted" }, "Khi được duyệt, sạp sẽ hiện tên của bạn và mục Quản lý sạp tự xuất hiện trong menu tài khoản (bấm avatar góc trên)."),
      h("div", { class: "rent-actions" }, cancel),
    );
  }
}
