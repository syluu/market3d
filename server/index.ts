import { defineServer, defineRoom, matchMaker } from "colyseus";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { MarketRoom, roomStats } from "./MarketRoom.ts";
import { ROOM_NAME, SERVER_PORT } from "../shared/config.ts";

const port = Number(process.env.PORT ?? SERVER_PORT);

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(MarketRoom),
  },
});

await server.listen(port);
console.log(`[server] Chợ 3D đang chạy: ws://localhost:${port}  (room "${ROOM_NAME}")`);

// ---- Log hiệu năng mỗi 5 giây ----
const INTERVAL = 5000;
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
let lastCpu = process.cpuUsage();
let lastT = performance.now();

setInterval(async () => {
  const now = performance.now();
  const cpu = process.cpuUsage(lastCpu);
  const elapsedMs = now - lastT;
  const cpuPct = ((cpu.user + cpu.system) / 1000 / elapsedMs) * 100;
  lastCpu = process.cpuUsage();
  lastT = now;

  const rooms = await matchMaker.query({ name: ROOM_NAME });
  const ccu = rooms.reduce((s, r) => s + r.clients, 0);
  const mem = process.memoryUsage();
  const secs = elapsedMs / 1000;

  if (ccu > 0 || roomStats.msgsIn > 0) {
    console.log(
      `[stats] CCU=${String(ccu).padStart(3)} | CPU=${cpuPct.toFixed(1).padStart(5)}% | ` +
      `event-loop p99=${(loop.percentile(99) / 1e6).toFixed(1)}ms max=${(loop.max / 1e6).toFixed(1)}ms | ` +
      `RSS=${(mem.rss / 1048576).toFixed(0)}MB | msg vào=${(roomStats.msgsIn / secs).toFixed(0)}/s | ` +
      `sửa vị trí=${roomStats.corrections} | chat=${roomStats.chats}`,
    );
  }
  roomStats.msgsIn = 0;
  roomStats.corrections = 0;
  roomStats.chats = 0;
  loop.reset();
}, INTERVAL).unref();
