import { Room, ServerError, type Client } from "colyseus";
import { StateView } from "@colyseus/schema";
import { Look, MarketState, Player } from "./schema.ts";
import {
  AOI_HZ, CHAT_MAX_LEN, CHAT_RADIUS, JOIN_AUTH_REJECTED, JOIN_AUTH_UNAVAILABLE, JOIN_REPLACED, MAX_CLIENTS, MAX_SPEED,
  NAME_MAX_LEN, NO_STALL, PURCHASE_SOUND_RADIUS, POSE_INCENSE, POSE_SIT, POSE_STAND, POS_SCALE, RECONNECT_SECONDS, TICK_HZ, clamp, isDancePose, randomLook, randomSpawn,
  sanitizeLook, type CorrectMsg, type DanceMsg, type EmoteMsg, type MoveMsg, type PongMsg, type PurchaseMsg,
} from "../shared/config.ts";
import { EMOTE_COOLDOWN_MS, REACT_COOLDOWN_MS, emoteById, isRestPose, reactionById } from "../shared/emotes.ts";
import { INCENSE_ARRIVE, INCENSE_CENTER, INCENSE_DUR, INCENSE_RANGE, INCENSE_RESERVE_MS, INCENSE_SLOTS, pickIncenseSlot } from "../shared/incense.ts";
import {
  TOSS_ARRIVE, TOSS_LANES, TOSS_MIN_GAP_MS, TOSS_NEAR, TOSS_RESERVE_MS, laneSpot, pickLane, tossOutcome, validToss,
  type TossLaneMsg, type TossResMsg,
} from "../shared/ringToss.ts";
import { onTossBoard, recordToss, tossBoard } from "./ringToss.ts";
import { counterFrontMid, standPosition } from "../shared/seat.ts";
import { clampWalk, walkSegment } from "../shared/stage.ts";
import { AOI_HYSTERESIS, aoiSettings } from "./aoiSettings.ts";
import { CrowdMode } from "../shared/crowd.ts";
import { onAuctionChanged, onCatalogChanged, onDonationsChanged, onOrderNotice, onPurchase, onRenamed, onSellerOnline, onShout, onUserNotice, stallSlots, world, type Purchase } from "./world.ts";
import type { OrderNoticeMsg } from "../shared/notify.ts";
import { authorizeJoin, JoinRejectedError, type JoinIdentity } from "./joinAuth.ts";
import { applyPresence, checkSit, computePresence, ownedStall } from "./presence.ts";
import { botName, newBot, stepBot, type BotBrain, type BotWorld } from "./bots.ts";

/** client.auth của người đã đăng nhập (khách thì client.auth = true). */
function isIdentity(v: unknown): v is JoinIdentity {
  return typeof v === "object" && v !== null && typeof (v as JoinIdentity).userId === "string";
}

/**
 * Sau khi vào tư thế giữ, gói "move" đến trong chừng này ms không làm đứng dậy: lúc vừa dừng bước, gói vị trí cuối
 * (client gửi SEND_HZ = 10 lần/giây, trễ tới 100 ms) có thể đến sau lệnh tư thế. Đi tiếp thật thì gói kế tiếp làm đứng dậy.
 */
export const REST_GRACE_MS = 350;
/** Bộ đếm dùng cho log hiệu năng ở server/index.ts */
export const roomStats = { msgsIn: 0, corrections: 0, chats: 0, aoiVisibleAvg: 0, crowded: false, botsPaused: false, aoiMax: 0 };
/** Chế độ chợ đông (shared/crowd.ts): một room "market" nên một object chung. */
const crowd = new CrowdMode();

/** Chống spam chat: mỗi người tối đa 1 tin / CHAT_COOLDOWN_MS; cùng nội dung trong CHAT_DUP_MS bị bỏ. */
export const CHAT_COOLDOWN_MS = 1500;
export const CHAT_DUP_MS = 10_000;
/** Báo lại cho người gửi (message "chatDenied"), tối đa một lần / CHAT_DENIED_NOTICE_MS để không thành spam ngược. */
export const CHAT_DENIED_NOTICE_MS = 1000;
export const MSG_CHAT_TOO_FAST = "Bạn gửi nhanh quá, chờ một chút rồi gửi tiếp";
export const MSG_CHAT_DUPLICATE = "Bạn vừa gửi tin này rồi";
export const MSG_KICKED = "Tài khoản đã bị khóa";

/** Các room đang chạy (thường chỉ một): để route quản trị ngắt người bị khóa ngay. */
const liveRooms = new Set<MarketRoom>();
/** userId → lúc bị ngắt (Date.now()): onAuth đang chạy dở lúc khóa thì vẫn từ chối. Tự dọn sau KICK_MEMORY_MS. */
const kicks = new Map<string, number>();
const KICK_MEMORY_MS = 60_000;

/**
 * Admin khóa tài khoản: ngắt NGAY mọi phiên của userId trong mọi room (đang kết nối → đóng với JOIN_AUTH_REJECTED,
 * client hiện "Tài khoản đã bị khóa"; đang chờ kết nối lại → hủy chỗ). Vào lại thì onAuth từ chối vì disabled.
 * Trả về số phiên đã ngắt. Gọi từ route khóa user sau khi đã ghi DB.
 */
export function kickUser(userId: string): number {
  const now = Date.now();
  for (const [u, t] of kicks) if (now - t > KICK_MEMORY_MS) kicks.delete(u);
  kicks.set(userId, now);
  let n = 0;
  for (const r of liveRooms) n += r.kickUser(userId);
  return n;
}

interface Track {
  x: number; z: number; t: number;
  /** null = khách */
  userId: string | null;
  /** Ô của ghế đang ngồi (−1 = không ngồi). Giữ lại để đứng dậy đúng chỗ kể cả khi sạp vừa bị gỡ. */
  seatSlot: number;
  /** Lần làm động tác gần nhất (performance.now), để chặn spam. */
  emoteAt: number;
  /** Lúc vào tư thế giữ (ngồi bệt, nằm, nhảy múa, quỳ): gói "move" đến trong REST_GRACE_MS sau đó không làm đứng dậy. */
  poseAt: number;
  /** Lần thả bong bóng cảm xúc gần nhất. */
  reactAt: number;
  /** Tin chat được nhận gần nhất (performance.now) và nội dung (chữ thường) để chặn gửi dồn / lặp lại. */
  chatAt: number;
  chatText: string;
  /** Lần báo "chatDenied" gần nhất. */
  chatDeniedAt: number;
  /** Chỗ quỳ trước bàn thờ đang giữ / đang dùng (INCENSE_SLOTS, −1 = không) và lúc bấm "Thắp hương" (performance.now). */
  incenseSlot: number;
  incenseAt: number;
  /** Làn ném vòng đang giữ / đang dùng (−1 = không), lúc giữ (performance.now) và lượt đang chơi (null = chưa bắt đầu / đã xong). */
  tossLane: number;
  tossAt: number;
  toss: { seed: number; n: number; score: number; hits: number; lastAt: number } | null;
}

function newTrack(x: number, z: number, userId: string | null): Track {
  return { x, z, t: performance.now(), userId, seatSlot: -1, emoteAt: -Infinity, poseAt: -Infinity, reactAt: -Infinity,
    chatAt: -Infinity, chatText: "", chatDeniedAt: -Infinity, incenseSlot: -1, incenseAt: -Infinity, tossLane: -1, tossAt: -Infinity, toss: null };
}

/** Bật bot với số lớn: mỗi nhịp thêm tối đa chừng này bot (150 bot đủ sau 1 giây, không dồn một patch lớn). */
const BOT_SPAWN_PER_TICK = 15;

/** Hết chỗ quỳ trước bàn thờ (message "incenseDenied"). */
export const MSG_INCENSE_FULL = "Bàn thờ đang đông người thắp hương, bạn chờ một chút nhé";
/** Hết làn ném vòng (message "tossDenied"). */
export const MSG_TOSS_FULL = "Gian ném vòng đang kín chỗ, bạn chờ một chút nhé";
/** Admin tắt trò ném vòng (tab "Trò chơi"). */
export const MSG_TOSS_CLOSED = "Gian ném vòng đang tạm đóng";

export class MarketRoom extends Room<{ state: MarketState }> {
  maxClients = MAX_CLIENTS;
  /** Rate limit có sẵn từ Colyseus 0.17: client gửi quá nhiều sẽ bị ngắt. */
  maxMessagesPerSecond = 60;
  state = new MarketState();

  /** Vị trí chính xác (mét, float) + thời điểm nhận gần nhất để kiểm tra tốc độ. */
  private tracks = new Map<string, Track>();
  /** AOI: tập sessionId mà mỗi client đang nhìn thấy (không tính chính mình). */
  private visible = new Map<string, Set<string>>();
  /** Hủy đăng ký sự kiện catalog / người bán online khi room đóng. */
  private offCatalog: (() => void) | null = null;
  private offSellerOnline: (() => void) | null = null;
  private offAuction: (() => void) | null = null;
  private offPurchase: (() => void) | null = null;
  private offOrderNotice: (() => void) | null = null;
  private offDonations: (() => void) | null = null;
  private offShout: (() => void) | null = null;
  private offRenamed: (() => void) | null = null;
  private offUserNotice: (() => void) | null = null;
  private offToss: (() => void) | null = null;
  /** Phiên bị thay bởi tab mới của cùng tài khoản: không giữ chỗ kết nối lại. */
  private replaced = new Set<string>();
  /** Phiên đang chờ kết nối lại (để hủy khi bị tab mới thay). */
  private reconnecting = new Map<string, ReturnType<Room["allowReconnection"]>>();
  /** Bot dạo chợ (id "bot-N" trong players / tracks như người thật, không có client). */
  private bots = new Map<string, BotBrain>();
  private botSeq = 0;
  private botAt = performance.now();

  onCreate() {
    liveRooms.add(this);
    this.setPatchRate(1000 / TICK_HZ);
    this.clock.setInterval(() => this.aoiTick(), 1000 / AOI_HZ);
    this.clock.setInterval(() => this.botTick(), 1000 / TICK_HZ);
    // Admin sửa sạp → báo mọi người tải lại /api/stalls (message nhỏ, không đưa sạp vào schema).
    this.offCatalog = onCatalogChanged(() => {
      this.broadcast("catalog", 1);
      this.syncSellers();
      this.clampToBounds();
    });
    // Người bán mở trang /seller: hiện "online" ngay; hết hạn ping thì nhịp 1 giây dưới đây gỡ (chỉ ghi khi có đổi).
    this.offSellerOnline = onSellerOnline(() => this.refreshPresence());
    // Đấu giá đổi (trả giá, mở, chốt, admin sửa): gửi trạng thái công khai cho mọi người (chỉ khi có đổi, ~1–2 KB).
    this.offAuction = onAuctionChanged((msg) => this.broadcast("auction", msg));
    // Có người đặt mua ở một sạp: người đứng gần sạp nghe tiếng thanh toán (người mua tự phát ở máy mình).
    this.offPurchase = onPurchase((p) => this.purchaseSound(p));
    this.offOrderNotice = onOrderNotice((m) => this.toStallOwner(m));
    // Bảng vinh danh ủng hộ: vài trăm byte, chỉ gửi khi admin xác nhận / từ chối.
    this.offDonations = onDonationsChanged((m) => this.broadcast("donations", m));
    // Thông báo tức thì của admin / cộng tác viên: phát nguyên tin cho mọi người đang trong chợ.
    this.offShout = onShout((m) => this.broadcast("shout", m));
    // Người dùng đổi tên (PATCH /api/me): đổi tên nhân vật của họ đang trong chợ ngay, không cần vào lại.
    this.offRenamed = onRenamed((userId, name) => this.rename(userId, name));
    // Tin riêng cho một tài khoản (đơn của người mua đổi trạng thái, thanh toán đấu giá): gửi cho các phiên của họ.
    this.offUserNotice = onUserNotice((userId, m) => { for (const c of this.clients) if (this.tracks.get(c.sessionId)?.userId === userId) c.send("notice", m); });
    // Bảng điểm ném vòng: ~1 KB, chỉ gửi khi có người chơi xong một lượt.
    this.offToss = onTossBoard((b) => this.broadcast("tossBoard", b));
    this.clock.setInterval(() => this.refreshPresence(), 1000);

    this.onMessage("move", (client, msg: MoveMsg) => {
      roomStats.msgsIn++;
      if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return;
      const tr = this.tracks.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!tr || !p) return;
      // Đang ngồi (ghế ngoài BOUNDS): chỉ "stand" mới đưa nhân vật ra; move đến muộn bị bỏ qua.
      if (p.pose === POSE_SIT) return;

      const now = performance.now();
      // Dung sai: tối thiểu 1 tick để không phạt gói tin đến dồn do jitter.
      const dt = Math.max(now - tr.t, 1000 / TICK_HZ) / 1000;
      const maxDist = MAX_SPEED * dt + 0.25;

      const c = clampWalk(world.walk, msg.x, msg.z);
      let nx = c.x, nz = c.z;
      const dx = nx - tr.x, dz = nz - tr.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist) {
        // Đi quá nhanh (hack/teleport/lag spike): chỉ cho đi tối đa maxDist rồi báo client.
        nx = tr.x + (dx / dist) * maxDist;
        nz = tr.z + (dz / dist) * maxDist;
      }
      // Không băng qua chỗ không đi được (vd. bước thẳng từ mặt đất lên sàn sân khấu, phải đi bậc).
      ({ x: nx, z: nz } = walkSegment(world.walk, tr.x, tr.z, nx, nz));
      const corrected = nx !== msg.x || nz !== msg.z;

      // Đang ngồi bệt / nằm / nhảy / quỳ mà đi tiếp → đứng dậy. Gói vị trí cuối lúc vừa dừng bước (client gửi 10 lần/giây
      // nên có thể đến SAU lệnh tư thế) không tính là đi tiếp: chỉ đứng dậy khi đã qua REST_GRACE_MS.
      if (isRestPose(p.pose) && dist > 0.02 && now - tr.poseAt > REST_GRACE_MS) p.pose = POSE_STAND;
      tr.x = nx; tr.z = nz; tr.t = now;
      p.x = Math.round(nx * POS_SCALE);
      p.z = Math.round(nz * POS_SCALE);

      if (corrected) {
        roomStats.corrections++;
        client.send("correct", { x: nx, z: nz });
      }
    });

    // Chat gần: server lọc theo khoảng cách, không broadcast cho cả chợ.
    this.onMessage("chat", (client, text: unknown) => {
      roomStats.msgsIn++;
      if (typeof text !== "string") return;
      const clean = text.replace(/\s+/g, " ").trim().slice(0, CHAT_MAX_LEN);
      const me = this.tracks.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!clean || !me || !p) return;
      // Chống spam: gửi dồn (< CHAT_COOLDOWN_MS) hoặc lặp lại đúng tin vừa gửi (< CHAT_DUP_MS) → bỏ, báo lại người gửi.
      const now = performance.now();
      const key = clean.toLowerCase();
      const denied = now - me.chatAt < CHAT_COOLDOWN_MS ? MSG_CHAT_TOO_FAST
        : key === me.chatText && now - me.chatAt < CHAT_DUP_MS ? MSG_CHAT_DUPLICATE : null;
      if (denied) {
        if (now - me.chatDeniedAt >= CHAT_DENIED_NOTICE_MS) { me.chatDeniedAt = now; client.send("chatDenied", denied); }
        return;
      }
      me.chatAt = now;
      me.chatText = key;
      roomStats.chats++;
      const r2 = CHAT_RADIUS * CHAT_RADIUS;
      for (const c of this.clients) {
        const o = this.tracks.get(c.sessionId);
        if (!o) continue;
        const dx = o.x - me.x, dz = o.z - me.z;
        if (dx * dx + dz * dz <= r2) c.send("chat", { from: client.sessionId, text: clean });
      }
    });

    // Đổi trang phục: chỉ nhận dữ liệu hợp lệ; chỉ trường thay đổi mới được gửi đi trong patch.
    this.onMessage("look", (client, msg: unknown) => {
      roomStats.msgsIn++;
      const look = sanitizeLook(msg);
      const p = this.state.players.get(client.sessionId);
      if (look && p) Object.assign(p.look, look);
    });

    // Người bán ngồi vào ghế sạp mình. Server tự tính ghế; chỉ bước chuyển này được bỏ qua kiểm tra biên/tốc độ.
    this.onMessage("sit", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!p || !tr) return;
      const r = checkSit({ stall: p.stall, pose: p.pose, userId: tr.userId, x: tr.x, z: tr.z }, world.stallOwners.get(p.stall));
      if (!r.ok) { client.send("sitDenied", r.reason); return; }
      tr.seatSlot = r.slot;
      this.teleport(client.sessionId, p, tr, r.seat.x, r.seat.z, POSE_SIT);
      this.refreshPresence();
    });

    this.onMessage("stand", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (p && tr && p.pose === POSE_SIT) { this.standUp(client.sessionId, p, tr); this.refreshPresence(); }
    });

    // Động tác: tư thế giữ (ngồi bệt, nằm) đổi Player.pose; động tác ngắn chỉ chuyển cho người đang nhìn thấy.
    // Đang ngồi ghế người bán thì chỉ làm được động tác `seated` (mời khách), vẫn ngồi nguyên.
    this.onMessage("emote", (client, id: unknown) => {
      roomStats.msgsIn++;
      const e = emoteById(id);
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!e || !p || !tr || (p.pose === POSE_SIT && !e.seated)) return;
      const now = performance.now();
      if (now - tr.emoteAt < EMOTE_COOLDOWN_MS) return;
      tr.emoteAt = now;
      if (e.pose !== undefined) {
        p.pose = p.pose === e.pose ? POSE_STAND : e.pose;
        tr.poseAt = now;
        if (isDancePose(p.pose)) p.dance = Date.now(); // nhảy một mình: nhịp riêng, bắt đầu từ bây giờ
        return;
      }
      if (p.pose !== POSE_SIT) p.pose = POSE_STAND;
      this.toWatchers(client.sessionId, "emote", { from: client.sessionId, id: e.id } satisfies EmoteMsg);
    });

    // Nhảy cùng một người đang nhảy (mình phải đang nhìn thấy họ): chép điệu và mốc nhịp của họ → cùng phách cả nhóm.
    this.onMessage("dance", (client, msg: DanceMsg) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      const sid = typeof msg?.with === "string" ? msg.with : "";
      const o = this.state.players.get(sid);
      if (!p || !tr || p.pose === POSE_SIT || !o || !isDancePose(o.pose)) return;
      if (!this.visible.get(client.sessionId)?.has(sid)) return;
      const now = performance.now();
      if (now - tr.emoteAt < EMOTE_COOLDOWN_MS) return;
      tr.emoteAt = now;
      p.pose = o.pose;
      p.dance = o.dance;
      tr.poseAt = now;
    });

    // Bong bóng cảm xúc (❤️ 😂 …): không đổi tư thế, chỉ chuyển cho người đang nhìn thấy.
    this.onMessage("react", (client, id: unknown) => {
      roomStats.msgsIn++;
      const r = reactionById(id);
      const tr = this.tracks.get(client.sessionId);
      if (!r || !tr) return;
      const now = performance.now();
      if (now - tr.reactAt < REACT_COOLDOWN_MS) return;
      tr.reactAt = now;
      this.toWatchers(client.sessionId, "react", { from: client.sessionId, id: r.id } satisfies EmoteMsg);
    });

    // Thắp hương (shared/incense.ts): giữ một chỗ quỳ còn trống cho người đứng gần bàn thờ, client tự đi tới rồi gửi "incenseGo".
    this.onMessage("incense", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!p || !tr || p.pose === POSE_SIT || p.pose === POSE_INCENSE) return;
      if (Math.hypot(tr.x - INCENSE_CENTER.x, tr.z - INCENSE_CENTER.z) > INCENSE_RANGE + 1) return;
      const now = performance.now();
      if (now - tr.emoteAt < EMOTE_COOLDOWN_MS) return;
      tr.emoteAt = now;
      tr.incenseSlot = -1; // bấm lại: bỏ chỗ cũ, chọn lại từ đầu hàng
      const slot = pickIncenseSlot(this.incenseTaken(now));
      if (slot < 0) { client.send("incenseDenied", MSG_INCENSE_FULL); return; }
      tr.incenseSlot = slot;
      tr.incenseAt = now;
      client.send("incenseSlot", slot);
    });

    // Đã tới chỗ quỳ: bắt đầu kịch bản (mọi máy tự diễn theo Player.dance), hết INCENSE_DUR thì đứng lại.
    this.onMessage("incenseGo", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!p || !tr || p.pose === POSE_SIT || p.pose === POSE_INCENSE || tr.incenseSlot < 0) return;
      const now = performance.now();
      const at = INCENSE_SLOTS[tr.incenseSlot];
      if (now - tr.incenseAt > INCENSE_RESERVE_MS) { tr.incenseSlot = -1; return; } // quá hạn giữ chỗ
      if (Math.hypot(tr.x - at.x, tr.z - at.z) > INCENSE_ARRIVE) return; // chưa tới chỗ: vẫn giữ chỗ
      tr.x = at.x; tr.z = at.z;
      p.x = Math.round(at.x * POS_SCALE);
      p.z = Math.round(at.z * POS_SCALE);
      p.pose = POSE_INCENSE;
      tr.incenseAt = -Infinity; // từ giờ chỗ quỳ chỉ còn giữ khi còn đang thắp hương (đi chỗ khác là trống)
      const mark = Date.now();
      p.dance = mark;
      tr.poseAt = now;
      this.clock.setTimeout(() => {
        if (p.pose === POSE_INCENSE && p.dance === mark) p.pose = POSE_STAND;
      }, INCENSE_DUR * 1000);
    });

    // Ném vòng (shared/ringToss.ts): giữ một làn trống cho người đứng gần gian, client tự đi tới rồi ném. Bấm lại (chơi lại)
    // khi đang giữ làn: giữ nguyên làn, lượt mới.
    this.onMessage("tossStart", (client) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      if (!p || !tr || p.pose === POSE_SIT || p.pose === POSE_INCENSE) return;
      if (!world.games.ringToss) { tr.tossLane = -1; tr.toss = null; client.send("tossDenied", MSG_TOSS_CLOSED); return; }
      let nearest = Infinity;
      for (let i = 0; i < TOSS_LANES; i++) { const s = laneSpot(i); nearest = Math.min(nearest, Math.hypot(tr.x - s.x, tr.z - s.z)); }
      if (nearest > TOSS_NEAR + 1) return;
      const now = performance.now();
      if (now - tr.tossAt < 400) return; // bấm dồn
      const taken = this.tossTaken(now, client.sessionId);
      let lane = tr.tossLane >= 0 && !taken.has(tr.tossLane) ? tr.tossLane : -1;
      if (lane < 0) lane = pickLane(taken, tr.z);
      if (lane < 0) { tr.tossLane = -1; tr.toss = null; client.send("tossDenied", MSG_TOSS_FULL); return; }
      const seed = (Math.random() * 0x100000000) >>> 0;
      tr.tossLane = lane;
      tr.tossAt = now;
      tr.toss = { seed, n: 0, score: 0, hits: 0, lastAt: -Infinity };
      client.send("tossLane", { lane, seed } satisfies TossLaneMsg);
    });

    // Một cú ném: client gửi lực + góc, server tính điểm bằng seed của lượt (client đã tự vẽ cùng kết quả).
    this.onMessage("toss", (client, msg: { power?: unknown; aim?: unknown }) => {
      roomStats.msgsIn++;
      const p = this.state.players.get(client.sessionId);
      const tr = this.tracks.get(client.sessionId);
      const g = tr?.toss;
      if (!p || !tr || !g || tr.tossLane < 0 || !msg || !validToss(msg.power, msg.aim)) return;
      const now = performance.now();
      const at = laneSpot(tr.tossLane);
      if (Math.hypot(tr.x - at.x, tr.z - at.z) > TOSS_ARRIVE || now - g.lastAt < TOSS_MIN_GAP_MS) return;
      const r = tossOutcome(g.seed, g.n, msg.power as number, msg.aim as number);
      const points = r.j.kind === "hit" ? r.j.points : 0;
      g.score += points;
      if (points) g.hits++;
      g.n++;
      g.lastAt = now;
      tr.tossAt = now;
      const done = g.n >= 5;
      let top = false;
      if (done) {
        tr.toss = null; // chơi lại thì gửi tossStart (lượt mới, seed mới)
        top = recordToss(tr.userId, p.name, g.score, g.hits);
      }
      client.send("tossRes", { i: g.n - 1, kind: r.j.kind, points, score: g.score, done, top } satisfies TossResMsg);
    });

    // Thôi chơi: nhả làn.
    this.onMessage("tossStop", (client) => {
      roomStats.msgsIn++;
      const tr = this.tracks.get(client.sessionId);
      if (tr) { tr.tossLane = -1; tr.toss = null; }
    });

    // Đo RTT: client gửi timestamp, server trả lại nguyên vẹn.
    this.onMessage("ping", (client, t: number) => {
      roomStats.msgsIn++;
      client.send("pong", { t, s: Date.now() } satisfies PongMsg);
    });
  }

  /**
   * Colyseus gọi trước onJoin. Giá trị trả về (truthy) thành client.auth; ném lỗi → từ chối vào,
   * client nhận ServerError(code, message). Khách được phép thì trả true (falsy sẽ bị coi là thất bại).
   */
  async onAuth(_client: Client, options: { token?: unknown } | undefined): Promise<JoinIdentity | true> {
    const startedAt = Date.now();
    try {
      const id = await authorizeJoin(options?.token, world);
      // Bị khóa (kickUser) trong lúc đang kiểm tra đăng nhập: DB có thể đã đọc trước khi khóa → vẫn từ chối.
      if (id && (kicks.get(id.userId) ?? -Infinity) >= startedAt) throw new JoinRejectedError(MSG_KICKED);
      return id ?? true;
    } catch (e) {
      if (e instanceof JoinRejectedError) {
        throw new ServerError(e.retry ? JOIN_AUTH_UNAVAILABLE : JOIN_AUTH_REJECTED, e.message);
      }
      throw e;
    }
  }

  onJoin(client: Client, options: { name?: string; look?: unknown; x?: unknown; z?: unknown } = {}) {
    // Client vào lại sau khi server khởi động lại có thể gửi vị trí cũ (chỉ nhận nếu hợp lệ).
    const spawn = typeof options.x === "number" && Number.isFinite(options.x) &&
      typeof options.z === "number" && Number.isFinite(options.z)
      ? clampWalk(world.walk, options.x, options.z)
      : randomSpawn();
    const p = new Player();
    const id = isIdentity(client.auth) ? client.auth : null;
    // Người đã đăng nhập: tên theo tài khoản (bỏ qua options.name); khách: tên tự nhập.
    p.name = id
      ? id.name.slice(0, NAME_MAX_LEN)
      : String(options.name ?? "Khách").replace(/\s+/g, " ").trim().slice(0, NAME_MAX_LEN) || "Khách";
    p.x = Math.round(spawn.x * POS_SCALE);
    p.z = Math.round(spawn.z * POS_SCALE);
    // Trang phục: theo tài khoản → bản client gửi (đã lưu ở máy) → ngẫu nhiên (người mới, bot).
    p.look = Object.assign(new Look(), id?.look ?? sanitizeLook(options.look) ?? randomLook());
    this.state.players.set(client.sessionId, p);
    // Sạp theo DB lúc vào phòng (mới hơn catalog trong RAM nếu sạp vừa được nối khi đăng nhập lần đầu).
    p.stall = id?.stallId ?? NO_STALL;
    p.pose = POSE_STAND;
    this.tracks.set(client.sessionId, newTrack(spawn.x, spawn.z, id?.userId ?? null));
    // Cùng tài khoản vào lần nữa (tab/trình duyệt khác): ngắt các phiên cũ, mỗi tài khoản chỉ một nhân vật.
    // Khách (không đăng nhập) không có danh tính nên không gộp được.
    if (id) this.replaceOlderSessions(client.sessionId, id.userId);
    this.state.online = this.state.players.size;
    this.refreshPresence();
    this.initView(client);
    client.send("tossBoard", tossBoard());
  }

  /** Rớt mạng (không chủ động thoát): giữ nhân vật thêm RECONNECT_SECONDS giây để client vào lại. */
  async onDrop(client: Client) {
    // Bị tab mới thay: không giữ chỗ. Trả về luôn thì Colyseus gọi onLeave ngay.
    if (this.replaced.has(client.sessionId)) return;
    const r = this.allowReconnection(client, RECONNECT_SECONDS);
    this.reconnecting.set(client.sessionId, r);
    try { await r; } finally { this.reconnecting.delete(client.sessionId); }
  }

  onReconnect(client: Client) {
    if (!client.view) this.initView(client);
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.tracks.delete(client.sessionId);
    this.replaced.delete(client.sessionId);
    this.visible.delete(client.sessionId);
    for (const set of this.visible.values()) set.delete(client.sessionId);
    this.state.online = this.state.players.size;
    this.refreshPresence();
  }

  onDispose() {
    liveRooms.delete(this);
    this.offCatalog?.();
    this.offSellerOnline?.();
    this.offAuction?.();
    this.offPurchase?.();
    this.offOrderNotice?.();
    this.offDonations?.();
    this.offShout?.();
    this.offRenamed?.();
    this.offUserNotice?.();
    this.offToss?.();
  }

  /**
   * Tiếng thanh toán: gửi "purchase" cho người cách mép trước quầy sạp ≤ PURCHASE_SOUND_RADIUS, trừ chính người mua
   * (máy người mua tự phát khi đặt hàng thành công). Sạp không có trong catalog thì bỏ qua.
   */
  private purchaseSound(p: Purchase) {
    const slot = stallSlots.get(p.stallId);
    if (slot === undefined) return;
    const at = counterFrontMid(slot);
    const msg: PurchaseMsg = { stall: p.stallId };
    for (const c of this.clients) {
      const tr = this.tracks.get(c.sessionId);
      if (!tr || tr.userId === p.buyerId) continue;
      if (Math.hypot(tr.x - at.x, tr.z - at.z) <= PURCHASE_SOUND_RADIUS) c.send("purchase", msg);
    }
  }

  /** Đơn mới / người mua báo đã chuyển khoản: gửi "order" cho (các phiên của) chủ sạp đang ở trong chợ → popup. */
  private toStallOwner(m: OrderNoticeMsg) {
    const owner = world.stallOwners.get(m.stallId)?.userId;
    if (!owner) return;
    for (const c of this.clients) {
      if (this.tracks.get(c.sessionId)?.userId === owner) c.send("order", m);
    }
  }

  /** Gửi cho những người đang nhìn thấy `sessionId` (theo AOI), không gửi lại cho chính họ. */
  private toWatchers(sessionId: string, type: string, msg: unknown) {
    for (const c of this.clients) {
      if (c.sessionId !== sessionId && this.visible.get(c.sessionId)?.has(sessionId)) c.send(type, msg);
    }
  }

  // ---------- Người bán ----------

  /** Đặt vị trí do server quyết định (ghế / chỗ đứng dậy) và báo client kèm tư thế. */
  private teleport(sessionId: string, p: Player, tr: Track, x: number, z: number, pose: number) {
    tr.x = x; tr.z = z; tr.t = performance.now(); // mốc mới cho kiểm tra tốc độ
    p.x = Math.round(x * POS_SCALE);
    p.z = Math.round(z * POS_SCALE);
    p.pose = pose;
    const msg: CorrectMsg = { x, z, pose };
    this.clients.getById(sessionId)?.send("correct", msg);
  }

  /** Đứng dậy ở mép lối đi trước ghế (trong BOUNDS). Người gọi tự refreshPresence. */
  private standUp(sessionId: string, p: Player, tr: Track) {
    const pos = standPosition(Math.max(tr.seatSlot, 0), world.bounds);
    tr.seatSlot = -1;
    this.teleport(sessionId, p, tr, pos.x, pos.z, POSE_STAND);
  }

  /**
   * Làn ném vòng đang có người (trừ `except`): vừa bấm và đang đi tới (chưa quá TOSS_RESERVE_MS), hoặc đang đứng ở làn.
   * Người đã đi chỗ khác thì nhả làn của họ.
   */
  private tossTaken(now: number, except: string): Set<number> {
    const taken = new Set<number>();
    for (const [sid, tr] of this.tracks) {
      if (tr.tossLane < 0 || sid === except) continue;
      const s = laneSpot(tr.tossLane);
      if (now - tr.tossAt <= TOSS_RESERVE_MS || Math.hypot(tr.x - s.x, tr.z - s.z) <= TOSS_ARRIVE) taken.add(tr.tossLane);
      else { tr.tossLane = -1; tr.toss = null; }
    }
    return taken;
  }

  /** Chỗ quỳ đang có người: đang thắp hương, hoặc vừa bấm và đang đi tới (chưa quá INCENSE_RESERVE_MS). */
  private incenseTaken(now: number): Set<number> {
    const taken = new Set<number>();
    for (const [sid, tr] of this.tracks) {
      if (tr.incenseSlot < 0) continue;
      const p = this.state.players.get(sid);
      if (p?.pose === POSE_INCENSE || now - tr.incenseAt <= INCENSE_RESERVE_MS) taken.add(tr.incenseSlot);
      else tr.incenseSlot = -1;
    }
    return taken;
  }

  private refreshPresence() {
    applyPresence(this.state.presence, computePresence(this.state.players.values(), world.sellerHeartbeats.online(world.stallOwners)));
  }

  /**
   * Catalog đổi: đặt lại sạp của mọi người đã đăng nhập theo chủ sạp mới nhất, ngay tại chỗ (không ngắt kết nối).
   * Người không còn sạp mà đang ngồi thì đứng dậy; người vừa được gán sạp thì có sạp luôn.
   */
  private syncSellers() {
    for (const [sid, tr] of this.tracks) {
      if (!tr.userId) continue;
      const p = this.state.players.get(sid);
      if (!p) continue;
      const next = ownedStall(tr.userId, world.stallOwners);
      // Cùng sạp nhưng admin đã chuyển sạp sang ô khác khi đang ngồi → đứng dậy (ghế cũ không còn là của mình).
      if (next === p.stall && p.pose === POSE_SIT && world.stallOwners.get(next)?.slot !== tr.seatSlot) {
        this.standUp(sid, p, tr);
        continue;
      }
      if (next === p.stall) continue;
      if (p.pose === POSE_SIT) this.standUp(sid, p, tr);
      p.stall = next;
    }
    this.refreshPresence();
  }

  /**
   * Catalog đổi số hàng (gỡ sạp cuối → dãy ngắn lại): ai đang đứng ngoài vùng đi mới được đưa về mép gần nhất
   * và nhận `correct` (giữ tư thế). Người đang ngồi ghế (ngoài vùng đi theo thiết kế) không bị đụng tới:
   * sạp của họ còn thì hàng của sạp vẫn nằm trong dãy; sạp bị gỡ thì syncSellers đã cho đứng dậy trước đó.
   */
  private clampToBounds() {
    for (const [sid, tr] of this.tracks) {
      const p = this.state.players.get(sid);
      if (!p || p.pose === POSE_SIT) continue;
      const { x, z } = clampWalk(world.walk, tr.x, tr.z);
      if (x !== tr.x || z !== tr.z) this.teleport(sid, p, tr, x, z, p.pose);
    }
  }

  /** Đổi tên mọi nhân vật của tài khoản userId đang trong phòng (thường chỉ một). */
  rename(userId: string, name: string) {
    const n = name.slice(0, NAME_MAX_LEN);
    for (const [sid, tr] of this.tracks) {
      if (tr.userId !== userId) continue;
      const p = this.state.players.get(sid);
      if (p && p.name !== n) p.name = n;
    }
  }

  /** Ngắt mọi phiên của userId (bị khóa): đang kết nối → đóng với JOIN_AUTH_REJECTED; đang chờ kết nối lại → hủy chỗ. */
  kickUser(userId: string): number {
    let n = 0;
    for (const [sid, tr] of this.tracks) {
      if (tr.userId !== userId) continue;
      n++;
      this.replaced.add(sid); // không giữ chỗ kết nối lại
      const c = this.clients.getById(sid);
      if (c) c.leave(JOIN_AUTH_REJECTED, MSG_KICKED);
      else this.reconnecting.get(sid)?.reject(false);
    }
    return n;
  }

  /** Ngắt các phiên khác của cùng user: đang kết nối → đóng với JOIN_REPLACED; đang chờ kết nối lại → hủy chỗ. */
  private replaceOlderSessions(sessionId: string, userId: string) {
    for (const [sid, tr] of this.tracks) {
      if (sid === sessionId || tr.userId !== userId) continue;
      this.replaced.add(sid);
      const c = this.clients.getById(sid);
      if (c) c.leave(JOIN_REPLACED);
      else this.reconnecting.get(sid)?.reject(false); // như khi hết giờ chờ: Colyseus gọi onLeave
    }
  }

  // ---------- Bot dạo chợ ----------

  /**
   * Mỗi nhịp: thêm / bớt bot cho khớp cài đặt (world.bots), rồi cho từng bot bước một bước (server/bots.ts).
   * Room chỉ tồn tại khi có người trong chợ, nên chợ vắng thì bot cũng không tốn gì.
   * Số "online" trong chợ tính cả bot (trông như người thật); số liệu ở trang admin (ccu) chỉ đếm kết nối thật.
   */
  private botTick() {
    const now = performance.now();
    const dt = Math.min((now - this.botAt) / 1000, 0.5);
    this.botAt = now;
    // Chợ đã đủ người thật thì bot rút (crowd.botsPaused), vắng lại thì quay lại.
    const want = world.bots.enabled && !crowd.botsPaused ? world.bots.count : 0;
    if (want === this.bots.size && !want) return;
    const w: BotWorld = { bounds: world.bounds, walk: world.walk, rows: world.rows, slots: [...stallSlots.values()] };
    let changed = false;
    for (const id of [...this.bots.keys()].slice(want).reverse()) { this.removeBot(id); changed = true; }
    if (this.bots.size < want) {
      const used = new Set([...this.bots.keys()].map((id) => this.state.players.get(id)?.name ?? ""));
      for (let n = Math.min(want - this.bots.size, BOT_SPAWN_PER_TICK); n > 0; n--) {
        const b = newBot(w, Math.random);
        const id = `bot-${++this.botSeq}`;
        const p = new Player();
        p.name = botName(used, Math.random);
        used.add(p.name);
        p.look = Object.assign(new Look(), randomLook());
        p.stall = NO_STALL;
        p.pose = POSE_STAND;
        p.x = Math.round(b.x * POS_SCALE);
        p.z = Math.round(b.z * POS_SCALE);
        this.bots.set(id, b);
        this.tracks.set(id, newTrack(b.x, b.z, null));
        this.state.players.set(id, p);
        changed = true;
      }
    }
    for (const [id, b] of this.bots) {
      stepBot(b, w, dt, Math.random);
      const tr = this.tracks.get(id), p = this.state.players.get(id);
      if (!tr || !p) continue;
      tr.x = b.x; tr.z = b.z; tr.t = now;
      const x = Math.round(b.x * POS_SCALE), z = Math.round(b.z * POS_SCALE);
      if (p.x !== x) p.x = x;
      if (p.z !== z) p.z = z;
    }
    if (changed) this.state.online = this.state.players.size;
  }

  private removeBot(id: string) {
    this.bots.delete(id);
    this.state.players.delete(id);
    this.tracks.delete(id);
    for (const set of this.visible.values()) set.delete(id);
  }

  // ---------- AOI ----------

  private initView(client: Client) {
    const me = this.state.players.get(client.sessionId);
    if (!me) return;
    client.view = new StateView();
    client.view.add(me); // luôn thấy chính mình
    this.visible.set(client.sessionId, new Set());
    this.aoiFor(client); // thấy ngay người xung quanh, không chờ tick
  }

  private aoiTick() {
    crowd.update(this.clients.length);
    roomStats.crowded = crowd.crowded;
    roomStats.botsPaused = crowd.botsPaused;
    roomStats.aoiMax = crowd.aoiMax(aoiSettings.max);
    let total = 0;
    for (const c of this.clients) total += this.aoiFor(c);
    roomStats.aoiVisibleAvg = this.clients.length ? total / this.clients.length : 0;
  }

  /**
   * Chọn những người client này được nhìn thấy, theo aoiSettings (admin đổi được lúc chạy).
   * Tắt AOI: thấy tất cả mọi người.
   * Bật AOI: tối đa `max` người gần nhất, có trễ (hysteresis) để không nhấp nháy ở ranh giới:
   *  - người mới: chỉ vào khi gần hơn `radius`;
   *  - người đang thấy: giữ đến `radius + AOI_HYSTERESIS` và được "cộng điểm" AOI_HYSTERESIS khi xếp hạng.
   * Trả về số người đang thấy.
   */
  private aoiFor(c: Client): number {
    const me = this.tracks.get(c.sessionId);
    const vis = this.visible.get(c.sessionId);
    if (!me || !vis || !c.view) return 0;
    const { enabled, radius } = aoiSettings;
    const max = crowd.aoiMax(aoiSettings.max); // chợ đông: tự giảm
    const enter = radius, exit = radius + AOI_HYSTERESIS;
    const cands: { id: string; score: number }[] = [];
    for (const [id, o] of this.tracks) {
      if (id === c.sessionId) continue;
      if (!enabled) { cands.push({ id, score: 0 }); continue; }
      const d = Math.hypot(o.x - me.x, o.z - me.z);
      const seen = vis.has(id);
      if (d <= (seen ? exit : enter)) cands.push({ id, score: seen ? d - AOI_HYSTERESIS : d });
    }
    if (enabled && cands.length > max) cands.sort((a, b) => a.score - b.score).length = max;
    const next = new Set(cands.map((x) => x.id));

    for (const id of vis) {
      if (next.has(id)) continue;
      const p = this.state.players.get(id);
      if (p) c.view.remove(p);
      vis.delete(id);
    }
    for (const id of next) {
      if (vis.has(id)) continue;
      const p = this.state.players.get(id);
      if (p) { c.view.add(p); vis.add(id); }
    }
    return vis.size;
  }
}
