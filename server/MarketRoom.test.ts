import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@colyseus/sdk";
import { BOUNDS, JOIN_AUTH_REJECTED, JOIN_REPLACED, MIN_ROWS, NAME_MAX_LEN, boundsForRows, NO_STALL, POSE_BAR, POSE_DANCE, POSE_GROUND, POSE_HIPHOP, POSE_INCENSE, POSE_KNEEL, POSE_LIE, POSE_SIT, POSE_STAND, POS_SCALE, PRESENCE_ONLINE, ROOM_NAME } from "../shared/config.ts";
import { seatPosition, standPosition } from "../shared/seat.ts";
import { EMOTE_BAR, EMOTE_BECKON, EMOTE_COOLDOWN_MS, EMOTE_DANCE, EMOTE_HIPHOP, EMOTE_GROUND, EMOTE_KNEEL, EMOTE_LIE, EMOTE_WAVE } from "../shared/emotes.ts";
import { SIT_NOT_OWNER, SIT_NO_STALL, SIT_TOO_FAR, SellerHeartbeats } from "./presence.ts";
import { startRoomServer } from "./test/roomServer.ts";
import { clampWalk, stageLayout, STAGE_RAIL_GAP, walkArea } from "../shared/stage.ts";
import { catalogChanged, purchased, renamed, sellerPing, shout, setRows, setStallOwners, setStallSlots, world, type StallOwner } from "./world.ts";
import { CHAT_COOLDOWN_MS, MSG_CHAT_DUPLICATE, MSG_CHAT_TOO_FAST, MSG_INCENSE_FULL, MSG_TOSS_CLOSED, MSG_TOSS_FULL, REST_GRACE_MS, kickUser } from "./MarketRoom.ts";
import { INCENSE_SLOTS } from "../shared/incense.ts";
import { BOTTLES, TOSS_LANES, TOSS_MIN_GAP_MS, laneSpot, powerFor, tossOutcome } from "../shared/ringToss.ts";
import { resetRingTossForTest } from "./ringToss.ts";

const PORT = 25681;
// Sạp 1 ở ô 1 (B01: x = 8.6, z = 0); sạp 2 ở ô 20 (A11, z = 65).
const OWNERS = (): Map<number, StallOwner> => new Map([[1, { slot: 1, userId: "u1" }], [2, { slot: 20, userId: "u2" }]]);
const USERS = [
  { token: "tok1", userId: "u1", name: "Chị Một", stallId: 1 },
  { token: "tok2", userId: "u2", name: "Anh Hai", stallId: 2 },
  { token: "tok3", userId: "u3", name: "Khách Ba", stallId: null },
];

let srv: Awaited<ReturnType<typeof startRoomServer>>;
const open: any[] = [];

beforeAll(async () => { srv = await startRoomServer({ port: PORT, users: USERS, owners: OWNERS() }); });
afterEach(async () => {
  for (const r of open.splice(0)) await r.leave().catch(() => {});
  setStallOwners(OWNERS());
});
afterAll(async () => { await srv.stop(); });

async function join(opts: Record<string, unknown> = {}) {
  const room: any = await new Client(srv.url).joinOrCreate(ROOM_NAME, { name: "T", ...opts });
  const msgs: { type: string; data: any }[] = [];
  for (const type of ["correct", "sitDenied", "catalog", "pong", "chat", "chatDenied", "emote", "react", "purchase", "incenseSlot", "incenseDenied", "tossLane", "tossDenied", "tossRes", "tossBoard", "shout"]) room.onMessage(type, (data: any) => msgs.push({ type, data }));
  let leftCode: number | null = null;
  room.onLeave((code: number) => { leftCode = code; });
  open.push(room);
  return { room, msgs, me: () => room.state?.players?.get(room.sessionId), left: () => leftCode };
}
async function until(cond: () => unknown, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("Hết giờ chờ điều kiện");
    await new Promise((r) => setTimeout(r, 20));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const presence = (room: any, id: number) => room.state?.presence?.get(String(id));
const last = (msgs: { type: string; data: any }[], type: string) => [...msgs].reverse().find((m) => m.type === type)?.data;

describe("MarketRoom: người bán", () => {
  it("người bán vào: stall = id sạp, presence 1; khách: stall −1", async () => {
    const s = await join({ token: "tok1" });
    await until(() => s.me()?.stall === 1 && presence(s.room, 1) === 1);
    const g = await join();
    await until(() => g.me());
    expect(g.me().stall).toBe(NO_STALL);
    expect(presence(g.room, 1)).toBe(1); // presence gửi cho mọi người, không lọc theo AOI
  });

  it("xa quầy: bị từ chối, vẫn đứng", async () => {
    const s = await join({ token: "tok1", x: -6, z: 30 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => last(s.msgs, "sitDenied"));
    expect(last(s.msgs, "sitDenied")).toBe(SIT_TOO_FAR);
    expect(s.me().pose).toBe(POSE_STAND);
  });

  it("gần quầy: ngồi vào ghế, move bị bỏ qua; đứng dậy ở mép lối đi", async () => {
    const s = await join({ token: "tok1", x: 6, z: 0.5 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => last(s.msgs, "correct")?.pose === POSE_SIT);
    const seat = seatPosition(1);
    expect(last(s.msgs, "correct")).toEqual({ x: seat.x, z: seat.z, pose: POSE_SIT });
    await until(() => s.me().pose === POSE_SIT && presence(s.room, 1) === 2);
    expect(s.me().x).toBe(Math.round(seat.x * POS_SCALE));

    s.room.send("move", { x: 6, z: 0.5 });
    await sleep(300);
    expect(s.me().x).toBe(Math.round(seat.x * POS_SCALE));

    s.room.send("stand");
    await until(() => last(s.msgs, "correct")?.pose === POSE_STAND);
    const st = standPosition(1, BOUNDS);
    expect(last(s.msgs, "correct")).toEqual({ x: st.x, z: st.z, pose: POSE_STAND });
    expect(st.x).toBeLessThanOrEqual(BOUNDS.maxX);
    await until(() => s.me().pose === POSE_STAND && presence(s.room, 1) === 1);

    // Đã trong BOUNDS: đi bình thường, không bị sửa vị trí.
    const before = s.msgs.length;
    s.room.send("move", { x: st.x - 0.3, z: st.z });
    await sleep(300);
    expect(s.msgs.slice(before).some((m) => m.type === "correct")).toBe(false);
  });

  it("khách và người không có sạp không ngồi được; sạp không còn của mình cũng không", async () => {
    const g = await join({ x: 6, z: 0 });
    const u = await join({ token: "tok3", x: 6, z: 0 });
    await until(() => g.me() && u.me());
    g.room.send("sit"); u.room.send("sit");
    await until(() => last(g.msgs, "sitDenied") && last(u.msgs, "sitDenied"));
    expect(last(g.msgs, "sitDenied")).toBe(SIT_NO_STALL);
    expect(last(u.msgs, "sitDenied")).toBe(SIT_NO_STALL);

    const s = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => s.me()?.stall === 1);
    setStallOwners(new Map([[1, { slot: 1, userId: "u9" }]])); // chưa báo room: chỉ sit kiểm tra lại
    s.room.send("sit");
    await until(() => last(s.msgs, "sitDenied"));
    expect(last(s.msgs, "sitDenied")).toBe(SIT_NOT_OWNER);
  });

  it("tab thứ hai của cùng người bán ngắt tab cũ (mã 4409), presence vẫn 1", async () => {
    const a = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => a.me());
    a.room.send("sit");
    await until(() => a.me()?.pose === POSE_SIT);
    const b = await join({ token: "tok1" });
    await until(() => a.left() !== null);
    expect(a.left()).toBe(JOIN_REPLACED);
    await until(() => presence(b.room, 1) === 1); // tab cũ (đang ngồi) đã ra, tab mới đang đứng
    expect(b.room.state.online).toBe(1);
  });

  it("tab thứ hai của người không có sạp cũng ngắt tab cũ; hai khách thì vẫn là hai người", async () => {
    const a = await join({ token: "tok3" });
    await until(() => a.me());
    const b = await join({ token: "tok3" });
    await until(() => a.left() !== null);
    expect(a.left()).toBe(JOIN_REPLACED);
    await until(() => b.room.state.online === 1);

    const g1 = await join();
    const g2 = await join();
    await until(() => b.room.state.online === 3);
    expect(g1.left()).toBeNull();
    expect(g2.left()).toBeNull();
  });

  it("rời phòng → presence của sạp bị xóa", async () => {
    const g = await join();
    const s = await join({ token: "tok2" });
    await until(() => presence(g.room, 2) === 1);
    await s.room.leave();
    await until(() => presence(g.room, 2) === undefined);
  });

  it("catalog đổi: người bị gỡ sạp đang ngồi thì đứng dậy, mất sạp; gán lại thì có sạp ngay", async () => {
    const s = await join({ token: "tok1", x: 6, z: 0 });
    await until(() => s.me());
    s.room.send("sit");
    await until(() => s.me()?.pose === POSE_SIT);

    setStallOwners(new Map([[2, { slot: 20, userId: "u2" }]]));
    catalogChanged();
    await until(() => last(s.msgs, "correct")?.pose === POSE_STAND);
    await until(() => s.me().stall === NO_STALL && presence(s.room, 1) === undefined);
    expect(last(s.msgs, "catalog")).toBe(1);

    setStallOwners(OWNERS());
    catalogChanged();
    await until(() => s.me().stall === 1 && presence(s.room, 1) === 1);
  });

  it("người bán mở trang /seller (ping): presence 3 ngay; vào chợ thì 1/2 thắng; rời chợ về 3; hết hạn ping thì vắng", async () => {
    world.sellerHeartbeats = new SellerHeartbeats(1500); // hạn ngắn cho test (thật: 75 s)
    try {
      const g = await join();
      await until(() => g.room.state?.presence);
      sellerPing(2, "u2");
      await until(() => presence(g.room, 2) === PRESENCE_ONLINE);
      const s = await join({ token: "tok2" });
      await until(() => presence(g.room, 2) === 1); // trong chợ thắng online
      await s.room.leave();
      await until(() => presence(g.room, 2) === PRESENCE_ONLINE); // ping còn hạn
      await until(() => presence(g.room, 2) === undefined, 4000); // hết hạn → vắng (nhịp kiểm tra 1 s)
    } finally {
      world.sellerHeartbeats = new SellerHeartbeats();
    }
  });

  it("ping của người không còn là chủ sạp không làm sạp online", async () => {
    const g = await join();
    await until(() => g.room.state?.presence);
    sellerPing(1, "u2"); // sạp 1 là của u1
    sellerPing(2, "u2");
    await until(() => presence(g.room, 2) === PRESENCE_ONLINE);
    expect(presence(g.room, 1)).toBeUndefined();
    world.sellerHeartbeats.clear();
    await until(() => presence(g.room, 2) === undefined);
  });
});

describe("MarketRoom: động tác", () => {
  it("động tác ngắn: chuyển cho người đang nhìn thấy, không gửi lại cho chính mình", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    await until(() => b.room.state.players.get(a.room.sessionId));
    a.room.send("emote", EMOTE_WAVE);
    await until(() => last(b.msgs, "emote"));
    expect(last(b.msgs, "emote")).toEqual({ from: a.room.sessionId, id: EMOTE_WAVE });
    await sleep(100);
    expect(last(a.msgs, "emote")).toBeUndefined();
  });

  it("nằm / ngồi bệt: lưu vào pose; đi tiếp thì đứng dậy; bấm lại thì đứng dậy", async () => {
    const a = await join({ x: 0, z: 0 });
    await until(() => a.me());
    a.room.send("emote", EMOTE_LIE);
    await until(() => a.me().pose === POSE_LIE);
    await sleep(REST_GRACE_MS + 50);
    a.room.send("move", { x: 0.5, z: 0 });
    await until(() => a.me().pose === POSE_STAND);

    await sleep(EMOTE_COOLDOWN_MS + 50);
    a.room.send("emote", EMOTE_GROUND);
    await until(() => a.me().pose === POSE_GROUND);
    await sleep(EMOTE_COOLDOWN_MS + 50);
    a.room.send("emote", EMOTE_GROUND);
    await until(() => a.me().pose === POSE_STAND);

    await sleep(EMOTE_COOLDOWN_MS + 50);
    a.room.send("emote", EMOTE_DANCE);
    await until(() => a.me().pose === POSE_DANCE);
    await sleep(REST_GRACE_MS + 50);
    a.room.send("move", { x: 1, z: 0 });
    await until(() => a.me().pose === POSE_STAND);
  });

  it("vừa dừng bước đã quỳ: gói vị trí cuối đến sau không làm đứng dậy; tư thế giữ mãi tới khi đi tiếp", async () => {
    const a = await join({ x: 0, z: 0 });
    await until(() => a.me());
    a.room.send("emote", EMOTE_KNEEL);
    a.room.send("move", { x: 0.3, z: 0 }); // gói vị trí cuối của bước đi, đến sau lệnh quỳ
    await until(() => a.me().pose === POSE_KNEEL);
    await sleep(REST_GRACE_MS + 300);
    expect(a.me().pose).toBe(POSE_KNEEL);
    expect(a.me().x).toBe(Math.round(0.3 * POS_SCALE));
    a.room.send("move", { x: 0.3, z: 0 }); // đứng yên (cùng vị trí): vẫn quỳ
    await sleep(150);
    expect(a.me().pose).toBe(POSE_KNEEL);
    a.room.send("move", { x: 0.8, z: 0 }); // đi tiếp → đứng dậy
    await until(() => a.me().pose === POSE_STAND);
  });

  it("nhảy một mình: mốc nhịp riêng lúc bấm; nhảy cùng: chép mốc của người kia", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    const c = await join({ x: 2, z: 0 });
    await until(() => a.me() && b.me() && c.me());
    a.room.send("emote", EMOTE_DANCE);
    await until(() => a.me().pose === POSE_DANCE && a.me().dance > 0);
    await sleep(50);
    b.room.send("emote", EMOTE_DANCE); // một mình: mốc khác a
    await until(() => b.me().pose === POSE_DANCE);
    expect(b.me().dance).not.toBe(a.me().dance);

    await until(() => c.room.state.players.get(a.room.sessionId)?.pose === POSE_DANCE);
    c.room.send("dance", { with: a.room.sessionId });
    await until(() => c.me().pose === POSE_DANCE);
    expect(c.me().dance).toBe(a.me().dance);
  });

  it("hip hop / nhảy bar: tư thế nhảy có mốc nhịp; nhảy cùng thì chép cả điệu; đổi điệu lấy nhịp mới; đi tiếp là dừng", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    a.room.send("emote", EMOTE_HIPHOP);
    await until(() => a.me().pose === POSE_HIPHOP && a.me().dance > 0);
    const t0 = a.me().dance;

    await until(() => b.room.state.players.get(a.room.sessionId)?.pose === POSE_HIPHOP);
    b.room.send("dance", { with: a.room.sessionId });
    await until(() => b.me().pose === POSE_HIPHOP);
    expect(b.me().dance).toBe(t0);

    await sleep(EMOTE_COOLDOWN_MS + 50);
    a.room.send("emote", EMOTE_BAR); // đang hip hop bấm nhảy bar: đổi điệu, nhịp riêng mới
    await until(() => a.me().pose === POSE_BAR);
    expect(a.me().dance).toBeGreaterThan(t0);

    await sleep(REST_GRACE_MS + 50);
    a.room.send("move", { x: 0.8, z: 0 });
    await until(() => a.me().pose === POSE_STAND);
  });

  it("nhảy cùng người không nhảy / không tồn tại: bỏ qua", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me() && b.room.state.players.get(a.room.sessionId));
    b.room.send("dance", { with: a.room.sessionId });
    b.room.send("dance", { with: "không-có" });
    b.room.send("dance", null);
    await sleep(200);
    expect(b.me().pose).toBe(POSE_STAND);
  });

  it("pong kèm giờ server để client đồng bộ nhịp nhảy", async () => {
    const a = await join();
    await until(() => a.me());
    const before = Date.now();
    a.room.send("ping", 123);
    await until(() => last(a.msgs, "pong"));
    expect(last(a.msgs, "pong").t).toBe(123);
    expect(last(a.msgs, "pong").s).toBeGreaterThanOrEqual(before - 5);
  });

  it("bấm dồn trong thời gian chờ bị bỏ qua; id lạ bị bỏ qua", async () => {
    const a = await join({ x: 0, z: 0 });
    await until(() => a.me());
    a.room.send("emote", 99);
    a.room.send("emote", "8");
    a.room.send("emote", EMOTE_GROUND);
    a.room.send("emote", EMOTE_LIE); // trong thời gian chờ → bỏ qua
    await until(() => a.me().pose === POSE_GROUND);
    await sleep(200);
    expect(a.me().pose).toBe(POSE_GROUND);
  });

  it("người bán đang ngồi ghế: chỉ mời khách được (vẫn ngồi), động tác khác bị bỏ qua", async () => {
    const s = await join({ token: "tok1", x: 6, z: 0.5 });
    const g = await join({ x: 5, z: 0.5 });
    await until(() => s.me() && g.me());
    s.room.send("sit");
    await until(() => s.me()?.pose === POSE_SIT && g.room.state.players.get(s.room.sessionId));
    s.room.send("emote", EMOTE_LIE);
    await sleep(200);
    expect(s.me().pose).toBe(POSE_SIT);
    expect(last(g.msgs, "emote")).toBeUndefined();
    await sleep(EMOTE_COOLDOWN_MS);
    s.room.send("emote", EMOTE_BECKON);
    await until(() => last(g.msgs, "emote"));
    expect(last(g.msgs, "emote")).toEqual({ from: s.room.sessionId, id: EMOTE_BECKON });
    expect(s.me().pose).toBe(POSE_SIT);
  });

  it("bong bóng cảm xúc: chuyển cho người xung quanh, id lạ bị bỏ qua", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    await until(() => b.room.state.players.get(a.room.sessionId));
    a.room.send("react", 42);
    a.room.send("react", 1);
    await until(() => last(b.msgs, "react"));
    expect(b.msgs.filter((m) => m.type === "react").map((m) => m.data)).toEqual([{ from: a.room.sessionId, id: 1 }]);
  });
});

describe("MarketRoom: thắp hương", () => {
  /** Đi từng bước nhỏ (không bị chặn tốc độ) tới (x, z). */
  async function walkTo(c: Awaited<ReturnType<typeof join>>, fx: number, fz: number, x: number, z: number) {
    const n = Math.ceil(Math.hypot(x - fx, z - fz) / 0.3);
    for (let i = 1; i <= n; i++) { c.room.send("move", { x: fx + ((x - fx) * i) / n, z: fz + ((z - fz) * i) / n }); await sleep(60); }
  }

  it("giữ chỗ quỳ theo hàng: người sau quỳ cạnh người trước; tới chỗ thì bắt đầu; đi tiếp thì thôi và chỗ trống lại", async () => {
    const a = await join({ x: -5.5, z: -15 });
    const b = await join({ x: -5.5, z: -14 });
    const far = await join({ x: 0, z: 10 });
    await until(() => a.me() && b.me() && far.me());

    far.room.send("incense"); // ở xa bàn thờ: bỏ qua
    a.room.send("incense");
    await until(() => last(a.msgs, "incenseSlot") !== undefined);
    expect(last(a.msgs, "incenseSlot")).toBe(0);
    b.room.send("incense");
    await until(() => last(b.msgs, "incenseSlot") !== undefined);
    expect(last(b.msgs, "incenseSlot")).toBe(1); // a đang đi tới chỗ giữa → b ngồi cạnh
    expect(last(far.msgs, "incenseSlot")).toBeUndefined();

    // Chưa tới chỗ: không bắt đầu.
    a.room.send("incenseGo");
    await sleep(150);
    expect(a.me().pose).toBe(POSE_STAND);
    const s0 = INCENSE_SLOTS[0];
    await walkTo(a, -5.5, -15, s0.x, s0.z);
    const t0 = Date.now();
    a.room.send("incenseGo");
    await until(() => a.me().pose === POSE_INCENSE);
    expect(a.me().dance).toBeGreaterThanOrEqual(t0 - 50);
    expect([a.me().x, a.me().z]).toEqual([Math.round(s0.x * POS_SCALE), Math.round(s0.z * POS_SCALE)]);

    // Đi tiếp giữa chừng → đứng dậy, chỗ giữa trống lại cho người khác.
    await sleep(REST_GRACE_MS + 50);
    a.room.send("move", { x: s0.x + 0.5, z: s0.z });
    await until(() => a.me().pose === POSE_STAND);
    await sleep(EMOTE_COOLDOWN_MS + 50);
    b.msgs.length = 0;
    b.room.send("incense");
    await until(() => last(b.msgs, "incenseSlot") !== undefined);
    expect(last(b.msgs, "incenseSlot")).toBe(0);
  });

  it("hết chỗ quỳ: báo lại người bấm", async () => {
    const people: Awaited<ReturnType<typeof join>>[] = [];
    for (let i = 0; i < INCENSE_SLOTS.length + 1; i++) people.push(await join({ x: -6.5, z: -15 + (i % 3) * 0.5 }));
    await until(() => people.every((p) => p.me()));
    for (const p of people.slice(0, -1)) p.room.send("incense");
    await until(() => people.slice(0, -1).every((p) => last(p.msgs, "incenseSlot") !== undefined));
    expect(new Set(people.slice(0, -1).map((p) => last(p.msgs, "incenseSlot"))).size).toBe(INCENSE_SLOTS.length);
    const lastOne = people[people.length - 1];
    lastOne.room.send("incense");
    await until(() => last(lastOne.msgs, "incenseDenied"));
    expect(last(lastOne.msgs, "incenseDenied")).toBe(MSG_INCENSE_FULL);
  });
});

describe("MarketRoom: dãy dài ra / ngắn lại theo số hàng", () => {
  afterEach(() => { setRows(MIN_ROWS); });

  it("dãy dài ra: vào được hàng mới; dãy ngắn lại: người đứng ngoài được đưa về mép mới (giữ tư thế), người trong dãy không bị đụng", async () => {
    setRows(12);
    const far = await join({ x: 1, z: boundsForRows(12).maxZ });
    const near = await join({ x: 0, z: 2 });
    await until(() => far.me() && near.me());
    expect(far.me().z).toBe(Math.round(boundsForRows(12).maxZ * POS_SCALE));
    far.room.send("emote", EMOTE_LIE);
    await until(() => far.me().pose === POSE_LIE);

    // 5 hàng: z cũ (77.5 m) nằm sau cả sân khấu của dãy 5 hàng → về mép sau sàn sân khấu.
    setRows(MIN_ROWS);
    catalogChanged();
    const to = clampWalk(walkArea(MIN_ROWS), 1, boundsForRows(12).maxZ);
    expect(to.z).toBeLessThan(stageLayout(MIN_ROWS).screenZ);
    await until(() => last(far.msgs, "correct"));
    expect(last(far.msgs, "correct")).toEqual({ x: 1, z: to.z, pose: POSE_LIE });
    await until(() => far.me().z === Math.round(to.z * POS_SCALE));
    expect(far.me().pose).toBe(POSE_LIE);
    expect(last(near.msgs, "correct")).toBeUndefined();
  });

  it("vào phòng với vị trí cũ ngoài vùng đi hiện tại thì bị kẹp vào trong", async () => {
    const a = await join({ x: 0, z: 200 });
    await until(() => a.me());
    expect(a.me().z).toBe(Math.round(clampWalk(walkArea(MIN_ROWS), 0, 200).z * POS_SCALE));
  });

  it("đi được vào sân trước sân khấu (rộng hơn lối đi), không bước thẳng từ mặt đất lên sàn", async () => {
    const L = stageLayout(MIN_ROWS);
    const a = await join({ x: 0, z: L.z0 });
    await until(() => a.me());
    // Sân trước rộng ±15 m: đi chéo ra x = 12 (ngoài lối đi ±6.2) được chấp nhận.
    for (let i = 1; i <= 20; i++) { a.room.send("move", { x: 0.6 * i, z: L.z0 + 0.25 * i }); await sleep(110); }
    await until(() => a.me().x === 12 * POS_SCALE);
    expect(last(a.msgs, "correct")).toBeUndefined();
    // Từ dải trước sân khấu (x = 8) bước tới mép sàn: bị giữ lại ở mép dải (không lên sàn).
    // Đi từng bước 0.6 m (dưới tốc độ tối đa) tới (8, mép dải trước sân khấu − 0.1).
    let [x, z] = [12, L.z0 + 5];
    const tx = 8, tz = L.frontZ - STAGE_RAIL_GAP - 0.1;
    while (Math.hypot(tx - x, tz - z) > 0.01) {
      const d = Math.hypot(tx - x, tz - z), k = Math.min(1, 0.6 / d);
      x += (tx - x) * k; z += (tz - z) * k;
      a.room.send("move", { x, z }); await sleep(110);
    }
    expect(last(a.msgs, "correct")).toBeUndefined();
    a.room.send("move", { x: 8, z: L.frontZ + 0.3 });
    await until(() => last(a.msgs, "correct"));
    expect(last(a.msgs, "correct").z).toBeCloseTo(L.frontZ - STAGE_RAIL_GAP);
  }, 15_000);
});

describe("MarketRoom: tiếng thanh toán", () => {
  it("có người đặt mua: người đứng gần sạp nghe, người ở xa và chính người mua thì không", async () => {
    setStallSlots([{ id: 1, slot: 1 }, { id: 2, slot: 20 }]); // sạp 1 ở B01 (x = 8.6, z = 0)
    const near = await join({ x: 5, z: 1 });
    const far = await join({ x: 0, z: 40 });
    const buyer = await join({ token: "tok3", x: 5, z: -1 });
    await until(() => near.me() && far.me() && buyer.me());
    purchased({ stallId: 1, buyerId: "u3" });
    await until(() => last(near.msgs, "purchase"));
    expect(last(near.msgs, "purchase")).toEqual({ stall: 1 });
    purchased({ stallId: 99, buyerId: "u3" }); // sạp không có trong catalog: bỏ qua
    await sleep(150);
    expect(near.msgs.filter((m) => m.type === "purchase")).toHaveLength(1);
    expect(last(far.msgs, "purchase")).toBeUndefined();
    expect(last(buyer.msgs, "purchase")).toBeUndefined();
  });
});

describe("MarketRoom: đổi tên", () => {
  it("đổi tên (PATCH /api/me → world.renamed): nhân vật đang trong chợ đổi tên ngay, người gần thấy tên mới", async () => {
    const other = await join({ x: 1, z: 0 });
    const u3 = await join({ token: "tok3", x: 0, z: 0 });
    await until(() => u3.me() && other.room.state?.players?.get(u3.room.sessionId));
    expect(u3.me().name).toBe("Khách Ba");
    renamed("u3", "Cô Ba Mới");
    await until(() => u3.me().name === "Cô Ba Mới");
    await until(() => other.room.state.players.get(u3.room.sessionId)?.name === "Cô Ba Mới");
    expect(other.me().name).toBe("T"); // người khác không đổi
    renamed("u3", "x".repeat(60));
    await until(() => u3.me().name.length === NAME_MAX_LEN);
  });
});

describe("MarketRoom: chống spam chat", () => {
  const chats = (msgs: { type: string; data: any }[]) => msgs.filter((m) => m.type === "chat").map((m) => m.data.text);

  it("gửi dồn trong CHAT_COOLDOWN_MS bị bỏ (báo chatDenied cho người gửi); qua thời gian chờ thì gửi được", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    a.room.send("chat", "một");
    a.room.send("chat", "hai");
    a.room.send("chat", "ba");
    await until(() => chats(b.msgs).length === 1 && last(a.msgs, "chatDenied"));
    expect(last(a.msgs, "chatDenied")).toBe(MSG_CHAT_TOO_FAST);
    expect(a.msgs.filter((m) => m.type === "chatDenied")).toHaveLength(1); // báo tối đa 1 lần / giây
    await sleep(CHAT_COOLDOWN_MS + 50);
    a.room.send("chat", "bốn");
    await until(() => chats(b.msgs).length === 2);
    expect(chats(b.msgs)).toEqual(["một", "bốn"]);
    expect(last(b.msgs, "chatDenied")).toBeUndefined(); // người nghe không nhận báo lỗi
  });

  it("lặp lại đúng tin vừa gửi (kể cả khác hoa thường / khoảng trắng) bị bỏ; tin khác thì được", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    a.room.send("chat", "Mua đi mua đi");
    await until(() => chats(b.msgs).length === 1);
    await sleep(CHAT_COOLDOWN_MS + 50);
    a.room.send("chat", "  mua ĐI   mua đi ");
    await until(() => last(a.msgs, "chatDenied"));
    expect(last(a.msgs, "chatDenied")).toBe(MSG_CHAT_DUPLICATE);
    a.room.send("chat", "Tin khác"); // tin bị bỏ không tính vào thời gian chờ
    await until(() => chats(b.msgs).length === 2);
    expect(chats(b.msgs)).toEqual(["Mua đi mua đi", "Tin khác"]);
  });

  it("mỗi người có thời gian chờ riêng", async () => {
    const a = await join({ x: 0, z: 0 });
    const b = await join({ x: 1, z: 0 });
    await until(() => a.me() && b.me());
    a.room.send("chat", "từ a");
    b.room.send("chat", "từ b");
    await until(() => chats(a.msgs).length === 2 && chats(b.msgs).length === 2);
    expect(last(a.msgs, "chatDenied")).toBeUndefined();
    expect(last(b.msgs, "chatDenied")).toBeUndefined();
  });
});

describe("MarketRoom: khóa tài khoản", () => {
  it("kickUser ngắt ngay mọi phiên của người đó (mã JOIN_AUTH_REJECTED), người khác vẫn ở lại", async () => {
    const g = await join();
    const s = await join({ token: "tok2" });
    await until(() => g.room.state?.online === 2 && s.me());
    expect(kickUser("u2")).toBe(1);
    await until(() => s.left() !== null);
    expect(s.left()).toBe(JOIN_AUTH_REJECTED);
    await until(() => g.room.state.online === 1);
    expect(g.left()).toBeNull();
    expect(kickUser("không-có-ai")).toBe(0);
  });
});

describe("MarketRoom: ném vòng", () => {
  afterEach(() => { resetRingTossForTest(); world.games = { ringToss: true, shooting: true }; });

  it("admin tắt trò ném vòng (tab Trò chơi): từ chối vào chơi, bật lại thì được", async () => {
    const s = laneSpot(0);
    const a = await join({ x: s.x, z: s.z });
    await until(() => a.me());
    world.games = { ringToss: false, shooting: true };
    a.room.send("tossStart");
    await until(() => last(a.msgs, "tossDenied") !== undefined);
    expect(last(a.msgs, "tossDenied")).toBe(MSG_TOSS_CLOSED);
    expect(last(a.msgs, "tossLane")).toBeUndefined();
    world.games = { ringToss: true, shooting: true };
    await sleep(450);
    a.room.send("tossStart");
    await until(() => last(a.msgs, "tossLane") !== undefined);
  });

  it("giữ làn trống gần nhất cho người đứng gần gian; hết làn thì báo; ở xa thì bỏ qua", async () => {
    const people: Awaited<ReturnType<typeof join>>[] = [];
    for (let i = 0; i < TOSS_LANES + 1; i++) people.push(await join({ x: 3.5, z: laneSpot(Math.min(i, TOSS_LANES - 1)).z }));
    const far = await join({ x: 0, z: 10 });
    await until(() => people.every((p) => p.me()) && far.me());
    far.room.send("tossStart");
    const lanes: number[] = [];
    for (const p of people.slice(0, TOSS_LANES)) {
      p.room.send("tossStart");
      await until(() => last(p.msgs, "tossLane") !== undefined);
      lanes.push(last(p.msgs, "tossLane").lane);
    }
    expect(lanes).toEqual([0, 1, 2]);
    const late = people[TOSS_LANES];
    late.room.send("tossStart");
    await until(() => last(late.msgs, "tossDenied") !== undefined);
    expect(last(late.msgs, "tossDenied")).toBe(MSG_TOSS_FULL);
    expect(last(far.msgs, "tossLane")).toBeUndefined();

    // Người làn 2 thôi chơi → người đến sau được làn đó.
    people[2].room.send("tossStop");
    await sleep(450);
    late.room.send("tossStart");
    await until(() => last(late.msgs, "tossLane") !== undefined);
    expect(last(late.msgs, "tossLane").lane).toBe(2);
  });

  it("server tính điểm theo seed (khớp client), 5 vòng xong thì ghi bảng điểm và gửi cho mọi người", async () => {
    const s = laneSpot(1);
    const a = await join({ token: "tok3", x: s.x, z: s.z });
    const watcher = await join({ x: 0, z: 20 });
    await until(() => a.me() && watcher.me() && last(watcher.msgs, "tossBoard") !== undefined);
    expect(last(watcher.msgs, "tossBoard")).toEqual({ top: null, recent: [] });

    a.room.send("tossStart");
    await until(() => last(a.msgs, "tossLane") !== undefined);
    const { lane, seed } = last(a.msgs, "tossLane");
    expect(lane).toBe(1);
    // 4 vòng nhắm chai hàng xa (3 điểm), vòng cuối ném hụt hẳn.
    const b = BOTTLES[7];
    const shots = [0, 1, 2, 3].map(() => ({ power: powerFor(Math.hypot(b.d, b.lat)), aim: Math.atan2(b.lat, b.d) }));
    shots.push({ power: 0, aim: 0 });
    let expected = 0;
    for (let i = 0; i < shots.length; i++) {
      const o = tossOutcome(seed, i, shots[i].power, shots[i].aim);
      if (o.j.kind === "hit") expected += o.j.points;
      a.room.send("toss", shots[i]);
      if (i === 0) { a.room.send("toss", shots[i]); } // gửi dồn: server bỏ cú thứ hai
      await until(() => a.msgs.filter((m) => m.type === "tossRes").length === i + 1);
      await sleep(TOSS_MIN_GAP_MS + 30);
    }
    const res = a.msgs.filter((m) => m.type === "tossRes").map((m) => m.data);
    expect(res.map((r) => r.i)).toEqual([0, 1, 2, 3, 4]);
    expect(res[4]).toMatchObject({ done: true, top: true, score: expected });
    expect(expected).toBe(12);

    await until(() => last(watcher.msgs, "tossBoard")?.top);
    const board = last(watcher.msgs, "tossBoard");
    expect(board.top).toMatchObject({ name: "Khách Ba", score: 12, hits: 4 });
    expect(board.recent).toHaveLength(1);

    // Lượt đã xong: ném thêm không được tính (phải bấm chơi lại).
    a.room.send("toss", shots[0]);
    await sleep(200);
    expect(a.msgs.filter((m) => m.type === "tossRes")).toHaveLength(5);
  });

  it("không đứng ở làn của mình thì không nhận cú ném", async () => {
    const a = await join({ x: 3.0, z: laneSpot(0).z });
    await until(() => a.me());
    a.room.send("tossStart");
    await until(() => last(a.msgs, "tossLane") !== undefined);
    a.room.send("toss", { power: 0.5, aim: 0 });
    await sleep(200);
    expect(last(a.msgs, "tossRes")).toBeUndefined();
  });

  it("shout: mọi người trong chợ nhận cùng một tin", async () => {
    const a = await join({ token: "tok1" });
    const b = await join({ token: "tok2" });
    await until(() => a.me() && b.me());
    shout({ id: "s1", title: "Đấu giá", body: "", url: "", at: 1 });
    await sleep(200);
    for (const c of [a, b]) {
      const got = c.msgs.filter((m) => m.type === "shout");
      expect(got).toHaveLength(1);
      expect(got[0].data).toMatchObject({ id: "s1", title: "Đấu giá" });
    }
  });
});
