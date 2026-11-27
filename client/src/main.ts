import * as THREE from "three";
import {
  INTERP_DELAY_MS, LOOK_KEYS, POS_SCALE, ROOM_NAME, SEND_HZ, SERVER_PORT, WALK_SPEED, boundsForRows, clamp,
  type ChatMsg, type CorrectMsg, type Look,
} from "../../shared/config.ts";
import { buildMarket, disposeMarket, nearestStall } from "./scene.ts";
import { getConfig, getMe, loadCatalog } from "./api.ts";
import { authEnabled, initAuth, onAuthChange, signInWithGoogle, signOut } from "./auth.ts";
import type { MeView } from "../../shared/catalog.ts";
import { AvatarSystem, type Avatar } from "./avatars.ts";
import { ChatBubbles, NameLabels } from "./labels.ts";
import { loadLook, loadName, openCustomizer, saveLook, saveName } from "./customizer.ts";

/** Chép Look từ schema (đối tượng có getter) sang object thường. */
function toLook(src: any): Look {
  const l = {} as Look;
  for (const k of LOOK_KEYS) l[k] = src[k] ?? 0;
  return l;
}

// ---------- Đếm byte mạng: bọc WebSocket trước khi nạp SDK ----------
const net = { bytesIn: 0 };
{
  const Native = window.WebSocket;
  class CountingWS extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener("message", (e) => {
        const d = e.data;
        net.bytesIn += d instanceof ArrayBuffer ? d.byteLength : d?.size ?? String(d).length;
      });
    }
  }
  (window as any).WebSocket = CountingWS;
}
const { Client, Callbacks, Predict } = await import("@colyseus/sdk");

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/**
 * Địa chỉ server:
 *  - VITE_SERVER_URL nếu được đặt lúc build (client và server ở hai nơi khác nhau);
 *  - dev (Vite cổng 5173): server Colyseus ở cổng 2567 cùng máy;
 *  - production (Render): client được chính server phục vụ → cùng domain, wss://.
 */
const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? (() => {
  const wsProto = location.protocol === "https:" ? "wss" : "ws";
  return location.port === "5173"
    ? `${wsProto}://${location.hostname}:${SERVER_PORT}`
    : `${wsProto}://${location.host}`;
})();

// ---------- Renderer & cảnh ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
let quality: "high" | "low" = "high";
const applyQuality = () => {
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === "high" ? 1.5 : 0.85));
  for (const o of market.decor) o.visible = quality === "high";
  $("qBtn").textContent = quality === "high" ? "Cao" : "Thấp";
};
renderer.setSize(innerWidth, innerHeight);
$("app").appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 140);
const appConfig = await getConfig();
let catalog = await loadCatalog();
let catalogJson = JSON.stringify(catalog);
let bounds = boundsForRows(catalog.rows);
let market = await buildMarket(scene, catalog);
const avatars = new AvatarSystem(scene);
const labels = new NameLabels(scene);
const bubbles = new ChatBubbles(scene);
applyQuality();

// ---------- Catalog đổi (admin sửa sạp) → dựng lại chợ ----------
let catalogTimer = 0;
/** Trễ ngẫu nhiên 0.4–1s để hàng trăm người không cùng gọi /api/stalls một lúc. */
function scheduleCatalogReload() {
  clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(() => {
    // Chạy lần lượt: lần sau tải /api/stalls sau khi lần trước xong → bản mới nhất luôn thắng,
    // và không bao giờ có hai cảnh chợ được dựng cùng lúc.
    catalogChain = catalogChain.then(reloadCatalog).catch((e) => console.warn("[catalog] Dựng lại chợ lỗi:", e));
  }, 400 + Math.random() * 600);
}
let catalogChain: Promise<void> = Promise.resolve();
async function reloadCatalog() {
  const next = await loadCatalog();
  const json = JSON.stringify(next);
  if (json === catalogJson) return;
  const old = market;
  market = await buildMarket(scene, next);
  disposeMarket(scene, old);
  catalog = next;
  catalogJson = json;
  bounds = boundsForRows(next.rows);
  applyQuality();
  lastWhere = "";
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- Trạng thái người chơi ----------
interface Remote { key: string; name: string; state: any; avatar: Avatar }
const remotes = new Map<string, Remote>();
let room: any = null;
let predict: any = null;
let myKey = "";
let myName = "";
let me: Avatar | null = null;
const my = { x: 0, z: 0 };
let lastSent = { x: NaN, z: NaN, t: 0 };
let pingMs = NaN;

// ---------- Trang phục ----------
let customizing = false;
let previewYaw = 0;
/** Trang phục đã xác nhận (đã lưu + gửi server). null = người dùng mới. */
let confirmedLook: Look | null = loadLook();

function startCustomize(firstTime: boolean) {
  if (!me || customizing) return;
  customizing = true;
  keys.clear();
  moveTarget = null;
  previewYaw = camYaw + Math.PI; // quay mặt về phía camera
  const before = { ...me.look };
  openCustomizer($("customizer"), {
    initial: before,
    firstTime,
    onChange: (l) => me && avatars.setLook(me, l),
    onDone: (l) => {
      customizing = false;
      confirmedLook = l;
      saveLook(l);
      room?.send("look", l); // gửi 1 lần, ~10 byte
    },
    onCancel: () => {
      customizing = false;
      if (me) avatars.setLook(me, confirmedLook ?? before);
    },
  });
}
$("outfitBtn").addEventListener("click", () => startCustomize(false));

// ---------- Đăng nhập ----------
let meInfo: MeView | null = null;

async function renderAuth() {
  if (!authEnabled()) return; // server chưa cấu hình Supabase → ẩn hết
  meInfo = await getMe();
  $("loginBtn").classList.toggle("hidden", meInfo !== null);
  $("userBox").classList.toggle("hidden", meInfo === null);
  $("userName").textContent = meInfo?.displayName ?? "";
  $("adminLink").classList.toggle("hidden", meInfo?.role !== "admin");
  // Gợi ý tên trong form vào chợ bằng tên Google nếu người dùng chưa nhập gì.
  const input = $("nameInput") as HTMLInputElement;
  if (meInfo && !input.value) input.value = meInfo.displayName.slice(0, 24);
}
$("loginBtn").addEventListener("click", () => { void signInWithGoogle(); });
$("logoutBtn").addEventListener("click", async () => { await signOut(); await renderAuth(); });
// Đăng nhập chạy nền: Supabase chậm/hỏng không được làm treo việc dựng chợ.
void initAuth(appConfig)
  .then(() => { onAuthChange(() => { void renderAuth(); }); return renderAuth(); })
  .catch((e) => console.warn("[auth] Khởi tạo đăng nhập lỗi:", e));

// ---------- Vào phòng ----------
let joined = false; // đã từng vào thành công → nếu mất phòng thì tự vào lại

async function join(name: string) {
  myName = name;
  saveName(name);
  const client = new Client(SERVER_URL);
  // Người cũ gửi kèm trang phục đã lưu; người mới để server chọn ngẫu nhiên rồi mở bảng chọn.
  // Khi vào lại sau sự cố, gửi kèm vị trí cũ để không bị đưa về đầu dãy.
  const opts: Record<string, unknown> = { name };
  if (confirmedLook) opts.look = confirmedLook;
  if (joined) { opts.x = my.x; opts.z = my.z; }
  room = await client.joinOrCreate(ROOM_NAME, opts);
  joined = true;
  // Vào lại phòng (server khởi động lại): sạp có thể đã đổi trong lúc mất kết nối.
  if (opts.x !== undefined) scheduleCatalogReload();
  myKey = room.sessionId;
  $("meBadge").textContent = name.slice(0, 1).toUpperCase();
  ($("outfitBtn") as HTMLButtonElement).disabled = false;
  setConn("ok", "Đã kết nối");

  // Nội suy người khác bằng Predict của Colyseus 0.18 (mode lerp, trễ ~1.5 tick).
  try {
    predict = Predict.get(room, { mode: "lerp", delay: INTERP_DELAY_MS });
    predict.attachAll("players", { fields: ["x", "z"] });
  } catch (e) {
    console.warn("Predict không khả dụng, dùng giá trị thô:", e);
    predict = null;
  }

  const cb: any = Callbacks.get(room);
  cb.onAdd("players", (p: any, key: string) => {
    const a = avatars.add(p.x / POS_SCALE, p.z / POS_SCALE, toLook(p.look));
    if (key === myKey) {
      me = a;
      my.x = p.x / POS_SCALE;
      my.z = p.z / POS_SCALE;
      // Lần đầu vào chợ (chưa lưu trang phục) → mở bảng chọn ngay.
      if (!confirmedLook) startCustomize(true);
    } else {
      remotes.set(key, { key, name: p.name, state: p, avatar: a });
    }
    // Người khác đổi trang phục: chỉ các trường uint8 thay đổi được gửi tới.
    cb.onChange(p.look, () => {
      if (key === myKey && customizing) return; // đang xem trước cục bộ
      avatars.setLook(a, toLook(p.look));
    });
  });
  // Với AOI, onRemove cũng xảy ra khi người đó đi ra khỏi tầm nhìn (không chỉ khi thoát).
  cb.onRemove("players", (_p: any, key: string) => {
    const r = remotes.get(key);
    if (r) { avatars.remove(r.avatar); remotes.delete(key); }
  });
  // Tổng số người trong chợ do server gửi (không phụ thuộc tầm nhìn).
  cb.listen("online", (n: number) => { $("ccu").textContent = String(n); });

  room.onMessage("correct", (m: CorrectMsg) => { my.x = m.x; my.z = m.z; });
  room.onMessage("pong", (t: number) => { pingMs = performance.now() - t; });
  room.onMessage("catalog", () => scheduleCatalogReload());
  room.onMessage("chat", (m: ChatMsg) => {
    const who = m.from === myKey ? myName : remotes.get(m.from)?.name ?? "?";
    bubbles.show(m.from, m.text, performance.now());
    const div = document.createElement("div");
    div.innerHTML = `<b></b> `;
    div.querySelector("b")!.textContent = who + ":";
    div.append(m.text);
    $("chatLog").append(div);
    while ($("chatLog").children.length > 6) $("chatLog").firstElementChild!.remove();
  });
  // Rớt mạng ngắn: SDK tự kết nối lại vào ĐÚNG phòng cũ (server giữ chỗ RECONNECT_SECONDS giây).
  room.onDrop(() => setConn("wait", "Mất kết nối, đang thử lại…"));
  room.onReconnect(() => setConn("ok", "Đã kết nối"));
  // Mất phòng hẳn (server khởi động lại / Render ngủ dậy): dọn cảnh rồi vào lại phòng mới.
  const thisRoom = room;
  room.onLeave(() => {
    if (room !== thisRoom) return;
    resetWorld();
    rejoin(name);
  });

  room.send("ping", performance.now());
}

setInterval(() => room?.send("ping", performance.now()), 2000);

function resetWorld() {
  for (const r of remotes.values()) avatars.remove(r.avatar);
  remotes.clear();
  if (me) avatars.remove(me);
  me = null;
  room = null;
  predict = null;
}

let rejoinAttempt = 0;
async function rejoin(name: string) {
  rejoinAttempt++;
  const wait = Math.min(1000 * 2 ** (rejoinAttempt - 1), 10000);
  setConn("wait", `Server đang khởi động lại, vào lại sau ${Math.round(wait / 1000)}s…`);
  await new Promise((r) => setTimeout(r, wait));
  try {
    await join(name);
    rejoinAttempt = 0;
  } catch {
    rejoin(name);
  }
}

function setConn(kind: "ok" | "bad" | "wait", text: string) {
  $("connDot").className = "dot " + (kind === "wait" ? "" : kind);
  $("connText").textContent = text;
}

// Form vào chợ (hoặc ?name=... để vào thẳng — tiện cho test tự động)
const qsName = new URLSearchParams(location.search).get("name");
async function startJoin(name: string) {
  // Thử vài lần: trên Render Free server có thể đang "ngủ dậy" (~1 phút).
  for (let i = 0; i < 6; i++) {
    try {
      await join(name);
      $("join").classList.add("hidden");
      $("joinErr").textContent = "";
      return;
    } catch (e: any) {
      $("joinErr").textContent = `Đang chờ server (lần ${i + 1})… ${e?.message ?? ""}`;
      setConn("wait", "Đang chờ server…");
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  $("joinErr").textContent = "Không kết nối được server. Thử tải lại trang sau ít phút.";
  setConn("bad", "Lỗi kết nối");
}
$("joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = ($("nameInput") as HTMLInputElement).value.trim();
  if (name) startJoin(name);
});
if (qsName) startJoin(qsName);
else {
  const input = $("nameInput") as HTMLInputElement;
  input.value = loadName();
  input.focus();
}

// ---------- Điều khiển ----------
const keys = new Set<string>();
const isTyping = () => document.activeElement?.tagName === "INPUT";
addEventListener("keydown", (e) => {
  if (isTyping() || customizing) return;
  if (e.key === "Enter") { e.preventDefault(); $("chatInput").focus(); return; }
  keys.add(e.key.toLowerCase());
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());

$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("chatInput") as HTMLInputElement;
  const text = input.value.trim();
  if (text && room) room.send("chat", text);
  input.value = "";
  input.blur();
});

// Kéo để xoay camera, chạm/nhấp để đi tới điểm đó.
let camYaw = 0;
let moveTarget: { x: number; z: number } | null = null;
let drag: { x: number; moved: number } | null = null;
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const canvas = renderer.domElement;
canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  drag.x = e.clientX;
  drag.moved += Math.abs(dx);
  if (drag.moved > 6) {
    if (customizing) previewYaw += dx * 0.01; // xoay nhân vật để xem trang phục
    else camYaw -= dx * 0.005;
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (drag && drag.moved <= 6 && !customizing) {
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
    if (hit) moveTarget = { x: clamp(hit.x, bounds.minX, bounds.maxX), z: clamp(hit.z, bounds.minZ, bounds.maxZ) };
  }
  drag = null;
});

$("perfToggle").addEventListener("click", () => $("perf").classList.toggle("collapsed"));
$("qBtn").addEventListener("click", () => { quality = quality === "high" ? "low" : "high"; autoLowered = true; applyQuality(); });

// ---------- Đo hiệu năng ----------
const frameTimes: number[] = [];
let fpsFrames = 0, fpsT = performance.now(), fps = 0, lowFpsSecs = 0, autoLowered = false;
let netLast = 0, netKBs = 0;
const perf = { fps: 0, frameP95: 0, drawCalls: 0, triangles: 0, ping: NaN, players: 0, netKBs: 0, quality };
(window as any).__perf = perf;
// Dùng cho test tự động: trạng thái server nhìn thấy (đã đồng bộ) của mình và người khác.
(window as any).__game = {
  get customizing() { return customizing; },
  get myServerLook() { return room ? toLook(room.state.players.get(myKey)?.look ?? {}) : null; },
  remoteLook: (name: string) => {
    for (const r of remotes.values()) if (r.name === name) return toLook(r.state.look);
    return null;
  },
};

function grade(el: HTMLElement, v: number, good: number, mid: number, higherIsBetter = true) {
  const ok = higherIsBetter ? v >= good : v <= good;
  const meh = higherIsBetter ? v >= mid : v <= mid;
  el.className = ok ? "good" : meh ? "mid" : "bad";
}

function updateHud(now: number) {
  fpsFrames++;
  if (now - fpsT < 1000) return;
  fps = (fpsFrames * 1000) / (now - fpsT);
  fpsFrames = 0; fpsT = now;
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  netKBs = (net.bytesIn - netLast) / 1024;
  netLast = net.bytesIn;

  Object.assign(perf, {
    fps, frameP95: p95, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    ping: pingMs, players: remotes.size + (me ? 1 : 0), netKBs, quality,
  });
  $("pFps").textContent = fps.toFixed(0); grade($("pFps"), fps, 55, 30);
  $("pFrame").textContent = p95.toFixed(1) + " ms"; grade($("pFrame"), p95, 20, 34, false);
  $("pCalls").textContent = String(perf.drawCalls);
  $("pTris").textContent = (perf.triangles / 1000).toFixed(0) + "k";
  $("pPing").textContent = Number.isFinite(pingMs) ? pingMs.toFixed(0) + " ms" : "-";
  if (Number.isFinite(pingMs)) grade($("pPing"), pingMs, 60, 150, false);
  $("pPlayers").textContent = String(perf.players);
  $("pNet").textContent = netKBs.toFixed(1) + " KB/s";

  // Tự hạ chất lượng nếu FPS thấp 3 giây liên tục (giống PerformanceMonitor của drei).
  if (!autoLowered && quality === "high") {
    lowFpsSecs = fps < 40 ? lowFpsSecs + 1 : 0;
    if (lowFpsSecs >= 3) { quality = "low"; autoLowered = true; applyQuality(); console.info("[perf] FPS thấp → hạ chất lượng"); }
  }
}

// ---------- Vòng lặp ----------
const camPos = new THREE.Vector3(0, 5, -10);
const lookAt = new THREE.Vector3();
let last = performance.now();
let lastWhere = "";

function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  frameTimes.push(now - last);
  if (frameTimes.length > 120) frameTimes.shift();
  last = now;

  // 1) Di chuyển nhân vật của mình NGAY (client-side prediction); server chỉ sửa khi sai.
  if (me && customizing) {
    me.yaw = previewYaw;
  } else if (me) {
    let ix = 0, iz = 0;
    if (keys.has("w") || keys.has("arrowup")) iz += 1;
    if (keys.has("s") || keys.has("arrowdown")) iz -= 1;
    if (keys.has("a") || keys.has("arrowleft")) ix += 1;
    if (keys.has("d") || keys.has("arrowright")) ix -= 1;
    let vx = 0, vz = 0;
    if (ix || iz) {
      moveTarget = null;
      const len = Math.hypot(ix, iz);
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
      // forward = (fx, fz); left = (fz, -fx)
      vx = ((fx * iz + fz * ix) / len) * WALK_SPEED;
      vz = ((fz * iz - fx * ix) / len) * WALK_SPEED;
    } else if (moveTarget) {
      const dx = moveTarget.x - my.x, dz = moveTarget.z - my.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.1) moveTarget = null;
      else { const sp = Math.min(WALK_SPEED, d / dt); vx = (dx / d) * sp; vz = (dz / d) * sp; }
    }
    my.x = clamp(my.x + vx * dt, bounds.minX, bounds.maxX);
    my.z = clamp(my.z + vz * dt, bounds.minZ, bounds.maxZ);
    avatars.moveTo(me, my.x, my.z, dt);

    if (room && now - lastSent.t >= 1000 / SEND_HZ && (my.x !== lastSent.x || my.z !== lastSent.z)) {
      room.send("move", { x: my.x, z: my.z });
      lastSent = { x: my.x, z: my.z, t: now };
    }
  }

  // 2) Người khác: đọc vị trí đã nội suy (trễ INTERP_DELAY_MS) → chuyển động mượt.
  if (predict) predict.tick(now);
  for (const r of remotes.values()) {
    const x = (predict ? predict.value(r.state, "x") : r.state.x) / POS_SCALE;
    const z = (predict ? predict.value(r.state, "z") : r.state.z) / POS_SCALE;
    avatars.moveTo(r.avatar, x, z, dt);
  }

  // 3) Camera đi theo phía sau
  if (customizing && me) {
    // Camera đứng trước mặt nhân vật. Trên màn hình hẹp, bảng chọn chiếm nửa dưới
    // → nhìn thấp hơn để nhân vật nằm ở nửa trên; trên desktop lệch sang trái tránh bảng bên phải.
    const narrow = innerWidth <= 760;
    const d = narrow ? 4.4 : 3.6;
    const side = narrow ? 0 : 0.9; // dịch điểm nhìn sang phải → nhân vật lệch trái màn hình
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    camPos.set(my.x - fx * d, 1.7, my.z - fz * d);
    camera.position.lerp(camPos, 1 - Math.exp(-6 * dt));
    lookAt.set(my.x - fz * side, narrow ? 0.35 : 1.0, my.z + fx * side);
    camera.lookAt(lookAt);
  } else {
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const target = camPos.set(my.x - fx * 7.5, 4.4, my.z - fz * 7.5);
    camera.position.lerp(target, 1 - Math.exp(-8 * dt));
    lookAt.set(my.x + fx * 3, 1.3, my.z + fz * 3);
    camera.lookAt(lookAt);
  }

  avatars.update(dt, my.x, my.z);

  // 4) Nhãn tên & bong bóng chat chỉ cho người gần
  const people = [];
  if (me && !customizing) people.push({ key: myKey, name: myName, x: me.x, z: me.z, dist: 0, self: true });
  for (const r of remotes.values()) people.push({ key: r.key, name: r.name, x: r.avatar.x, z: r.avatar.z, dist: r.avatar.dist });
  labels.update(customizing ? [] : people);
  bubbles.update(now, (key) => (key === myKey ? me : remotes.get(key)?.avatar) ?? null);

  const st = nearestStall(market.slots, my.x, my.z);
  const where = `Gần ${st.name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())} (${st.code})`;
  if (where !== lastWhere) { $("where").textContent = where; lastWhere = where; }

  renderer.render(scene, camera);
  updateHud(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
