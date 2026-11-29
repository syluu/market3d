import { LOOK_KEYS, LOOK_LIMITS, POSE_SIT, PRESENCE_AWAY, PRESENCE_ONLINE, PRESENCE_SEATED, type Look } from "../../shared/config.ts";
import type { CatalogStall } from "../../shared/catalog.ts";
import { seatPosition } from "../../shared/seat.ts";
import type { Avatar, AvatarSystem } from "./avatars.ts";
import type { LabelEntry } from "./labels.ts";
import { AWAY_SIGN_Y, SEATED_LABEL_Y } from "./stallLayout.ts";

/**
 * Người bán không có mặt (hoặc ở ngoài tầm nhìn AOI) vẫn được vẽ đang ngồi trong sạp.
 * Người ngồi tĩnh là avatar bình thường trong AvatarSystem (không thêm draw call), chỉ không nhận dữ liệu mạng;
 * xa hơn 105 m thì AvatarSystem tự ẩn như mọi nhân vật khác.
 */

export const SELLER_SUFFIX = " · Chủ sạp";
export const AWAY_SUFFIX = " (vắng)";
export const AWAY_SIGN = "Chủ sạp đang dạo chợ";

/**
 * Tên trên đầu: "· Chủ sạp" chỉ khi người bán đang NGỒI trong sạp (người thật đang ngồi, hoặc người ngồi tĩnh).
 * Người bán đi dạo trong chợ có nhãn tên như mọi người.
 */
export const sellerLabel = (name: string, isSeller: boolean, seated: boolean) =>
  isSeller && seated ? name + SELLER_SUFFIX : name;

export interface SeatDoll { stallId: number; slot: number; name: string; look: Look; away: boolean }
export interface SeatSign { stallId: number; slot: number }
export interface SeatPlan { dolls: SeatDoll[]; signs: SeatSign[] }
export interface SeatInputs {
  stalls: readonly Pick<CatalogStall, "id" | "slot" | "seller">[];
  /** presence của sạp (0 = vắng / không có khóa) */
  presence: (stallId: number) => number;
  /** Sạp có người bán thật đang ngồi và đang được vẽ (trong AOI, hoặc chính mình) */
  seatedInView: ReadonlySet<number>;
}

/** Trang phục cố định theo id sạp khi người bán chưa lưu trang phục: mọi client thấy giống nhau. */
export function fallbackLook(stallId: number): Look {
  const look = {} as Look;
  LOOK_KEYS.forEach((k, i) => { look[k] = (stallId * 7 + i * 13) % LOOK_LIMITS[k]; });
  look.pattern = 0;
  return look;
}

/**
 * Bảng spec §8: 0 → người ngồi tĩnh "(vắng)"; 1 → ghế trống + bảng; 2 → người thật nếu thấy, không thì người ngồi tĩnh;
 * 3 (đang mở trang /seller) → người ngồi tĩnh, không có "(vắng)".
 */
export function seatPlan(i: SeatInputs): SeatPlan {
  const dolls: SeatDoll[] = [], signs: SeatSign[] = [];
  for (const st of i.stalls) {
    if (!st.seller) continue;
    const p = i.presence(st.id);
    if (p === PRESENCE_AWAY) { signs.push({ stallId: st.id, slot: st.slot }); continue; }
    if (p === PRESENCE_SEATED && i.seatedInView.has(st.id)) continue;
    dolls.push({
      stallId: st.id, slot: st.slot, name: st.seller.name,
      look: st.seller.look ?? fallbackLook(st.id), away: p !== PRESENCE_SEATED && p !== PRESENCE_ONLINE,
    });
  }
  return { dolls, signs };
}

export const planKey = (p: SeatPlan) => JSON.stringify(p);

interface Doll { avatar: Avatar; sig: string; d: SeatDoll }

export class SellerSeats {
  private dolls = new Map<number, Doll>();
  private signs: SeatSign[] = [];
  private key = "";

  constructor(private avatars: AvatarSystem) {}

  /** Áp kế hoạch mới; không đổi gì thì không làm gì (gọi 4 lần/giây). */
  sync(plan: SeatPlan) {
    const key = planKey(plan);
    if (key === this.key) return;
    this.key = key;
    const next = new Map(plan.dolls.map((d) => [d.stallId, d]));
    for (const [id, doll] of this.dolls) {
      const d = next.get(id);
      if (!d || JSON.stringify(d) !== doll.sig) { this.avatars.remove(doll.avatar); this.dolls.delete(id); }
    }
    for (const d of plan.dolls) {
      if (this.dolls.has(d.stallId) || !this.avatars.hasRoom()) continue; // hết chỗ: bỏ qua người ngồi tĩnh, không ném lỗi
      const seat = seatPosition(d.slot);
      const avatar = this.avatars.add(seat.x, seat.z, d.look);
      this.avatars.place(avatar, seat.x, seat.z);
      this.avatars.setPose(avatar, POSE_SIT, seat.yaw);
      this.dolls.set(d.stallId, { avatar, sig: JSON.stringify(d), d });
    }
    this.signs = plan.signs;
  }

  /** Nhãn cho người ngồi tĩnh và bảng "đang dạo" (dùng chung pool NameLabels). */
  labelEntries(cx: number, cz: number): LabelEntry[] {
    const out: LabelEntry[] = [];
    for (const { avatar, d } of this.dolls.values()) {
      out.push({
        key: `doll:${d.stallId}`, name: sellerLabel(d.name, true, true) + (d.away ? AWAY_SUFFIX : ""),
        x: avatar.x, z: avatar.z, dist: avatar.dist, y: SEATED_LABEL_Y, style: d.away ? "faded" : "other",
      });
    }
    for (const s of this.signs) {
      const seat = seatPosition(s.slot);
      out.push({ key: `sign:${s.stallId}`, name: AWAY_SIGN, x: seat.x, z: seat.z, dist: Math.hypot(seat.x - cx, seat.z - cz), y: AWAY_SIGN_Y, style: "sign" });
    }
    return out;
  }

  /** Cho test tự động: sạp → "doll" | "doll-away" | "sign". */
  summary(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const { d } of this.dolls.values()) out[d.stallId] = d.away ? "doll-away" : "doll";
    for (const s of this.signs) out[s.stallId] = "sign";
    return out;
  }
}
