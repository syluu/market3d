import "./loadEnv.ts"; // phải đứng đầu: nạp .env.local trước khi module khác đọc process.env
import { rentRoutes } from "./api/rent.ts";
import { defineServer, defineRoom, matchMaker } from "colyseus";
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { initRingToss } from "./ringToss.ts";
import { tarotApiRoutes } from "./tarot.ts";
import { MarketRoom, roomStats } from "./MarketRoom.ts";
import { ROOM_NAME, SERVER_PORT } from "../shared/config.ts";
import { env, imageBaseUrl } from "./env.ts";
import { connect, migrate } from "./db/index.ts";
import { CatalogStore, loadCatalogAndOwners } from "./catalog.ts";
import { Auth, keycloakJwks, remoteJwks } from "./auth.ts";
import { googleAuthRoutes } from "./googleAuth.ts";
import { SESSION_ISSUER, sessionKeyGetter } from "./sessionToken.ts";
import { publicRoutes, apiFallbacks } from "./api/public.ts";
import { adminApiRoutes } from "./api/admin.ts";
import { orderApiRoutes } from "./api/orders.ts";
import { SupabaseImageStore, type ImageStore } from "./imageStore.ts";
import { S3ImageStore, s3ImageBaseUrl } from "./s3ImageStore.ts";
import { sellerApiRoutes } from "./api/seller.ts";
import { startOrphanCleanup } from "./seller/cleanup.ts";
import { catalogChanged, donationsChanged, onAuctionChanged, onShout, orderNotice, purchased, renamed, setRows, setStallOwners, setStallSlots, shout, world } from "./world.ts";
import type { StallOwner } from "./world.ts";
import { AuctionHub } from "./auctions/hub.ts";
import { AuctionStream } from "./auctions/stream.ts";
import { auctionApiRoutes } from "./api/auctions.ts";
import { donationApiRoutes } from "./api/donations.ts";
import { EMPTY_BOARD } from "../shared/donations.ts";
import { EMPTY_AUCTION } from "../shared/auction.ts";

/** Render (và đa số PaaS) truyền cổng qua biến môi trường PORT. */
const port = Number(process.env.PORT ?? SERVER_PORT);
const clientDist = fileURLToPath(new URL("../client/dist", import.meta.url));
const startedAt = Date.now();

async function ccu() {
  const rooms = await matchMaker.query({ name: ROOM_NAME });
  return rooms.reduce((s, r) => s + r.clients, 0);
}

const sql = env.databaseUrl ? connect(env.databaseUrl) : null;
if (!sql) console.warn("[db] Chưa đặt DATABASE_URL → chợ chạy không có sạp (tất cả ô 'Cho thuê')");
const IMG_BASE = env.s3 ? s3ImageBaseUrl(env.s3.publicUrl) : imageBaseUrl(env.supabaseUrl);
// Migration chạy trong loader cho tới khi thành công một lần; CatalogStore tự thử lại mỗi 30s nếu lỗi.
let migrated = false;
/** Chủ sạp của lần nạp gần nhất; áp vào world trong onChange (cùng lúc với catalog). */
let loadedOwners = new Map<number, StallOwner>();
const loader = sql
  ? async () => {
      if (!migrated) {
        const applied = await migrate(sql);
        if (applied.length) console.log(`[db] Đã chạy migration: ${applied.join(", ")}`);
        migrated = true;
        // Bảng điểm ném vòng: lỗi thì chợ vẫn chạy (bảng trống, lượt mới vẫn ghi).
        await initRingToss(sql).catch((e: Error) => console.warn(`[ringToss] chưa nạp được bảng điểm: ${e.message}`));
      }
      const r = await loadCatalogAndOwners(sql, IMG_BASE);
      loadedOwners = r.owners;
      world.bots = r.bots; // cài đặt bot (riêng tư, không nằm trong catalog): room đọc ở nhịp bot kế tiếp
      world.games = r.catalog.settings.games; // trò chơi đang bật: room chặn tossStart khi ném vòng tắt
      return r.catalog;
    }
  : null;
const catalog = new CatalogStore(loader);
let lastEtag = catalog.current.etag;
// Chỉ báo room khi nội dung thật sự đổi (reload sau lỗi hoặc sau khi admin ghi không gây tải lại hàng loạt).
// Chủ sạp đổi mà catalog công khai không đổi (vd. người bán mới trùng tên và trang phục) vẫn phải báo.
catalog.onChange((c) => {
  setRows(c.rows);
  setStallSlots(c.stalls);
  const ownersChanged = setStallOwners(loadedOwners);
  if (catalog.current.etag !== lastEtag || ownersChanged) { lastEtag = catalog.current.etag; catalogChanged(); }
});
// Không chặn việc listen: catalog nạp nền, trong lúc đó phục vụ catalog rỗng.
void catalog.start();

// Đăng nhập: KC_ISSUER → SSO công ty (Keycloak); không thì GOOGLE_CLIENT_ID → Google trực tiếp (server/googleAuth.ts);
// không nữa thì SUPABASE_URL → Google qua Supabase Auth.
const kc = env.keycloak;
const gg = kc ? null : env.google;
if (kc && env.google) console.warn("[auth] Đã đặt KC_ISSUER → bỏ qua GOOGLE_CLIENT_ID (dùng Keycloak)");
const authCommon = { adminEmails: env.adminEmails, allowedDomains: env.allowedEmailDomains, onLinked: () => { void catalog.reload(); } };
const auth = !sql ? null
  : kc ? new Auth({ ...authCommon, sql, kind: "keycloak", jwks: keycloakJwks(kc.issuer), issuer: kc.issuer, keycloak: { audience: kc.audience, clientId: kc.clientId } })
  : gg ? new Auth({ ...authCommon, sql, kind: "google", jwks: sessionKeyGetter(gg.sessionSecret), issuer: SESSION_ISSUER })
  : env.supabaseUrl ? new Auth({ ...authCommon, sql, jwks: remoteJwks(env.supabaseUrl), issuer: `${env.supabaseUrl}/auth/v1` })
  : null;
if (!auth) console.warn("[auth] Chưa đặt DATABASE_URL và KC_ISSUER/GOOGLE_CLIENT_ID/SUPABASE_URL → tắt đăng nhập, ai cũng vào chợ như khách");
else console.log(kc ? `[auth] Đăng nhập SSO Keycloak: ${kc.issuer} (client ${kc.clientId}, audience ${kc.audience})`
  : gg ? `[auth] Đăng nhập Google trực tiếp: client ${gg.clientId}, callback ${gg.redirectUri}${gg.hd ? `, chỉ tài khoản Workspace @${gg.hd}` : ""}`
  : "[auth] Đăng nhập Google qua Supabase Auth");
if (auth && env.allowedEmailDomains.size) console.log(`[auth] Chỉ cho đăng nhập email: ${[...env.allowedEmailDomains].join(", ")}`);
if (auth && env.bidEmailDomains.size) console.log(`[auth] Chỉ cho trả giá / ủng hộ email: ${[...env.bidEmailDomains].join(", ")}`);
// Đúng một tên miền được phép → gợi ý Google chỉ hiện tài khoản của tên miền đó (hd). Chỉ là gợi ý; server vẫn kiểm tra.
const googleHd = !kc && env.allowedEmailDomains.size === 1 ? [...env.allowedEmailDomains][0] : undefined;
// Room bắt buộc đăng nhập khi có auth; ALLOW_GUESTS=1 chỉ để chạy bot load test.
world.auth = auth;
world.allowGuests = env.allowGuests;
if (auth && env.allowGuests) console.warn("[auth] ALLOW_GUESTS=1 → khách không đăng nhập vẫn vào được chợ (chỉ dùng cho load test)");

// Kho file (ảnh, nhạc sân khấu): S3/MinIO nếu đặt S3_*, không thì Supabase Storage (cần khóa service role, chỉ ở server).
// Không có kho → /api/uploads trả 503, sản phẩm vẫn sửa được.
let images: ImageStore | null = null;
const store = env.s3 ? new S3ImageStore(env.s3)
  : env.supabaseUrl && env.supabaseServiceRoleKey ? new SupabaseImageStore(env.supabaseUrl, env.supabaseServiceRoleKey)
  : null;
if (store) {
  images = store;
  const kind = env.s3 ? `S3 (${env.s3.endpoint})` : "Supabase Storage";
  const ensure = (): void => {
    store.ensureBuckets().then(
      () => console.log(`[storage] ${kind}: bucket public-images và pending đã sẵn sàng`),
      (e) => {
        console.warn(`[storage] ${kind}: chưa tạo/cập nhật được bucket (${(e as Error).message}), thử lại sau 60s`);
        setTimeout(ensure, 60_000).unref();
      },
    );
  };
  ensure();
  if (sql && env.imageCleanup) startOrphanCleanup(sql, store);
} else {
  console.warn("[storage] Chưa đặt S3_* hoặc SUPABASE_SERVICE_ROLE_KEY → tắt upload ảnh (sản phẩm vẫn sửa được)");
}

// Đấu giá: bộ lập lịch mở / chốt món theo giờ (mỗi giây, chỉ đọc DB khi tới giờ); chạy sau khi migration xong.
const auctionHub = sql ? new AuctionHub({ sql }) : null;
auctionHub?.start(() => migrated);

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(MarketRoom),
  },
  express: (app) => {
    // Health check cho Render (và cho dịch vụ ping giữ server thức nếu muốn).
    app.get("/healthz", async (_req, res) => {
      let db: "ok" | "down" | "off" = "off";
      if (sql) {
        // Tối đa 2 giây: health check của Render không được treo theo DB.
        const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000).unref());
        try { await Promise.race([sql`select 1`, timeout]); db = "ok"; } catch { db = "down"; }
      }
      res.json({ ok: true, db, ccu: await ccu(), uptimeS: Math.round((Date.now() - startedAt) / 1000) });
    });
    if (gg && auth && sql) googleAuthRoutes(app, { sql, cfg: gg, hdHint: googleHd });
    publicRoutes(app, {
      auth, catalog, sql,
      config: {
        supabaseUrl: env.supabaseUrl, supabaseAnonKey: env.supabaseAnonKey, imageBaseUrl: IMG_BASE,
        ...(googleHd ? { googleHd } : {}),
        ...(kc && auth ? { keycloak: { url: kc.url, realm: kc.realm, clientId: kc.clientId } } : {}),
        ...(gg && auth ? { googleLogin: true } : {}),
      },
      onRenamed: renamed,
    });
    if (auth && sql) {
      // Luồng SSE của trang /auction tạo ở đây để admin đếm được số người đang mở trang.
      const auctionStream = new AuctionStream({ state: () => auctionHub!.state(), subscribe: onAuctionChanged, shouts: onShout });
      adminApiRoutes(app, {
        auth, sql, catalog, images, imageBase: IMG_BASE, auctionHub: auctionHub!, onDonations: donationsChanged, onShout: shout,
        auctionViewers: () => auctionStream.size,
        stats: async () => ({
          online: await ccu(), visibleAvg: roomStats.aoiVisibleAvg,
          crowd: { crowded: roomStats.crowded, botsPaused: roomStats.botsPaused, aoiMax: roomStats.aoiMax },
        }),
      });
      const seller = sellerApiRoutes(app, { auth, sql, catalog, images });
      orderApiRoutes(app, { auth, sql, seller, onOrder: purchased, onNotice: orderNotice, onPaymentChanged: () => catalog.reload() });
      auctionApiRoutes(app, { auth, sql, hub: auctionHub!, images, subscribe: onAuctionChanged, subscribeShout: onShout, stream: auctionStream });
      donationApiRoutes(app, { auth, sql, onChanged: donationsChanged });
      rentRoutes(app, { auth, sql, catalog });
      tarotApiRoutes(app, { auth, sql, apiKey: env.openRouterKey });
      if (!env.openRouterKey) console.log("[tarot] Chưa đặt OPENROUTER_API_KEY → lều Tarot dùng lời giải cố định");
    } else {
      // Không có DB / đăng nhập: chợ vẫn chạy, không có đấu giá.
      app.get("/api/auctions", (_req, res) => { res.json(EMPTY_AUCTION); });
      app.get("/api/donations/board", (_req, res) => { res.json(EMPTY_BOARD); });
      app.use(["/api/admin", "/api/seller", "/api/uploads", "/api/orders", "/api/auctions", "/api/rent", "/api/donations", "/api/tarot"], (_req, res) => {
        res.status(503).json({ error: "Cần DATABASE_URL và KC_ISSUER hoặc SUPABASE_URL" });
      });
    }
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
    // Phải đăng ký cuối cùng: 404 JSON + bắt lỗi cho /api.
    apiFallbacks(app);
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
