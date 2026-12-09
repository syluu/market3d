import type { Bounds } from "../shared/config.ts";
import { slotPosition } from "../shared/catalog.ts";
import { stageLayout, walkSegment } from "../shared/stage.ts";

/**
 * Bot dạo chợ (admin bật trong Cài đặt): người chơi "giả" do server điều khiển, trông như người thật (tên, trang phục
 * ngẫu nhiên). Chỉ là một Player + Track trong MarketRoom, không có kết nối → AOI, nội suy, va chạm ở client dùng
 * như người thật; băng thông mỗi người vẫn bị chặn bởi AOI_MAX.
 *
 * File này chỉ có phần "não" (thuần, rng truyền vào để test): chọn điểm đến, bước đi. Room lo thêm / bớt bot.
 * Bot đi thẳng giữa các điểm trong lối đi (hình chữ nhật lồi, không vướng gì) nên không cần tìm đường;
 * lỡ bị chặn (vd. dãy vừa ngắn lại) thì sau 1 giây chọn đường khác.
 */

export type Rng = () => number;

/** Tên gọi ngắn như người thật; hết tên thì dùng "User + số". */
export const BOT_NAMES = [
  "Lan", "Nga", "Nam", "Thiện", "Hoa", "Mai", "Hương", "Linh", "Trang", "Thảo", "Hà", "Hạnh", "Hằng", "Hiền", "Huyền",
  "Hồng", "Loan", "Ly", "My", "Ngọc", "Nhung", "Oanh", "Phương", "Quyên", "Quỳnh", "Tâm", "Thu", "Thủy", "Trinh",
  "Tuyết", "Uyên", "Vân", "Vy", "Yến", "Anh", "Bình", "Châu", "Chi", "Dung", "Diệp", "Giang", "Hải", "Hiếu", "Hòa",
  "Hoàng", "Hùng", "Huy", "Khang", "Khánh", "Khoa", "Kiên", "Lâm", "Long", "Minh", "Nghĩa", "Nhân", "Phát", "Phong",
  "Phúc", "Quang", "Quân", "Sơn", "Tài", "Thắng", "Thành", "Thịnh", "Tiến", "Toàn", "Trí", "Trung", "Tuấn", "Tùng",
  "Việt", "Vinh", "Vũ", "Đạt", "Đức", "Dũng", "Duy", "Lộc", "Nhật", "Bảo", "Cường", "Hưng", "Kiệt", "Ngân", "Diễm",
  "Thư", "Trâm", "Xuân",
] as const;

/** Tên chưa bot nào dùng; hết tên thì "User <số>" (1–999, chưa dùng). */
export function botName(used: ReadonlySet<string>, rng: Rng): string {
  const free = BOT_NAMES.filter((n) => !used.has(n));
  if (free.length) return free[Math.floor(rng() * free.length)];
  for (let i = 0; i < 50; i++) {
    const n = `User ${1 + Math.floor(rng() * 999)}`;
    if (!used.has(n)) return n;
  }
  for (let i = 1; ; i++) if (!used.has(`User ${i}`)) return `User ${i}`;
}

/** Điểm dừng: tới nơi thì đứng `wait` giây (0 = đi tiếp ngay). */
export interface BotStop { x: number; z: number; wait: number }

export interface BotBrain {
  x: number;
  z: number;
  /** m/s, mỗi bot một nhịp (người đi dạo chậm hơn tốc độ chạy WALK_SPEED của người chơi). */
  speed: number;
  route: BotStop[];
  /** Giây còn đứng lại ở điểm vừa tới. */
  waitLeft: number;
  /** Giây đi mà gần như không nhích (bị chặn) → bỏ lộ trình, chọn lại. */
  stuck: number;
}

/** Những gì bot cần biết về chợ: lối đi chính, vùng đi được, số hàng, ô của các sạp có thật. */
export interface BotWorld {
  bounds: Bounds;
  walk: readonly Bounds[];
  rows: number;
  slots: readonly number[];
}

export const BOT_SPEED = { min: 1.8, max: 2.8 } as const;
/** Đứng xem sạp (giây). */
export const BOT_BROWSE = { min: 3, max: 10 } as const;
/** Đứng xem sân khấu (giây). */
export const BOT_STAGE = { min: 8, max: 25 } as const;
const STUCK_S = 1;

const between = (rng: Rng, a: number, b: number) => a + rng() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Chỗ xuất hiện: một điểm bất kỳ trong lối đi chính (bật bot là chợ đông ngay, không dồn ở cổng). */
export function botSpawn(w: BotWorld, rng: Rng): { x: number; z: number } {
  const b = w.bounds;
  return { x: between(rng, b.minX + 0.6, b.maxX - 0.6), z: between(rng, b.minZ + 1, b.maxZ - 1) };
}

export function newBot(w: BotWorld, rng: Rng): BotBrain {
  const at = botSpawn(w, rng);
  // Mới vào: đứng một chút như đang nhìn quanh, không đồng loạt bước đi cùng lúc.
  return { ...at, speed: between(rng, BOT_SPEED.min, BOT_SPEED.max), route: [], waitLeft: rng() * 3, stuck: 0 };
}

/**
 * Lộ trình kế tiếp:
 *  - 50%: ghé một sạp — ra phía bên sạp rồi bước ngang tới mép lối đi (bước cuối hướng vào sạp → nhân vật quay mặt vào quầy);
 *  - 30%: đi dọc chợ tới một điểm bất kỳ, đôi khi dừng lại một chút;
 *  - 10%: xuống sân trước sân khấu đứng xem;
 *  - 10%: ra đầu chợ (cổng, bàn thờ, hòm công đức).
 */
export function planRoute(w: BotWorld, rng: Rng, from?: { x: number; z: number }): BotStop[] {
  const b = w.bounds;
  // Đang ở sân trước sân khấu (rộng hơn lối đi): ra giữa miệng lối đi trước, đi chéo thẳng về có thể vướng góc.
  if (from && from.z > b.maxZ) return [{ x: between(rng, -3, 3), z: b.maxZ - 1, wait: 0 }, ...planRoute(w, rng)];
  const r = rng();
  if (r < 0.5) {
    const slot = w.slots.length ? w.slots[Math.floor(rng() * w.slots.length)] : Math.floor(rng() * w.rows * 2);
    const p = slotPosition(slot);
    const z = clamp(p.z + between(rng, -1.6, 1.6), b.minZ + 0.5, b.maxZ - 0.5);
    const edge = p.side > 0 ? b.maxX : b.minX;
    return [
      { x: p.side * between(rng, 0.5, 2.5), z, wait: 0 },
      { x: edge - p.side * between(rng, 0.4, 0.9), z, wait: between(rng, BOT_BROWSE.min, BOT_BROWSE.max) },
    ];
  }
  if (r < 0.8) {
    return [{ x: between(rng, -3.5, 3.5), z: between(rng, b.minZ + 1, b.maxZ - 1), wait: rng() < 0.3 ? between(rng, 1, 5) : 0 }];
  }
  if (r < 0.9) {
    const L = stageLayout(w.rows);
    return [
      { x: between(rng, -3, 3), z: L.z0 - 1, wait: 0 },
      { x: between(rng, -8, 8), z: between(rng, L.z0 + 3, L.stepsZ - 2), wait: between(rng, BOT_STAGE.min, BOT_STAGE.max) },
    ];
  }
  return [{ x: between(rng, -4, 4), z: between(rng, b.minZ + 0.5, b.minZ + 3), wait: between(rng, 1, 5) }];
}

/** Một nhịp: đứng chờ, hoặc đi về điểm dừng kế tiếp (không ra khỏi vùng đi được). */
export function stepBot(bot: BotBrain, w: BotWorld, dt: number, rng: Rng): void {
  if (bot.waitLeft > 0) { bot.waitLeft -= dt; return; }
  if (!bot.route.length) bot.route = planRoute(w, rng, bot);
  const t = bot.route[0];
  const dx = t.x - bot.x, dz = t.z - bot.z;
  const d = Math.hypot(dx, dz);
  const step = bot.speed * dt;
  const want = d <= step ? { x: t.x, z: t.z } : { x: bot.x + (dx / d) * step, z: bot.z + (dz / d) * step };
  const next = walkSegment(w.walk, bot.x, bot.z, want.x, want.z);
  const moved = Math.hypot(next.x - bot.x, next.z - bot.z);
  bot.x = next.x; bot.z = next.z;
  if (d <= step && moved >= d - 1e-6) {
    bot.route.shift();
    bot.waitLeft = t.wait;
    bot.stuck = 0;
    return;
  }
  if (moved < Math.min(step, d) * 0.3) {
    bot.stuck += dt;
    if (bot.stuck >= STUCK_S) { bot.route = []; bot.stuck = 0; }
  } else bot.stuck = 0;
}
