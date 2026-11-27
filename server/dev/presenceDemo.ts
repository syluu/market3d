/**
 * Server demo cho bước 5 (KHÔNG dùng trên Render): room thật + catalog cố định + đăng nhập giả.
 *   npm run demo:presence   (cổng 2567)   +   npm run client   (Vite 5173)
 *   http://localhost:5173/?name=Khach                 → khách xem ba trạng thái người bán
 *   http://localhost:5173/?name=A&devToken=demo-a     → làm người bán sạp A01 (ngồi/đứng, tab thứ hai)
 * Bot "demo-b" (sạp B01) lặp lại: ngồi 15 s → đứng (đang dạo) 15 s → rời chợ (vắng) 15 s.
 * Sạp A03 (demo-c) luôn vắng. Có thể chạy `npm run bots` vào server này để đo băng thông.
 */
import { Client } from "@colyseus/sdk";
import { ROOM_NAME, SERVER_PORT, type Look } from "../../shared/config.ts";
import type { Catalog } from "../../shared/catalog.ts";
import { apiFallbacks, publicRoutes } from "../api/public.ts";
import { CatalogStore } from "../catalog.ts";
import { startRoomServer } from "../test/roomServer.ts";

const LOOK_A: Look = { hairStyle: 1, hairColor: 2, skin: 1, topType: 1, topColor: 10, pattern: 4, patternColor: 0, bottomType: 0, bottomColor: 8, shoeColor: 3 };
const LOOK_C: Look = { hairStyle: 4, hairColor: 0, skin: 3, topType: 0, topColor: 5, pattern: 1, patternColor: 0, bottomType: 1, bottomColor: 1, shoeColor: 1 };

const catalog: Catalog = {
  rows: 12,
  stalls: [
    { id: 1, slot: 0, name: "SẠP CHỊ BA", awningColor: 0, seller: { name: "Chị Ba", look: LOOK_A }, bannerUrl: null, counter: [], version: 1 },
    { id: 2, slot: 1, name: "SẠP BOT B", awningColor: 1, seller: { name: "Bot B", look: null }, bannerUrl: null, counter: [], version: 1 },
    { id: 3, slot: 4, name: "SẠP CHÚ TƯ", awningColor: 2, seller: { name: "Chú Tư", look: LOOK_C }, bannerUrl: null, counter: [], version: 1 },
    { id: 4, slot: 3, name: "CHƯA CÓ NGƯỜI BÁN", awningColor: 3, seller: null, bannerUrl: null, counter: [], version: 1 },
  ],
};

const store = new CatalogStore(async () => catalog);
await store.start();
await startRoomServer({
  port: Number(process.env.PORT ?? SERVER_PORT),
  users: [
    { token: "demo-a", userId: "u-a", name: "Chị Ba", stallId: 1, look: LOOK_A },
    { token: "demo-b", userId: "u-b", name: "Bot B", stallId: 2 },
    { token: "demo-c", userId: "u-c", name: "Chú Tư", stallId: 3, look: LOOK_C },
  ],
  owners: new Map([[1, { slot: 0, userId: "u-a" }], [2, { slot: 1, userId: "u-b" }], [3, { slot: 4, userId: "u-c" }]]),
  express: (app) => {
    publicRoutes(app, { auth: null, catalog: store, sql: null, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" } });
    apiFallbacks(app);
  },
});
console.log(`[demo] Server demo người bán đang chạy trên cổng ${process.env.PORT ?? SERVER_PORT}`);

// Bot người bán sạp B01: vào ở mép lối đi trước quầy (cách mép quầy 0.8 m) rồi lặp chu kỳ.
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (;;) {
  try {
    const room = await new Client(`ws://localhost:${process.env.PORT ?? SERVER_PORT}`)
      .joinOrCreate(ROOM_NAME, { token: "demo-b", x: 6.2, z: 0 });
    room.onMessage("*", () => {});
    await wait(1000);
    room.send("sit"); console.log("[demo] Bot B: ngồi");
    await wait(15_000);
    room.send("stand"); console.log("[demo] Bot B: đứng dậy (đang dạo)");
    await wait(15_000);
    await room.leave(); console.log("[demo] Bot B: rời chợ (vắng)");
  } catch (e) {
    console.warn("[demo] Bot B lỗi:", (e as Error).message);
  }
  await wait(15_000);
}
