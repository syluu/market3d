/**
 * Load test: N bot vào chợ, đi dạo như người thật, đo độ mượt phía mạng.
 *
 *   npm run bots                                  # 100 bot, 60 giây, localhost
 *   npm run bots -- --count 150 --duration 120
 *   npm run bots -- --url ws://IP-SERVER:2567 --count 100
 *
 * Bot vào chợ như khách (không token). Server đã cấu hình Supabase thì phải chạy với ALLOW_GUESTS=1,
 * nếu không mọi bot bị từ chối "Cần đăng nhập Google để vào chợ". Không đặt ALLOW_GUESTS trên Render.
 *
 * Đo:
 *  - RTT (ping → pong) p50/p95/p99
 *  - Tần số patch state mỗi bot nhận được và khoảng cách giữa hai patch (p95, max)
 *    → patch đến đều = người khác di chuyển mượt; khoảng cách lớn = giật.
 *  - Băng thông vào/ra mỗi bot và tổng.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  BOUNDS, POS_SCALE, ROOM_NAME, SEND_HZ, SERVER_PORT, STALLS_PER_SIDE, TICK_HZ, WALK_SPEED, clamp,
} from "../shared/config.ts";
import { slotPosition } from "../shared/catalog.ts";

const { values: args } = parseArgs({
  options: {
    count: { type: "string", default: "100" },
    duration: { type: "string", default: "60" },
    url: { type: "string", default: `ws://localhost:${SERVER_PORT}` },
    ramp: { type: "string", default: "40" }, // ms giữa hai lần bot vào
    chat: { type: "string", default: "0.01" }, // xác suất chat mỗi giây
  },
});
const COUNT = Number(args.count);
const DURATION_S = Number(args.duration);
const RAMP_MS = Number(args.ramp);
const CHAT_P = Number(args.chat);

// ---- Đếm byte: bọc WebSocket toàn cục TRƯỚC khi nạp SDK ----
const net = { bytesIn: 0, bytesOut: 0 };
const NativeWS = globalThis.WebSocket;
function byteLen(d: unknown): number {
  if (typeof d === "string") return Buffer.byteLength(d);
  if (d instanceof ArrayBuffer) return d.byteLength;
  if (ArrayBuffer.isView(d)) return d.byteLength;
  if (d && typeof (d as Blob).size === "number") return (d as Blob).size;
  return 0;
}
class CountingWS extends NativeWS {
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);
    this.addEventListener("message", (e) => { net.bytesIn += byteLen(e.data); });
  }
  send(data: Parameters<WebSocket["send"]>[0]) {
    net.bytesOut += byteLen(data);
    super.send(data);
  }
}
(globalThis as any).WebSocket = CountingWS;
const { Client, Callbacks } = await import("@colyseus/sdk");

// ---- Thống kê ----
function pct(sorted: number[], p: number) {
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
const sortNum = (a: number[]) => [...a].sort((x, y) => x - y);
const fmt = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "-");

interface Window {
  rtt: number[];
  patchGaps: number[];
  patches: number;
}
const win: Window = { rtt: [], patchGaps: [], patches: 0 };
const all = { rtt: [] as number[], patchGaps: [] as number[], patches: 0 };
let joinFail = 0, disconnects = 0, corrections = 0;

// ---- Bot ----
const MSG_SAMPLES = ["Còn hàng không shop?", "Giá bao nhiêu vậy?", "Ghé xem hàng nha!", "Bớt chút được không?", "Máy còn bảo hành không?"];

class Bot {
  room: any;
  x = 0; z = 0;
  tx = 0; tz = 0;
  waitUntil = 0;
  lastSentX = NaN; lastSentZ = NaN;
  lastPatch = 0;
  alive = false;

  constructor(public id: number) {}

  async join(client: InstanceType<typeof Client>) {
    this.room = await client.joinOrCreate(ROOM_NAME, { name: `Bot ${this.id}` });
    this.alive = true;
    const cb: any = Callbacks.get(this.room);
    // Lấy điểm xuất hiện do server cấp.
    await new Promise<void>((resolve) => {
      cb.onAdd("players", (p: any, key: string) => {
        if (key === this.room.sessionId) {
          this.x = p.x / POS_SCALE; this.z = p.z / POS_SCALE;
          this.pickTarget();
          resolve();
        }
      });
    });
    this.room.onStateChange(() => {
      const now = performance.now();
      if (this.lastPatch) {
        const gap = now - this.lastPatch;
        win.patchGaps.push(gap); all.patchGaps.push(gap);
      }
      this.lastPatch = now;
      win.patches++; all.patches++;
    });
    this.room.onMessage("pong", (m: { t: number }) => {
      const rtt = performance.now() - m.t;
      win.rtt.push(rtt); all.rtt.push(rtt);
    });
    this.room.onMessage("correct", (m: { x: number; z: number }) => {
      corrections++;
      this.x = m.x; this.z = m.z;
    });
    this.room.onMessage("chat", () => {});
    this.room.onLeave(() => { if (this.alive) disconnects++; this.alive = false; });
  }

  pickTarget() {
    // 60% đi tới trước một sạp, 40% đi lang thang trên lối đi.
    if (Math.random() < 0.6) {
      const s = slotPosition(Math.floor(Math.random() * STALLS_PER_SIDE * 2));
      this.tx = s.side * (BOUNDS.maxX - 0.6);
      this.tz = s.z + (Math.random() - 0.5) * 2;
    } else {
      this.tx = BOUNDS.minX + Math.random() * (BOUNDS.maxX - BOUNDS.minX);
      this.tz = BOUNDS.minZ + Math.random() * (BOUNDS.maxZ - BOUNDS.minZ);
    }
  }

  step(dt: number, now: number) {
    if (!this.alive) return;
    if (now >= this.waitUntil) {
      const dx = this.tx - this.x, dz = this.tz - this.z;
      const d = Math.hypot(dx, dz);
      const stepLen = WALK_SPEED * dt;
      if (d <= stepLen) {
        this.x = this.tx; this.z = this.tz;
        // Dừng lại xem hàng 1–5 giây.
        this.waitUntil = now + 1000 + Math.random() * 4000;
        this.pickTarget();
      } else {
        this.x = clamp(this.x + (dx / d) * stepLen, BOUNDS.minX, BOUNDS.maxX);
        this.z = clamp(this.z + (dz / d) * stepLen, BOUNDS.minZ, BOUNDS.maxZ);
      }
    }
    if (this.x !== this.lastSentX || this.z !== this.lastSentZ) {
      this.room.send("move", { x: this.x, z: this.z });
      this.lastSentX = this.x; this.lastSentZ = this.z;
    }
  }
}

// ---- Chạy ----
console.log(`[bots] ${COUNT} bot → ${args.url} trong ${DURATION_S}s (vào cách nhau ${RAMP_MS}ms)`);
const client = new Client(args.url!);
const bots: Bot[] = [];
const t0 = performance.now();

for (let i = 0; i < COUNT; i++) {
  const b = new Bot(i + 1);
  bots.push(b);
  b.join(client).catch((e) => { joinFail++; console.error(`[bots] bot ${b.id} không vào được:`, e?.message ?? e); });
  await new Promise((r) => setTimeout(r, RAMP_MS));
}
const rampDone = performance.now();
console.log(`[bots] Đã gửi yêu cầu vào cho ${COUNT} bot sau ${((rampDone - t0) / 1000).toFixed(1)}s`);

// Một vòng lặp chung cho mọi bot (nhẹ hơn 100 setInterval riêng).
let lastStep = performance.now();
const stepTimer = setInterval(() => {
  const now = performance.now();
  const dt = (now - lastStep) / 1000;
  lastStep = now;
  for (const b of bots) b.step(dt, now);
}, 1000 / SEND_HZ);

const pingTimer = setInterval(() => {
  const now = performance.now();
  for (const b of bots) if (b.alive) b.room.send("ping", now);
  if (CHAT_P > 0) {
    for (const b of bots) {
      if (b.alive && Math.random() < CHAT_P * 2) b.room.send("chat", MSG_SAMPLES[Math.floor(Math.random() * MSG_SAMPLES.length)]);
    }
  }
}, 2000);

const REPORT_MS = 5000;
let lastNet = { ...net };
let lastReport = performance.now();
const history: any[] = [];
const expectedGap = 1000 / TICK_HZ;

const reportTimer = setInterval(() => {
  const now = performance.now();
  const secs = (now - lastReport) / 1000;
  const alive = bots.filter((b) => b.alive).length;
  const rtt = sortNum(win.rtt);
  const gaps = sortNum(win.patchGaps);
  const inKBs = (net.bytesIn - lastNet.bytesIn) / 1024 / secs;
  const outKBs = (net.bytesOut - lastNet.bytesOut) / 1024 / secs;
  const row = {
    t: Math.round((now - t0) / 1000),
    bots: alive,
    rttP50: pct(rtt, 50), rttP95: pct(rtt, 95), rttP99: pct(rtt, 99),
    patchHzPerBot: alive ? win.patches / alive / secs : 0,
    gapP95: pct(gaps, 95), gapMax: gaps.at(-1) ?? NaN,
    inKBsPerBot: alive ? inKBs / alive : 0,
    outKBsPerBot: alive ? outKBs / alive : 0,
    totalInMbps: (inKBs * 1024 * 8) / 1e6,
    visiblePerBot: alive ? bots.reduce((n, b) => n + (b.alive ? (b.room.state.players?.size ?? 1) - 1 : 0), 0) / alive : 0,
  };
  history.push(row);
  console.log(
    `[${String(row.t).padStart(3)}s] bot=${String(alive).padStart(3)} | RTT p50/p95/p99=${fmt(row.rttP50)}/${fmt(row.rttP95)}/${fmt(row.rttP99)}ms | ` +
    `patch=${fmt(row.patchHzPerBot)}Hz khoảng-cách p95=${fmt(row.gapP95, 0)}ms max=${fmt(row.gapMax, 0)}ms | ` +
    `thấy=${fmt(row.visiblePerBot, 0)} người | vào=${fmt(row.inKBsPerBot, 2)}KB/s/bot ra=${fmt(row.outKBsPerBot, 2)}KB/s/bot | server→bots tổng=${fmt(row.totalInMbps, 2)}Mbps`,
  );
  win.rtt = []; win.patchGaps = []; win.patches = 0;
  lastNet = { ...net };
  lastReport = now;
}, REPORT_MS);

setTimeout(async () => {
  clearInterval(stepTimer); clearInterval(pingTimer); clearInterval(reportTimer);
  const rtt = sortNum(all.rtt);
  const gaps = sortNum(all.patchGaps);
  const steady = history.filter((h) => h.t * 1000 > rampDone - t0 + 2000);
  const avg = (k: string) => steady.length ? steady.reduce((s, h) => s + h[k], 0) / steady.length : NaN;

  const summary = {
    date: new Date().toISOString(),
    url: args.url, bots: COUNT, durationS: DURATION_S, tickHz: TICK_HZ,
    joinFail, disconnects, corrections,
    rtt: { p50: pct(rtt, 50), p95: pct(rtt, 95), p99: pct(rtt, 99), max: rtt.at(-1) },
    patchGap: { expected: expectedGap, p50: pct(gaps, 50), p95: pct(gaps, 95), p99: pct(gaps, 99), max: gaps.at(-1) },
    steadyState: {
      patchHzPerBot: avg("patchHzPerBot"),
      inKBsPerBot: avg("inKBsPerBot"),
      outKBsPerBot: avg("outKBsPerBot"),
      totalServerOutMbps: avg("totalInMbps"),
      visiblePerBot: avg("visiblePerBot"),
    },
    history,
  };

  const checks = [
    { name: "Tất cả bot vào được", ok: joinFail === 0, v: `${COUNT - joinFail}/${COUNT}` },
    { name: "Không bị rớt kết nối", ok: disconnects === 0, v: String(disconnects) },
    { name: "RTT p95 < 100 ms", ok: summary.rtt.p95 < 100, v: `${fmt(summary.rtt.p95)} ms` },
    { name: `Patch đều: p95 khoảng cách < ${Math.round(expectedGap * 2)} ms`, ok: summary.patchGap.p95 < expectedGap * 2, v: `${fmt(summary.patchGap.p95, 0)} ms` },
    { name: `Tần số patch ≈ ${TICK_HZ} Hz`, ok: summary.steadyState.patchHzPerBot > TICK_HZ * 0.85, v: `${fmt(summary.steadyState.patchHzPerBot)} Hz` },
    { name: "Băng thông vào < 50 KB/s mỗi người", ok: summary.steadyState.inKBsPerBot < 50, v: `${fmt(summary.steadyState.inKBsPerBot, 2)} KB/s` },
  ];

  console.log("\n================ KẾT QUẢ ================");
  for (const c of checks) console.log(`${c.ok ? "✅" : "❌"} ${c.name.padEnd(42)} ${c.v}`);
  console.log(`   Tổng băng thông server → ${COUNT} người: ${fmt(summary.steadyState.totalServerOutMbps, 2)} Mbps`);
  console.log(`   Mỗi bot nhìn thấy trung bình (AOI): ${fmt(summary.steadyState.visiblePerBot, 1)} người`);
  console.log(`   Lần server sửa vị trí: ${corrections}`);

  const file = new URL(`./results/loadtest-${COUNT}bots-${Date.now()}.json`, import.meta.url);
  writeFileSync(file, JSON.stringify({ ...summary, checks }, null, 2));
  console.log(`   Chi tiết: ${file.pathname}`);

  for (const b of bots) if (b.alive) { b.alive = false; await b.room.leave().catch(() => {}); }
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}, DURATION_S * 1000);
