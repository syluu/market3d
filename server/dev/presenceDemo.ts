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
 *
 * Sân khấu: mặc định 4 slide ảnh giả (một ảnh cố ý lỗi 404), 6 giây mỗi slide; nhạc là file WAV do server này tạo
 * (nhịp kick 124 BPM, có CORS; `cors=0` thì lấy bản ở cổng PORT + 1 không có CORS để thử đường dự phòng):
 *   curl 'http://localhost:2567/api/demo/set?music=on'          → bật nhạc (startedAt = bây giờ); music=off để tắt
 *   curl 'http://localhost:2567/api/demo/set?slides=0&seconds=4' → bỏ hết slide (màn hình chờ) / đổi số giây
 *   curl 'http://localhost:2567/api/demo/set?music=on&cors=0&volume=0.5'
 *   curl 'http://localhost:2567/api/demo/set?music=on&url=https%3A%2F%2Fyoutu.be%2FID'   → nhạc từ link YouTube (hoặc link .mp3 bất kỳ)
 *   curl 'http://localhost:2567/api/demo/set?music=on&track=1'  → "bài trong thư viện nhạc" (stage-audio/….wav, như file admin tải lên)
 *   curl 'http://localhost:2567/api/demo/set?shooting=0&ringToss=1'  → tắt / bật trò chơi (như tab admin "Trò chơi")
 *   curl 'http://localhost:2567/api/demo/donate?name=Lan&amount=200000'  → giả lập admin xác nhận một lượt ủng hộ (anon=1: ẩn danh)
 *   curl 'http://localhost:2567/api/demo/set?banners=0'         → tắt hết băng rôn mẫu (banners=1 để bật lại)
 *   curl 'http://localhost:2567/api/demo/order?kind=new'        → popup "Đơn mới" cho chủ sạp A01 (mở ?devToken=demo-a); kind=claimed&id=101 → đơn 101 báo đã chuyển khoản
 */
import { createServer } from "node:http";
import { Client } from "@colyseus/sdk";
import { ROOM_NAME, SELLER_PING_MS, SERVER_PORT, type Look } from "../../shared/config.ts";
import { rowsForStalls, type Catalog, type CatalogStall, type CategoryId, type CounterItem } from "../../shared/catalog.ts";
import { parseYouTubeId, youTubeWatchUrl } from "../../shared/musicLink.ts";
import { DEFAULT_SETTINGS, parseSettingsPatch, type MarketSettings, type StageSlide } from "../../shared/settings.ts";
import { apiFallbacks, publicRoutes } from "../api/public.ts";
import { CatalogStore } from "../catalog.ts";
import { startRoomServer } from "../test/roomServer.ts";
import { catalogChanged, donationsChanged, orderNotice, sellerPing, setRows, world } from "../world.ts";
import type { DonationBoard } from "../../shared/donations.ts";

const LOOK_A: Look = { hairStyle: 1, hairColor: 2, skin: 1, topType: 1, topColor: 10, pattern: 4, patternColor: 0, bottomType: 0, bottomColor: 8, shoeColor: 3, bag: 0, eyes: 1, blush: 1, mouth: 2, accessory: 1 };
const LOOK_C: Look = { hairStyle: 4, hairColor: 0, skin: 3, topType: 0, topColor: 5, pattern: 1, patternColor: 0, bottomType: 1, bottomColor: 1, shoeColor: 1, bag: 0, eyes: 0, blush: 0, mouth: 0, accessory: 3 };

/**
 * Món trên quầy: ảnh là đường dẫn "trong bucket" `demo-img/…`; imageBaseUrl của demo là `/api/` nên client tải
 * /api/demo-img/… (route ảnh giả bên dưới). Bài trong thư viện nhạc `stage-audio/…` cũng vậy → /api/stage-audio/…. null = chưa có ảnh.
 */
let nextId = 100;
const goods = (...list: [CategoryId, string | null][]): CounterItem[] =>
  list.map(([category, label]) => ({ productId: nextId++, category, image: label === null ? null : `demo-img/${label}.webp` }));

const BASE_STALLS: CatalogStall[] = [
    { id: 1, slot: 0, name: "SẠP CHỊ BA", awningColor: 0, seller: { name: "Chị Ba", look: LOOK_A }, bannerUrl: "/api/demo-img/banner-1.webp",
      counter: goods(["phone", "phone-1"], ["headphones", "tai-nghe"], ["laptop", "laptop"], ["drink", "tra-sua"], ["food", "burger"]), version: 1, acceptsOrders: false },
    { id: 2, slot: 1, name: "SẠP BOT B", awningColor: 1, seller: { name: "Bot B", look: null }, bannerUrl: null,
      counter: goods(["toy", "gau-bong"], ["clothing", null], ["other", "loi-404"], ["drink", "ca-phe"], ["phone", "phone-2"]), version: 1, acceptsOrders: false },
    { id: 3, slot: 4, name: "SẠP CHÚ TƯ", awningColor: 2, seller: { name: "Chú Tư", look: LOOK_C }, bannerUrl: null,
      counter: goods(["clothing", "ao-thun"], ["toy", "robot"], ["other", "qua"], ["food", "banh-mi"]), version: 1, acceptsOrders: false },
    { id: 4, slot: 3, name: "CHƯA CÓ NGƯỜI BÁN", awningColor: 3, seller: null, bannerUrl: null,
      counter: goods(["laptop", "laptop-2"], ["headphones", "loa"]), version: 1, acceptsOrders: false },
    { id: 5, slot: 5, name: "SẠP CÔ NĂM", awningColor: 5, seller: { name: "Cô Năm", look: LOOK_A }, bannerUrl: null,
      counter: goods(["drink", "nuoc-cam"], ["food", "banh-bao"]), version: 1, acceptsOrders: false },
];

const FILLER_NAMES = ["SẠP ĐỒ CHƠI", "TRÀ SỮA MÂY", "PHỤ KIỆN SỐ", "BÁNH NGỌT", "THỜI TRANG", "CÀ PHÊ SÁNG", "SÁCH CŨ", "LAPTOP XỊN"];
const FILLER_GOODS: CategoryId[][] = [
  ["toy", "other", "ticket"], ["drink", "cake", "fruit"], ["accessory", "headphones", "bag"], ["cake", "fruit", "flower"],
  ["clothing", "shoes", "bag"], ["drink", "flower", "service"], ["book", "ticket", "cosmetics"], ["laptop", "household", "accessory"],
];

/** n sạp: 5 sạp mẫu ở trên, thêm sạp phụ ở các ô trống nhỏ nhất (như admin bấm "+ Thêm sạp"), bớt thì bỏ sạp có ô lớn nhất. */
function demoStalls(n: number): CatalogStall[] {
  const list = [...BASE_STALLS].sort((a, b) => a.slot - b.slot).slice(0, Math.max(0, n));
  const used = new Set(list.map((s) => s.slot));
  for (let i = 0, slot = 0; list.length < n; i++) {
    while (used.has(slot)) slot++;
    used.add(slot);
    list.push({ id: 1000 + slot, slot, name: FILLER_NAMES[i % FILLER_NAMES.length], awningColor: (slot * 5) % 6, seller: null, bannerUrl: null,
      counter: goods(...FILLER_GOODS[i % FILLER_GOODS.length].map((c) => [c, null] as [CategoryId, null])), version: 1, acceptsOrders: false });
  }
  return list.sort((a, b) => a.slot - b.slot);
}

const envSettings = parseSettingsPatch({
  ...(process.env.GATE_THEME ? { gateTheme: process.env.GATE_THEME } : {}),
  ...(process.env.GATE_TITLE ? { gateTitle: process.env.GATE_TITLE } : {}),
});
let stalls = demoStalls(Number(process.env.DEMO_STALLS ?? BASE_STALLS.length));
const PORT = Number(process.env.PORT ?? SERVER_PORT);
const ORIGIN = `http://localhost:${PORT}`;
/** Bài "đã upload" của demo (đúng mẫu đường dẫn thư viện nhạc). */
const DEMO_TRACK = "stage-audio/00000000-0000-4000-8000-0000000000a1.wav";
/** Slide giả: ảnh SVG 16:9 do route /api/demo-img vẽ (URL tuyệt đối http như admin dán link ngoài). */
const demoSlides = (n: number): StageSlide[] => [
  { image: `${ORIGIN}/api/demo-img/stage-iphone.webp`, title: "iPhone 15 Pro Max 256GB", caption: "Giá khởi điểm 18.900.000 ₫ · Sạp Chị Ba (A01)" },
  { image: "", title: "Đêm nhạc cuối tuần", caption: "20:00 thứ Bảy tại sân khấu chợ — vào cửa tự do" },
  { image: `${ORIGIN}/api/demo-img/stage-laptop.webp`, title: "Laptop gaming RTX", caption: "Đấu giá lúc 21:00 · bước giá 200.000 ₫" },
  { image: `${ORIGIN}/api/demo-img/loi-404-stage.webp`, title: "Ảnh lỗi (thử)", caption: "Ảnh không tải được thì chỉ hiện chữ" },
].slice(0, n);
/** Băng rôn mẫu (chợ gây quỹ thiện nguyện): đủ 5 chỗ treo. `?banners=0` để tắt hết, `banners=1` để bật lại. */
const DEMO_STREET_BANNERS: MarketSettings["streetBanners"] = {
  stage: { enabled: true, image: `${ORIGIN}/api/demo-img/dem-nhac.webp`, title: "Đêm nhạc gây quỹ thiện nguyện",
    text: "20h thứ Bảy · Toàn bộ tiền vé dành cho quỹ", color: 0 },
  plazaLeft: { enabled: true, image: `${ORIGIN}/api/demo-img/hom-cong-duc.webp`, title: "Chung tay vì trẻ em vùng cao",
    text: "Quyên góp tại hòm công đức cạnh sân khấu", color: 1 },
  plazaRight: { enabled: true, image: "", title: "Mục tiêu: 200 triệu đồng", text: "Cảm ơn mọi tấm lòng hảo tâm ♥", color: 4 },
  rowB: { enabled: true, image: `${ORIGIN}/api/demo-img/thien-nguyen.webp`, title: "Chợ phiên thiện nguyện 2026",
    text: "Mỗi món bạn mua góp quỹ xây trường cho trẻ em vùng cao", color: 0 },
  rowA: { enabled: true, image: "", title: "Mua sắm vui – lan tỏa yêu thương", text: "10% doanh thu mỗi sạp dành cho quỹ", color: 3 },
};
const NO_BANNERS: MarketSettings["streetBanners"] = Object.fromEntries(
  Object.entries(DEMO_STREET_BANNERS).map(([k, v]) => [k, { ...v, enabled: false }])) as MarketSettings["streetBanners"];

/** Hòm công đức mẫu có tài khoản quỹ (popup tạo mã cần đăng nhập + DB nên ở demo chỉ xem được giao diện). */
const DEMO_DONATION: MarketSettings["donation"] = {
  enabled: true, image: "", title: "Quỹ thiện nguyện", message: "Mỗi tấm lòng góp phần xây trường cho trẻ em vùng cao.",
  payment: { bank: "970436", account: "0011001234567", name: "QUY THIEN NGUYEN" }, goal: 200_000_000, showTotal: true, showAmounts: true,
};
/** Bảng vinh danh giả: /api/demo/donate thêm một lượt "đã xác nhận" và báo room như khi admin bấm Xác nhận. */
let demoBoard: DonationBoard = { total: 0, count: 0, goal: DEMO_DONATION.goal, recent: [] };

let settings: MarketSettings = {
  ...DEFAULT_SETTINGS, stageSlides: demoSlides(4), stageSlideSeconds: 6, streetBanners: DEMO_STREET_BANNERS, donation: DEMO_DONATION, ...(envSettings.ok ? envSettings.value : {}),
};
const currentCatalog = (): Catalog => ({ rows: rowsForStalls(stalls), stalls, settings });

/** Ảnh giả: SVG vuông (hoặc 2:1 cho banner) màu theo tên, kèm tên. Chỉ cho demo; "loi-404" trả 404. */
function demoImage(file: string): { type: string; body: string } | null {
  const name = file.replace(/(_s)?\.webp$/, "");
  if (!/^[a-z0-9-]+$/.test(name) || name.startsWith("loi-404")) return null;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const banner = name.startsWith("banner");
  const wide = name.startsWith("stage");
  const [w, hgt] = banner ? [800, 400] : wide ? [1280, 720] : [400, 400];
  const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},70%,62%)"/><stop offset="1" stop-color="hsl(${(h + 50) % 360},70%,42%)"/></linearGradient></defs>
<rect width="${w}" height="${hgt}" fill="url(#g)"/>
<circle cx="${w / 2}" cy="${hgt * 0.42}" r="${hgt * 0.24}" fill="rgba(255,255,255,0.85)"/>
<rect x="${w / 2 - hgt * 0.1}" y="${hgt * 0.3}" width="${hgt * 0.2}" height="${hgt * 0.24}" rx="12" fill="hsl(${h},60%,35%)"/>
<text x="${w / 2}" y="${hgt * 0.86}" font-family="sans-serif" font-weight="700" font-size="${banner ? 64 : wide ? 96 : 44}" text-anchor="middle" fill="#fff">${banner ? "KHUYẾN MÃI" : name.toUpperCase()}</text>
</svg>`;
  return { type: "image/svg+xml", body };
}

/** Nhạc giả: WAV mono 22.05 kHz, 4 ô nhịp ở 124 BPM (kick + hi-hat + nốt bass), lặp liền. */
function demoWav(): Buffer {
  const rate = 22050, beat = 60 / 124, secs = beat * 16, n = Math.round(rate * secs);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  const notes = [55, 55, 65.4, 49];
  for (let i = 0; i < n; i++) {
    const t = i / rate, b = t / beat, ph = (b % 1) * beat;
    const kick = Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-ph * 30)) * ph) * Math.exp(-ph * 9);
    const hp = ((b + 0.5) % 1) * beat;
    const hat = (Math.random() * 2 - 1) * Math.exp(-hp * 60) * 0.25;
    const bass = Math.sin(2 * Math.PI * notes[Math.floor(b / 4) % 4] * t) * 0.25;
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, kick * 0.8 + hat + bass)) * 30000), 44 + i * 2);
  }
  return buf;
}
const WAV = demoWav();
// Cùng file nhạc nhưng ở cổng PORT + 1, KHÔNG có header CORS (server phòng tự thêm CORS cho mọi route của nó)
// → giống link MP3 ngoài: client phải tải lại không crossOrigin và dùng nhịp tổng hợp.
createServer((_req, res) => { res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": WAV.length }); res.end(WAV); })
  .listen(PORT + 1);

const store = new CatalogStore(async () => currentCatalog());
// Như server/index.ts: catalog đổi → vùng đi theo số hàng mới, báo room (client tải lại /api/stalls).
store.onChange((c) => { setRows(c.rows); world.games = c.settings.games; catalogChanged(); });
await store.start();
await startRoomServer({
  port: PORT,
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
    app.get("/api/demo-audio.wav", (_req, res) => {
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Accept-Ranges", "bytes");
      res.send(WAV);
    });
    // Chỉ cho demo trên máy dev: đổi số sạp / chủ đề / tên cổng / slide / nhạc lúc đang chạy.
    // "Bucket" giả cho bài trong thư viện nhạc: stageMusic.url = DEMO_TRACK, client ghép imageBaseUrl (/api/) → route này.
    app.get(`/api/${DEMO_TRACK}`, (_req, res) => {
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.send(WAV);
    });
    app.get("/api/demo/set", async (req, res) => {
      const q = req.query as Record<string, string | undefined>;
      if (q.stalls !== undefined) stalls = demoStalls(Math.min(60, Math.max(0, Number(q.stalls) || 0)));
      const patch = parseSettingsPatch({
        ...(q.theme !== undefined ? { gateTheme: q.theme } : {}), ...(q.title !== undefined ? { gateTitle: q.title } : {}),
      });
      if (patch.ok) settings = { ...settings, ...patch.value };
      // Bật / tắt trò chơi như tab admin "Trò chơi": ringToss=0|1, shooting=0|1.
      for (const id of ["ringToss", "shooting"] as const) if (q[id] !== undefined) settings = { ...settings, games: { ...settings.games, [id]: q[id] !== "0" } };
      if (q.banners !== undefined) settings = { ...settings, streetBanners: q.banners === "0" ? NO_BANNERS : DEMO_STREET_BANNERS };
      if (q.slides !== undefined) settings = { ...settings, stageSlides: demoSlides(Math.max(0, Number(q.slides) || 0)) };
      if (q.seconds !== undefined) settings = { ...settings, stageSlideSeconds: Math.min(60, Math.max(3, Number(q.seconds) || 8)) };
      if (q.music !== undefined || q.volume !== undefined) {
        const on = q.music === undefined ? settings.stageMusic.playing : q.music === "on";
        const yt = q.url ? parseYouTubeId(q.url) : null;
        // Không có url= / cors= → giữ bài đang đặt (vd. chỉ đổi âm lượng của link YouTube).
        const url = q.track !== undefined ? DEMO_TRACK : yt ? youTubeWatchUrl(yt) : q.url ? q.url
          : q.cors === undefined && settings.stageMusic.url ? settings.stageMusic.url
          : q.cors === "0" ? `http://localhost:${PORT + 1}/demo-audio.wav` : `${ORIGIN}/api/demo-audio.wav`;
        settings = { ...settings, stageMusic: {
          url, playing: on, volume: q.volume !== undefined ? Math.min(1, Math.max(0, Number(q.volume) || 0)) : settings.stageMusic.volume,
          startedAt: on ? (settings.stageMusic.playing && settings.stageMusic.url === url ? settings.stageMusic.startedAt : new Date().toISOString()) : null,
        } };
      }
      await store.reload();
      res.json({ rows: store.current.catalog.rows, stalls: stalls.length, settings });
    });
    app.get("/api/donations/board", (_req, res) => { res.json(demoBoard); });
    // Giả lập admin xác nhận một lượt ủng hộ: name=…&amount=…; anon=1 → "Người ẩn danh".
    app.get("/api/demo/donate", (req, res) => {
      const q = req.query as Record<string, string | undefined>;
      const name = q.anon === "1" ? null : (q.name ?? "Khách Demo").slice(0, 40);
      const amount = Number(q.amount ?? 100_000);
      demoBoard = {
        ...demoBoard, total: (demoBoard.total ?? 0) + amount, count: demoBoard.count + 1,
        recent: [{ name, amount, at: new Date().toISOString() }, ...demoBoard.recent].slice(0, 20),
      };
      donationsChanged({ board: demoBoard, thank: { name, amount } });
      res.json(demoBoard);
    });
    // Popup báo đơn cho chủ sạp đang trong chợ (tin "order"): kind=new|claimed, stall=1 (sạp A01 của demo-a).
    let demoOrder = 100;
    app.get("/api/demo/order", (req, res) => {
      const q = req.query as Record<string, string | undefined>;
      const id = q.id ? Number(q.id) : ++demoOrder;
      const msg = {
        kind: q.kind === "claimed" ? "claimed" as const : "new" as const, orderId: id, code: `M3D${id}`,
        stallId: Number(q.stall ?? 1), total: Number(q.total ?? 85000), buyer: q.buyer ?? "Khách Demo", qty: Number(q.qty ?? 3),
      };
      orderNotice(msg);
      res.json(msg);
    });
    publicRoutes(app, { auth: null, catalog: store, sql: null, config: { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "/api/" } });
    apiFallbacks(app);
  },
});
console.log(`[demo] Server demo người bán đang chạy trên cổng ${PORT}`);

// Cô Năm (sạp B03) "đang mở trang /seller": như POST /api/seller/presence mỗi SELLER_PING_MS.
sellerPing(5, "u-e");
setInterval(() => sellerPing(5, "u-e"), SELLER_PING_MS);

// Bot người bán sạp B01: vào ở mép lối đi trước quầy (cách mép quầy 0.8 m) rồi lặp chu kỳ.
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (;;) {
  try {
    const room = await new Client(`ws://localhost:${PORT}`)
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
