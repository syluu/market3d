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
/** Độ dài tối đa tên hiển thị trên đầu nhân vật. */
export const NAME_MAX_LEN = 24;

// ---- Bố cục chợ: một dãy hàng dài, sạp hai bên lối đi ----
export const STALLS_PER_SIDE = 12;
export const STALL_SPACING = 6.5; // m giữa hai sạp
export const STALL_OFFSET_X = 8.6; // tâm sạp cách giữa lối đi
export const STREET_HALF_WIDTH = 5.2; // nửa bề rộng lối đi lát gạch

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** Vùng người chơi được đi (server kiểm tra), theo số hàng sạp hiện có. */
export function boundsForRows(rows: number): Bounds {
  return { minX: -6.2, maxX: 6.2, minZ: -6, maxZ: (rows - 1) * STALL_SPACING + 6 };
}

/** Vùng đi mặc định (12 hàng). Server/client dùng boundsForRows(catalog.rows) khi đã có catalog. */
export const BOUNDS: Bounds = boundsForRows(STALLS_PER_SIDE);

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

export const AWNING_COLORS = [0xf0735a, 0x4f8fe8, 0x3fb57b, 0xf2b33d, 0x2fb5c2, 0xe85d9a];

export function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Điểm xuất hiện ngẫu nhiên ở đầu dãy. */
export function randomSpawn(): { x: number; z: number } {
  return { x: (Math.random() - 0.5) * 8, z: -3 + Math.random() * 6 };
}

// ---- Mã lỗi khi server từ chối vào phòng (onAuth) ----
/** Chưa đăng nhập / phiên hỏng / tài khoản bị khóa → client hiện lại nút đăng nhập, không thử lại. */
export const JOIN_AUTH_REJECTED = 4401;
/** Server không kiểm tra được đăng nhập (JWKS/mạng) → client thử lại sau. */
export const JOIN_AUTH_UNAVAILABLE = 4503;

// ---- Người bán trong chợ ----
/** Player.stall của khách và người không có sạp. */
export const NO_STALL = -1;
export const POSE_STAND = 0;
export const POSE_SIT = 1;
/** Ngồi bệt xuống đất / nằm: tư thế do động tác (shared/emotes.ts), ở đâu cũng được, đi tiếp là đứng dậy. */
export const POSE_GROUND = 2;
export const POSE_LIE = 3;
/** Nhảy múa liên tục (emotePose.ts), nhịp tính từ Player.dance; đi tiếp là dừng. */
export const POSE_DANCE = 4;
/**
 * Giá trị trong MarketState.presence (không có khóa = vắng): 1 = trong chợ, đang dạo; 2 = đang ngồi ở sạp;
 * 3 = không ở trong chợ nhưng đang mở trang quản lý /seller (online). Ở trong chợ luôn thắng 3.
 */
export const PRESENCE_AWAY = 1;
export const PRESENCE_SEATED = 2;
export const PRESENCE_ONLINE = 3;
/** Trang /seller đang mở và đang hiện thì gửi POST /api/seller/presence mỗi chừng này ms… */
export const SELLER_PING_MS = 30_000;
/** …server coi người bán online tới chừng này ms sau lần ping cuối (bỏ lỡ một lần ping vẫn còn online). */
export const SELLER_ONLINE_TTL_MS = 75_000;
/** Mã đóng kết nối khi cùng người bán vào phòng ở tab khác → client không tự vào lại. */
export const JOIN_REPLACED = 4409;
export const MSG_REPLACED = "Bạn đã vào chợ ở tab khác";

// ---- Kiểu message ----
export interface MoveMsg { x: number; z: number }
export interface ChatMsg { from: string; text: string }
/** Động tác ngắn / bong bóng cảm xúc của người khác (server chỉ gửi cho người đang nhìn thấy họ). */
export interface EmoteMsg { from: string; id: number }
/** Trả lời ping: t = mốc client gửi (performance.now), s = giờ server (Date.now) để đồng bộ nhịp nhảy. */
export interface PongMsg { t: number; s: number }
/** Xin nhảy cùng người `with` (sessionId đang nhảy, mình đang nhìn thấy): lấy mốc nhịp của họ. */
export interface DanceMsg { with: string }
/** pose có mặt khi server đặt chỗ vì ngồi/đứng; client đổi tư thế cùng lúc với vị trí. */
export interface CorrectMsg { x: number; z: number; pose?: number }
