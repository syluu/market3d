import { describe, expect, it } from "vitest";
import { Encoder } from "@colyseus/schema";
import { NO_STALL, POSE_SIT, POSE_STAND } from "../shared/config.ts";
import { seatPosition } from "../shared/seat.ts";
import {
  SIT_ALREADY, SIT_NOT_OWNER, SIT_NO_STALL, SIT_TOO_FAR, applyPresence, checkSit, computePresence, ownedStall,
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
