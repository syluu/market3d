/**
 * Server demo cho bước 5 (KHÔNG dùng trên Render): room thật + catalog cố định + đăng nhập giả.
 *   npm run demo:presence   (cổng 2567)   +   npm run client   (Vite 5173)
 *   http://localhost:5173/?name=Khach                 → khách xem ba trạng thái người bán
 *   http://localhost:5173/?name=A&devToken=demo-a     → làm người bán sạp A01 (ngồi/đứng, tab thứ hai)
 * Bot "demo-b" (sạp B01) lặp lại: ngồi 15 s → đứng (đang dạo) 15 s → rời chợ (vắng) 15 s.
 * Sạp A03 (demo-c) luôn vắng. Sạp B03 (Cô Năm) giả như người bán đang mở trang /seller (ping mỗi 30 s):
 * người ngồi tĩnh, nhãn "Cô Năm · Chủ sạp" không có "(vắng)". Có thể chạy `npm run bots` vào server này để đo băng thông.
 * Đồ trên quầy có ảnh giả (SVG do chính server này vẽ ở /api/demo-img/…) để xem thẻ ảnh sản phẩm, bảng menu, banner;
 * một ảnh cố ý lỗi 404 (sạp B01) để thấy thẻ đó không hiện và được thử lại sau 60 s.
 *
 * Số sạp và cổng chào (để xem chợ 10 / 12+ sạp và 4 chủ đề cổng):
 *   DEMO_STALLS=12 GATE_THEME=tet GATE_TITLE="CHỢ TẾT" npm run demo:presence
 *   curl 'http://localhost:2567/api/demo/set?stalls=12&theme=christmas&title=CH%E1%BB%A2%203D'   → đổi lúc đang chạy
 * (sạp thêm vào lấy ô trống nhỏ nhất như admin "+ Thêm sạp"; mọi tab đang mở thấy thay đổi sau ~1 s, như admin sửa).
 */
import { Client } from "@colyseus/sdk";
import { ROOM_NAME, SELLER_PING_MS, SERVER_PORT, type Look } from "../../shared/config.ts";
import { rowsForStalls, type Catalog, type CatalogStall, type CategoryId, type CounterItem } from "../../shared/catalog.ts";
import { DEFAULT_SETTINGS, parseSettingsPatch } from "../../shared/settings.ts";
import { apiFallbacks, publicRoutes } from "../api/public.ts";
import { CatalogStore } from "../catalog.ts";
import { startRoomServer } from "../test/roomServer.ts";
import { catalogChanged, sellerPing, setRows } from "../world.ts";

const LOOK_A: Look = { hairStyle: 1, hairColor: 2, skin: 1, topType: 1, topColor: 10, pattern: 4, patternColor: 0, bottomType: 0, bottomColor: 8, shoeColor: 3 };
const LOOK_C: Look = { hairStyle: 4, hairColor: 0, skin: 3, topType: 0, topColor: 5, pattern: 1, patternColor: 0, bottomType: 1, bottomColor: 1, shoeColor: 1 };

/** Món trên quầy: ảnh là đường dẫn tương đối (imageBaseUrl rỗng) tới route ảnh giả bên dưới; null = chưa có ảnh. */
let nextId = 100;
const goods = (...list: [CategoryId, string | null][]): CounterItem[] =>
  list.map(([category, label]) => ({ productId: nextId++, category, image: label === null ? null : `/api/demo-img/${label}.webp` }));

const BASE_STALLS: CatalogStall[] = [
    { id: 1, slot: 0, name: "SẠP CHỊ BA", awningColor: 0, seller: { name: "Chị Ba", look: LOOK_A }, bannerUrl: "/api/demo-img/banner-1.webp",
      counter: goods(["phone", "phone-1"], ["headphones", "tai-nghe"], ["laptop", "laptop"], ["drink", "tra-sua"], ["food", "burger"]), version: 1 },
    { id: 2, slot: 1, name: "SẠP BOT B", awningColor: 1, seller: { name: "Bot B", look: null }, bannerUrl: null,
      counter: goods(["toy", "gau-bong"], ["clothing", null], ["other", "loi-404"], ["drink", "ca-phe"], ["phone", "phone-2"]), version: 1 },
    { id: 3, slot: 4, name: "SẠP CHÚ TƯ", awningColor: 2, seller: { name: "Chú Tư", look: LOOK_C }, bannerUrl: null,
      counter: goods(["clothing", "ao-thun"], ["toy", "robot"], ["other", "qua"], ["food", "banh-mi"]), version: 1 },
    { id: 4, slot: 3, name: "CHƯA CÓ NGƯỜI BÁN", awningColor: 3, seller: null, bannerUrl: null,
      counter: goods(["laptop", "laptop-2"], ["headphones", "loa"]), version: 1 },
    { id: 5, slot: 5, name: "SẠP CÔ NĂM", awningColor: 5, seller: { name: "Cô Năm", look: LOOK_A }, bannerUrl: null,
      counter: goods(["drink", "nuoc-cam"], ["food", "banh-bao"]), version: 1 },
];

const FILLER_NAMES = ["SẠP ĐỒ CHƠI", "TRÀ SỮA MÂY", "PHỤ KIỆN SỐ", "BÁNH NGỌT", "THỜI TRANG", "CÀ PHÊ SÁNG", "SÁCH CŨ", "LAPTOP XỊN"];
const FILLER_GOODS: CategoryId[][] = [["toy", "other"], ["drink", "food"], ["headphones", "phone"], ["food", "drink"], ["clothing"], ["drink"], ["other"], ["laptop", "headphones"]];

/** n sạp: 5 sạp mẫu ở trên, thêm sạp phụ ở các ô trống nhỏ nhất (như admin bấm "+ Thêm sạp"), bớt thì bỏ sạp có ô lớn nhất. */
function demoStalls(n: number): CatalogStall[] {
  const list = [...BASE_STALLS].sort((a, b) => a.slot - b.slot).slice(0, Math.max(0, n));
  const used = new Set(list.map((s) => s.slot));
  for (let i = 0, slot = 0; list.length < n; i++) {
    while (used.has(slot)) slot++;
    used.add(slot);
    list.push({ id: 1000 + slot, slot, name: FILLER_NAMES[i % FILLER_NAMES.length], awningColor: (slot * 5) % 6, seller: null, bannerUrl: null,
      counter: goods(...FILLER_GOODS[i % FILLER_GOODS.length].map((c) => [c, null] as [CategoryId, null])), version: 1 });
  }
  return list.sort((a, b) => a.slot - b.slot);
}

const envSettings = parseSettingsPatch({
  ...(process.env.GATE_THEME ? { gateTheme: process.env.GATE_THEME } : {}),
  ...(process.env.GATE_TITLE ? { gateTitle: process.env.GATE_TITLE } : {}),
});
let stalls = demoStalls(Number(process.env.DEMO_STALLS ?? BASE_STALLS.length));
let settings = { ...DEFAULT_SETTINGS, ...(envSettings.ok ? envSettings.value : {}) };
const currentCatalog = (): Catalog => ({ rows: rowsForStalls(stalls), stalls, settings });

/** Ảnh giả: SVG vuông (hoặc 2:1 cho banner) màu theo tên, kèm tên. Chỉ cho demo; "loi-404" trả 404. */
function demoImage(file: string): { type: string; body: string } | null {
  const name = file.replace(/(_s)?\.webp$/, "");
  if (!/^[a-z0-9-]+$/.test(name) || name.startsWith("loi-404")) return null;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const banner = name.startsWith("banner");
  const [w, hgt] = banner ? [800, 400] : [400, 400];
  const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},70%,62%)"/><stop offset="1" stop-color="hsl(${(h + 50) % 360},70%,42%)"/></linearGradient></defs>
<rect width="${w}" height="${hgt}" fill="url(#g)"/>
<circle cx="${w / 2}" cy="${hgt * 0.42}" r="${hgt * 0.24}" fill="rgba(255,255,255,0.85)"/>
<rect x="${w / 2 - hgt * 0.1}" y="${hgt * 0.3}" width="${hgt * 0.2}" height="${hgt * 0.24}" rx="12" fill="hsl(${h},60%,35%)"/>
<text x="${w / 2}" y="${hgt * 0.86}" font-family="sans-serif" font-weight="700" font-size="${banner ? 64 : 44}" text-anchor="middle" fill="#fff">${banner ? "KHUYẾN MÃI" : name.toUpperCase()}</text>
</svg>`;
  return { type: "image/svg+xml", body };
}

const store = new CatalogStore(async () => currentCatalog());
// Như server/index.ts: catalog đổi → vùng đi theo số hàng mới, báo room (client tải lại /api/stalls).
store.onChange((c) => { setRows(c.rows); catalogChanged(); });
await store.start();
await startRoomServer({
  port: Number(process.env.PORT ?? SERVER_PORT),
  users: [
    { token: "demo-a", userId: "u-a", name: "Chị Ba", stallId: 1, look: LOOK_A },
    { token: "demo-b", userId: "u-b", name: "Bot B", stallId: 2 },
    { token: "demo-c", userId: "u-c", name: "Chú Tư", stallId: 3, look: LOOK_C },
  ],
  owners: new Map([[1, { slot: 0, userId: "u-a" }], [2, { slot: 1, userId: "u-b" }], [3, { slot: 4, userId: "u-c" }], [5, { slot: 5, userId: "u-e" }]]),
  express: (app) => {
    app.get("/api/demo-img/:file", (req, res) => {
      const img = demoImage(String(req.params.file));
      if (!img) { res.status(404).end(); return; }
      res.setHeader("Content-Type", img.type);
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(img.body);
    });
    // Chỉ cho demo trên máy dev: đổi số sạp / chủ đề / tên cổng lúc đang chạy.
    app.get("/api/demo/set", async (req, res) => {
      const q = req.query as Record<string, string | undefined>;
      if (q.stalls !== undefined) stalls = demoStalls(Math.min(60, Math.max(0, Number(q.stalls) || 0)));
      const patch = parseSettingsPatch({
        ...(q.theme !== undefined ? { gateTheme: q.theme } : {}), ...(q.title !== undefined ? { gateTitle: q.title } : {}),
      });
      if (patch.ok) settings = { ...settings, ...patch.value };
      await store.reload();
      res.json({ rows: store.current.catalog.rows, stalls: stalls.length, settings });
    });
    publicRoutes(app, { auth: null, catalog: store, sql: null, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" } });
    apiFallbacks(app);
  },
});
console.log(`[demo] Server demo người bán đang chạy trên cổng ${process.env.PORT ?? SERVER_PORT}`);

// Cô Năm (sạp B03) "đang mở trang /seller": như POST /api/seller/presence mỗi SELLER_PING_MS.
sellerPing(5, "u-e");
setInterval(() => sellerPing(5, "u-e"), SELLER_PING_MS);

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
