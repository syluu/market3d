// Cấu hình dùng chung cho server, client và bot.

export const SERVER_PORT = 2567;
export const ROOM_NAME = "market";

/** Tần số gửi patch state từ server (Hz). Chợ không cần 60 Hz. */
export const TICK_HZ = 15;
/** Client gửi vị trí của mình với cùng tần số. */
export const SEND_HZ = 15;
/** Độ trễ nội suy cho người khác (ms) — khoảng 1.5 tick. */
export const INTERP_DELAY_MS = 100;

/** Vị trí được lượng tử hóa thành int16 theo centimet (±327 m). */
export const POS_SCALE = 100;

export const WALK_SPEED = 4.2; // m/s
/** Tốc độ tối đa server chấp nhận (có dung sai cho jitter mạng). */
export const MAX_SPEED = 7.5;

export const MAX_CLIENTS = 250;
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

export const SHIRT_COLORS = [
  0xf0735a, 0x4f8fe8, 0x3fb57b, 0xf2b33d, 0x9b6ee8, 0xe85d9a, 0x2fb5c2, 0xeeeeee,
];
export const HAIR_COLORS = [0x4a2e1f, 0x1f1a17, 0x8a5a2b, 0xc9a25a, 0x6b3b2a];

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
