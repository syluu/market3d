import { NO_STALL, POSE_SIT, PRESENCE_AWAY, PRESENCE_ONLINE, PRESENCE_SEATED, SELLER_ONLINE_TTL_MS } from "../shared/config.ts";
import { SIT_RANGE_SERVER, nearCounter, seatPosition, type SeatPos } from "../shared/seat.ts";
import type { StallOwner } from "./world.ts";

/** Hàm thuần cho trạng thái người bán trong MarketRoom (test không cần mạng). */

export const SIT_NO_STALL = "Bạn chưa có sạp trong chợ";
export const SIT_NOT_OWNER = "Sạp này không còn là của bạn";
export const SIT_ALREADY = "Bạn đang ngồi rồi";
export const SIT_TOO_FAR = "Hãy đến gần quầy sạp của bạn rồi ngồi";

export interface SeatState { stall: number; pose: number }

/**
 * id sạp (chuỗi) → 1 (đang dạo) hoặc 2 (đang ngồi); sạp không có ai trong phòng nhưng người bán đang mở /seller
 * (`online`) → 3. Còn lại không có khóa (vắng). Ở trong chợ luôn thắng online.
 */
export function computePresence(players: Iterable<SeatState>, online: Iterable<number> = []): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of players) {
    if (p.stall < 0) continue;
    const key = String(p.stall);
    const v = p.pose === POSE_SIT ? PRESENCE_SEATED : PRESENCE_AWAY;
    if ((out.get(key) ?? 0) < v) out.set(key, v);
  }
  for (const id of online) if (!out.has(String(id))) out.set(String(id), PRESENCE_ONLINE);
  return out;
}

/**
 * Lần ping gần nhất từ trang /seller của mỗi sạp (chỉ trong RAM, một process). Ping cũ hơn ttl thì hết online.
 * Ghi kèm user id: admin đổi người bán thì ping của người bán cũ không làm sạp "online" cho người mới.
 */
export class SellerHeartbeats {
  private seen = new Map<number, { userId: string; at: number }>();

  constructor(private ttlMs = SELLER_ONLINE_TTL_MS, private now: () => number = Date.now) {}

  /** Ghi một lần ping. Trả true nếu sạp vừa chuyển từ không online sang online (room nên cập nhật ngay). */
  touch(stallId: number, userId: string): boolean {
    const t = this.now();
    const prev = this.seen.get(stallId);
    this.seen.set(stallId, { userId, at: t });
    return !prev || prev.userId !== userId || t - prev.at > this.ttlMs;
  }

  /** Sạp đang online mà người ping vẫn là chủ sạp hiện tại. Xóa luôn các ping đã hết hạn. */
  online(owners: ReadonlyMap<number, StallOwner>): number[] {
    const t = this.now();
    const out: number[] = [];
    for (const [id, h] of this.seen) {
      if (t - h.at > this.ttlMs) { this.seen.delete(id); continue; }
      if (owners.get(id)?.userId === h.userId) out.push(id);
    }
    return out;
  }

  get size(): number { return this.seen.size; }

  clear(): void { this.seen.clear(); }
}

/** Phần dùng tới của MapSchema (Map thường cũng khớp, để test). */
export interface NumberMap {
  get(key: string): number | undefined;
  set(key: string, value: number): unknown;
  delete(key: string): unknown;
  keys(): Iterable<string>;
}

/** Áp `next` vào `target`, chỉ ghi khóa đổi giá trị và xóa khóa không còn → patch nhỏ nhất. Trả số thay đổi. */
export function applyPresence(target: NumberMap, next: ReadonlyMap<string, number>): number {
  let n = 0;
  for (const key of [...target.keys()]) {
    if (!next.has(key)) { target.delete(key); n++; }
  }
  for (const [key, v] of next) {
    if (target.get(key) !== v) { target.set(key, v); n++; }
  }
  return n;
}

export type SitCheck = { ok: true; slot: number; seat: SeatPos } | { ok: false; reason: string };

/**
 * Yêu cầu ngồi của một người: phải có sạp, sạp vẫn thuộc về họ (theo catalog mới nhất),
 * đang đứng, và đứng cách mép trước quầy ≤ SIT_RANGE_SERVER. Vị trí ghế do server tính.
 */
export function checkSit(
  p: SeatState & { userId: string | null; x: number; z: number },
  owner: StallOwner | undefined,
): SitCheck {
  if (p.stall < 0) return { ok: false, reason: SIT_NO_STALL };
  if (p.pose === POSE_SIT) return { ok: false, reason: SIT_ALREADY };
  if (!owner || !p.userId || owner.userId !== p.userId) return { ok: false, reason: SIT_NOT_OWNER };
  if (!nearCounter(owner.slot, p.x, p.z, SIT_RANGE_SERVER)) return { ok: false, reason: SIT_TOO_FAR };
  return { ok: true, slot: owner.slot, seat: seatPosition(owner.slot) };
}

/** Sạp của user theo catalog (NO_STALL nếu không có). */
export function ownedStall(userId: string | null, owners: ReadonlyMap<number, StallOwner>): number {
  if (!userId) return NO_STALL;
  for (const [id, o] of owners) if (o.userId === userId) return id;
  return NO_STALL;
}
