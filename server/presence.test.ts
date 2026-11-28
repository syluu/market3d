import { describe, expect, it } from "vitest";
import { Encoder } from "@colyseus/schema";
import { NO_STALL, POSE_SIT, POSE_STAND, PRESENCE_AWAY, PRESENCE_ONLINE, PRESENCE_SEATED } from "../shared/config.ts";
import { seatPosition } from "../shared/seat.ts";
import {
  SIT_ALREADY, SIT_NOT_OWNER, SIT_NO_STALL, SIT_TOO_FAR, SellerHeartbeats, applyPresence, checkSit, computePresence, ownedStall,
} from "./presence.ts";
import { MarketState, Player } from "./schema.ts";
import type { StallOwner } from "./world.ts";

const owners = new Map<number, StallOwner>([[7, { slot: 1, userId: "u1" }], [9, { slot: 20, userId: "u2" }]]);

describe("computePresence", () => {
  it("bỏ qua khách; ngồi thắng đang dạo khi một sạp có hai phiên", () => {
    const m = computePresence([
      { stall: NO_STALL, pose: POSE_STAND },
      { stall: 7, pose: POSE_STAND },
      { stall: 7, pose: POSE_SIT },
      { stall: 9, pose: POSE_STAND },
    ]);
    expect([...m]).toEqual([["7", 2], ["9", 1]]);
  });
});

describe("computePresence + người bán online ở /seller", () => {
  it("sạp không có ai trong chợ nhưng đang online → 3; trong chợ (dạo/ngồi) luôn thắng online", () => {
    const m = computePresence([{ stall: 7, pose: POSE_STAND }, { stall: 9, pose: POSE_SIT }], [7, 9, 11]);
    expect([...m]).toEqual([["7", PRESENCE_AWAY], ["9", PRESENCE_SEATED], ["11", PRESENCE_ONLINE]]);
  });
});

describe("SellerHeartbeats", () => {
  const owned = new Map<number, StallOwner>([[7, { slot: 1, userId: "u1" }], [9, { slot: 20, userId: "u2" }]]);
  it("online tới ttl sau lần ping cuối; touch trả true chỉ khi vừa chuyển sang online", () => {
    let t = 0;
    const h = new SellerHeartbeats(75_000, () => t);
    expect(h.touch(7, "u1")).toBe(true);
    t = 30_000;
    expect(h.touch(7, "u1")).toBe(false); // vẫn online: room không cần làm gì
    t = 30_000 + 75_000;
    expect(h.online(owned)).toEqual([7]);
    t += 1;
    expect(h.online(owned)).toEqual([]);
    expect(h.size).toBe(0); // ping hết hạn bị xóa
    expect(h.touch(7, "u1")).toBe(true);
  });

  it("chỉ tính khi người ping vẫn là chủ sạp hiện tại (admin đổi người bán)", () => {
    const h = new SellerHeartbeats(75_000, () => 0);
    h.touch(7, "u2");
    h.touch(9, "u2");
    expect(h.online(owned)).toEqual([9]);
    expect(h.touch(7, "u1")).toBe(true); // người khác ping cùng sạp → coi như mới online
    expect(h.online(owned).sort()).toEqual([7, 9]);
  });
});

describe("applyPresence", () => {
  it("chỉ ghi phần đổi, xóa sạp không còn ai", () => {
    const target = new Map<string, number>([["7", 1], ["8", 2]]);
    expect(applyPresence(target, new Map([["7", 2], ["9", 1]]))).toBe(3);
    expect([...target].sort()).toEqual([["7", 2], ["9", 1]]);
    expect(applyPresence(target, new Map([["7", 2], ["9", 1]]))).toBe(0);
  });
});

describe("checkSit", () => {
  const near = { x: 6.2, z: 0 }; // mép lối đi trước B01 (slot 1)
  const base = { stall: 7, pose: POSE_STAND, userId: "u1", ...near };
  it("đúng sạp, đứng gần → ghế của ô", () => {
    const r = checkSit(base, owners.get(7));
    expect(r).toEqual({ ok: true, slot: 1, seat: seatPosition(1) });
  });
  it("các trường hợp bị từ chối", () => {
    expect(checkSit({ ...base, stall: NO_STALL }, undefined)).toEqual({ ok: false, reason: SIT_NO_STALL });
    expect(checkSit({ ...base, pose: POSE_SIT }, owners.get(7))).toEqual({ ok: false, reason: SIT_ALREADY });
    expect(checkSit(base, undefined)).toEqual({ ok: false, reason: SIT_NOT_OWNER }); // sạp đã gỡ / chưa nạp
    expect(checkSit({ ...base, userId: "u2" }, owners.get(7))).toEqual({ ok: false, reason: SIT_NOT_OWNER });
    expect(checkSit({ ...base, userId: null }, owners.get(7))).toEqual({ ok: false, reason: SIT_NOT_OWNER });
    expect(checkSit({ ...base, z: 4 }, owners.get(7))).toEqual({ ok: false, reason: SIT_TOO_FAR });
  });
});

describe("ownedStall", () => {
  it("tìm sạp theo user id", () => {
    expect(ownedStall("u2", owners)).toBe(9);
    expect(ownedStall("u3", owners)).toBe(NO_STALL);
    expect(ownedStall(null, owners)).toBe(NO_STALL);
  });
});

describe("băng thông (Encoder của @colyseus/schema)", () => {
  it("đổi presence của một sạp chỉ tốn vài byte cho mỗi client", () => {
    const s = new MarketState();
    for (let i = 1; i <= 24; i++) s.presence.set(String(i), 1);
    const enc = new Encoder(s);
    enc.encodeAll();
    enc.discardChanges();
    s.presence.set("5", 2);
    expect(enc.encode().byteLength).toBeLessThanOrEqual(8);
    enc.discardChanges();
    s.presence.delete("6");
    expect(enc.encode().byteLength).toBeLessThanOrEqual(8);
    enc.discardChanges();
    s.presence.set("5", 2); // gán lại giá trị cũ: không gửi gì
    expect(enc.encode().byteLength).toBe(0);
  });
  it("Player mới có stall = −1, pose = 0", () => {
    const p = new Player();
    expect(p.stall).toBe(NO_STALL);
    expect(p.pose).toBe(POSE_STAND);
  });
});
