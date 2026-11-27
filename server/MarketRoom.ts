import { Room, type Client } from "colyseus";
import { Look, MarketState, Player } from "./schema.ts";
import {
  BOUNDS, CHAT_MAX_LEN, CHAT_RADIUS, MAX_CLIENTS, MAX_SPEED, POS_SCALE,
  TICK_HZ, clamp, randomLook, randomSpawn, sanitizeLook, type MoveMsg,
} from "../shared/config.ts";

/** Bộ đếm dùng cho log hiệu năng ở server/index.ts */
export const roomStats = { msgsIn: 0, corrections: 0, chats: 0 };

interface Track { x: number; z: number; t: number }

export class MarketRoom extends Room<{ state: MarketState }> {
  maxClients = MAX_CLIENTS;
  /** Rate limit có sẵn từ Colyseus 0.17: client gửi quá nhiều sẽ bị ngắt. */
  maxMessagesPerSecond = 60;
  state = new MarketState();

  /** Vị trí chính xác (mét, float) + thời điểm nhận gần nhất để kiểm tra tốc độ. */
  private tracks = new Map<string, Track>();

  onCreate() {
    this.setPatchRate(1000 / TICK_HZ);

    this.onMessage("move", (client, msg: MoveMsg) => {
      roomStats.msgsIn++;
      if (!msg || !Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return;
      const tr = this.tracks.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!tr || !p) return;

      const now = performance.now();
      // Dung sai: tối thiểu 1 tick để không phạt gói tin đến dồn do jitter.
      const dt = Math.max(now - tr.t, 1000 / TICK_HZ) / 1000;
      const maxDist = MAX_SPEED * dt + 0.25;

      let nx = clamp(msg.x, BOUNDS.minX, BOUNDS.maxX);
      let nz = clamp(msg.z, BOUNDS.minZ, BOUNDS.maxZ);
      const dx = nx - tr.x, dz = nz - tr.z;
      const dist = Math.hypot(dx, dz);
      let corrected = nx !== msg.x || nz !== msg.z;
      if (dist > maxDist) {
        // Đi quá nhanh (hack/teleport/lag spike): chỉ cho đi tối đa maxDist rồi báo client.
        nx = tr.x + (dx / dist) * maxDist;
        nz = tr.z + (dz / dist) * maxDist;
        corrected = true;
      }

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

    // Đo RTT: client gửi timestamp, server trả lại nguyên vẹn.
    this.onMessage("ping", (client, t: number) => {
      roomStats.msgsIn++;
      client.send("pong", t);
    });
  }

  onJoin(client: Client, options: { name?: string; look?: unknown } = {}) {
    const spawn = randomSpawn();
    const p = new Player();
    p.name = String(options.name ?? "Khách").replace(/\s+/g, " ").trim().slice(0, 24) || "Khách";
    p.x = Math.round(spawn.x * POS_SCALE);
    p.z = Math.round(spawn.z * POS_SCALE);
    // Người cũ gửi trang phục đã lưu; người mới (hoặc bot) nhận trang phục ngẫu nhiên.
    p.look = Object.assign(new Look(), sanitizeLook(options.look) ?? randomLook());
    this.state.players.set(client.sessionId, p);
    this.tracks.set(client.sessionId, { x: spawn.x, z: spawn.z, t: performance.now() });
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.tracks.delete(client.sessionId);
  }
}
