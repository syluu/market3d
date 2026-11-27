// Cấu hình dùng chung cho server, client và bot.

export const SERVER_PORT = 2567;
export const ROOM_NAME = "market";

/**
 * Tần số gửi patch state từ server (Hz). Người đi bộ trong chợ chỉ cần 10 Hz + nội suy
 * là đủ mượt; so với 15 Hz tiết kiệm ~33% băng thông và CPU (quan trọng với Render Free 0.1 CPU).
 */
export const TICK_HZ = 10;
/** Client gửi vị trí của mình với cùng tần số. */
export const SEND_HZ = 10;
/** Độ trễ nội suy cho người khác (ms) — khoảng 1.5 tick. */
export const INTERP_DELAY_MS = 150;

/** Vị trí được lượng tử hóa thành int16 theo centimet (±327 m). */
export const POS_SCALE = 100;

export const WALK_SPEED = 4.2; // m/s
/** Tốc độ tối đa server chấp nhận (có dung sai cho jitter mạng). */
export const MAX_SPEED = 7.5;

export const MAX_CLIENTS = 250;

// ---- AOI (interest management): mỗi người chỉ nhận dữ liệu của người ở gần ----
/** Vào tầm nhìn khi gần hơn AOI_ENTER (m)… */
export const AOI_ENTER = 26;
/** …và chỉ rời tầm nhìn khi xa hơn AOI_EXIT (m). Khoảng chênh tránh nhấp nháy ở mép. */
export const AOI_EXIT = 31;
/**
 * Mỗi người thấy tối đa AOI_MAX người gần nhất (chợ đông thì không cần thấy cả 100 người).
 * Đây là giới hạn chính cho băng thông: ~AOI_MAX × 10 Hz × ~9 byte.
 */
export const AOI_MAX = 30;
/** Số lần tính lại tầm nhìn mỗi giây trên server. */
export const AOI_HZ = 4;
/** Giây chờ client kết nối lại khi rớt mạng trước khi xóa nhân vật. */
export const RECONNECT_SECONDS = 15;
export const CHAT_RADIUS = 14; // m — "nói với người đứng gần"
export const CHAT_MAX_LEN = 120;

// ---- Bố cục chợ: một dãy hàng dài, sạp hai bên lối đi ----
export const STALLS_PER_SIDE = 12;
export const STALL_SPACING = 6.5; // m giữa hai sạp
export const STALL_OFFSET_X = 8.6; // tâm sạp cách giữa lối đi
export const STREET_HALF_WIDTH = 5.2; // nửa bề rộng lối đi lát gạch

/** Vùng người chơi được đi (server kiểm tra). */
export const BOUNDS = {
  minX: -6.2,
  maxX: 6.2,
  minZ: -6,
  maxZ: (STALLS_PER_SIDE - 1) * STALL_SPACING + 6,
};

// ---- Trang phục / ngoại hình ----
// Mọi lựa chọn là CHỈ SỐ vào bảng dưới đây → mỗi trường chỉ 1 byte trên mạng,
// và server chỉ cần kiểm tra chỉ số có nằm trong khoảng hay không.
export const SKIN_COLORS = [0xffe0c7, 0xf2c7a5, 0xe0a982, 0xc68863, 0x9a6545, 0x6e4630];
export const HAIR_COLORS = [0x1f1a17, 0x4a2e1f, 0x8a5a2b, 0xc9a25a, 0xe8d3a0, 0xa83a2c, 0x5b6fd6, 0xe86fa8];
export const CLOTH_COLORS = [
  0xffffff, 0x2b2f36, 0xf0735a, 0xe84d4d, 0xf2b33d, 0x3fb57b,
  0x2fb5c2, 0x4f8fe8, 0x24304a, 0x9b6ee8, 0xe85d9a, 0xb98a5a,
];
export const SHOE_COLORS = [0xffffff, 0x2b2f36, 0x8a5a2b, 0xe84d4d, 0x4f8fe8, 0xf2b33d];
export const HAIR_STYLES = ["Ngắn", "Dài", "Búi", "Xù", "Đầu đinh"];
export const TOP_TYPES = ["Áo", "Váy"];
export const PATTERNS = ["Trơn", "Sọc", "Chấm bi", "Caro", "Hoa"];
export const BOTTOM_TYPES = ["Quần dài", "Quần short"];

export interface Look {
  hairStyle: number;
  hairColor: number;
  skin: number;
  topType: number;
  topColor: number;
  pattern: number;
  patternColor: number;
  bottomType: number;
  bottomColor: number;
  shoeColor: number;
}

/** Số lựa chọn của từng trường — dùng để kiểm tra và random. */
export const LOOK_LIMITS: Record<keyof Look, number> = {
  hairStyle: HAIR_STYLES.length,
  hairColor: HAIR_COLORS.length,
  skin: SKIN_COLORS.length,
  topType: TOP_TYPES.length,
  topColor: CLOTH_COLORS.length,
  pattern: PATTERNS.length,
  patternColor: CLOTH_COLORS.length,
  bottomType: BOTTOM_TYPES.length,
  bottomColor: CLOTH_COLORS.length,
  shoeColor: SHOE_COLORS.length,
};
export const LOOK_KEYS = Object.keys(LOOK_LIMITS) as (keyof Look)[];

/** Trả về Look hợp lệ, hoặc null nếu dữ liệu sai (server dùng để chặn dữ liệu bậy). */
export function sanitizeLook(input: unknown): Look | null {
  if (!input || typeof input !== "object") return null;
  const src = input as Record<string, unknown>;
  const out = {} as Look;
  for (const k of LOOK_KEYS) {
    const v = src[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= LOOK_LIMITS[k]) return null;
    out[k] = v;
  }
  return out;
}

export function randomLook(): Look {
  const r = (n: number) => Math.floor(Math.random() * n);
  const look = {} as Look;
  for (const k of LOOK_KEYS) look[k] = r(LOOK_LIMITS[k]);
  // Đa số mặc đồ trơn cho tự nhiên.
  if (Math.random() < 0.55) look.pattern = 0;
  if (look.patternColor === look.topColor) look.patternColor = (look.topColor + 1) % CLOTH_COLORS.length;
  return look;
}

const STALL_NAMES = [
  "SẠP CỦA TRAVIS TRƯỜNG", "SẠP CỦA ANH NGÔ TUẤN", "IPHONE & ĐIỆN THOẠI", "DNIC STORE",
  "LAPTOP CŨ GIÁ TỐT", "PHỤ KIỆN MINH ANH", "TAI NGHE & LOA", "SẠP THANH NGỌC",
  "MÁY ẢNH CŨ", "ĐỒNG HỒ THÔNG MINH", "BÀN PHÍM CƠ", "SẠC & CÁP", "MACBOOK ZIN",
  "SẠP CHỊ HƯƠNG", "GAMING GEAR", "ỐP LƯNG XINH", "MÁY TÍNH BẢNG", "LINH KIỆN PC",
  "SẠP BẢO NAM", "MÀN HÌNH CŨ", "ĐIỆN THOẠI CỔ", "SẠP CÔ BA", "LOA BLUETOOTH", "CHUỘT & PAD",
];

export const AWNING_COLORS = [0xf0735a, 0x4f8fe8, 0x3fb57b, 0xf2b33d, 0x2fb5c2, 0xe85d9a];

export interface StallDef {
  id: number;
  x: number;
  z: number;
  /** -1 = bên trái (x âm), 1 = bên phải */
  side: -1 | 1;
  name: string;
  code: string;
  awning: number;
}

export const STALLS: StallDef[] = (() => {
  const list: StallDef[] = [];
  let id = 0;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < STALLS_PER_SIDE; i++) {
      list.push({
        id,
        x: side * STALL_OFFSET_X,
        z: i * STALL_SPACING,
        side,
        name: STALL_NAMES[id % STALL_NAMES.length],
        code: `${side < 0 ? "A" : "B"}${String(i + 1).padStart(2, "0")}`,
        awning: AWNING_COLORS[(id * 7 + side + 6) % AWNING_COLORS.length],
      });
      id++;
    }
  }
  return list;
})();

export function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Điểm xuất hiện ngẫu nhiên ở đầu dãy. */
export function randomSpawn(): { x: number; z: number } {
  return { x: (Math.random() - 0.5) * 8, z: -3 + Math.random() * 6 };
}

// ---- Kiểu message ----
export interface MoveMsg { x: number; z: number }
export interface ChatMsg { from: string; text: string }
export interface CorrectMsg { x: number; z: number }
