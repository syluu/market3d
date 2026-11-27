import { defineServer, defineRoom, matchMaker } from "colyseus";
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { MarketRoom, roomStats } from "./MarketRoom.ts";
import { adminRoutes } from "./admin.ts";
import { ROOM_NAME, SERVER_PORT } from "../shared/config.ts";

/** Render (và đa số PaaS) truyền cổng qua biến môi trường PORT. */
const port = Number(process.env.PORT ?? SERVER_PORT);
const clientDist = fileURLToPath(new URL("../client/dist", import.meta.url));
const startedAt = Date.now();

async function ccu() {
  const rooms = await matchMaker.query({ name: ROOM_NAME });
  return rooms.reduce((s, r) => s + r.clients, 0);
}

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(MarketRoom),
  },
  express: (app) => {
    // Health check cho Render (và cho dịch vụ ping giữ server thức nếu muốn).
    app.get("/healthz", async (_req, res) => {
      res.json({ ok: true, ccu: await ccu(), uptimeS: Math.round((Date.now() - startedAt) / 1000) });
    });
    // Trang admin: bật/tắt AOI lúc đang chạy (cần biến môi trường ADMIN_TOKEN).
    adminRoutes(app);
    // Phục vụ client đã build (npm run build) → client và WebSocket chung một domain.
    if (existsSync(clientDist)) {
      app.use(express.static(clientDist, {
        index: "index.html",
        setHeaders: (res, path) => {
          // File trong /assets có hash trong tên → cache lâu dài, đỡ tốn băng thông khi người quay lại.
          if (path.includes("/assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        },
      }));
    }
  },
});

await server.listen(port);
console.log(`[server] Chợ 3D đang chạy trên cổng ${port} (room "${ROOM_NAME}")` +
  (existsSync(clientDist) ? " — phục vụ client từ client/dist" : " — chưa build client (dev: dùng Vite)"));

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

  const n = await ccu();
  const mem = process.memoryUsage();
  const secs = elapsedMs / 1000;

  if (n > 0 || roomStats.msgsIn > 0) {
    console.log(
      `[stats] CCU=${String(n).padStart(3)} | CPU=${cpuPct.toFixed(1).padStart(5)}% | ` +
      `event-loop p99=${(loop.percentile(99) / 1e6).toFixed(1)}ms max=${(loop.max / 1e6).toFixed(1)}ms | ` +
      `RSS=${(mem.rss / 1048576).toFixed(0)}MB | msg vào=${(roomStats.msgsIn / secs).toFixed(0)}/s | ` +
      `AOI thấy TB=${roomStats.aoiVisibleAvg.toFixed(1)} người | sửa vị trí=${roomStats.corrections} | chat=${roomStats.chats}`,
    );
  }
  roomStats.msgsIn = 0;
  roomStats.corrections = 0;
  roomStats.chats = 0;
  loop.reset();
}, INTERVAL).unref();
