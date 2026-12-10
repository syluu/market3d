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

/**
 * Tối đa người trong MỘT room "market". Vượt số này thì joinOrCreate mở room thứ hai và chợ bị tách đôi (hai nhóm không
 * thấy nhau, không tự gộp lại khi vắng) → đặt cao hơn hẳn số người dự kiến lúc đông nhất (~300 khi mở chợ). Nhờ AOI,
 * băng thông mỗi người không tăng theo số người trong room (shared/crowd.ts tự giảm tầm nhìn khi đông).
 */
export const MAX_CLIENTS = 600;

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
//
//   z âm  ←  CỔNG (GATE_Z) · lối vào · hàng 1 (z = 0) · hàng 2 · … · hàng cuối (streetLength) · CUỐI CHỢ (marketEndZ) · SÂN KHẤU  →  z dương
//
// Mỗi hàng có 2 ô: A (x âm, ô chẵn) và B (x dương, ô lẻ). Số hàng do catalog quyết định (shared/catalog.ts rowsFor):
// mặc định MIN_ROWS hàng; có sạp ở hàng xa hơn thì dãy dài thêm từng hàng một. Mọi thứ phụ thuộc chiều dài dãy
// (vùng đi, nền, cây, sân khấu) phải tính từ các hàm dưới đây, không tự cộng STALL_SPACING.

/** Chợ luôn có ít nhất chừng này hàng (5 hàng = 10 ô); thêm sạp ở ô xa hơn thì dãy dài ra theo từng hàng (2 ô). */
export const MIN_ROWS = 5;
export const STALL_SPACING = 6.5; // m giữa hai sạp
export const STALL_OFFSET_X = 8.6; // tâm sạp cách giữa lối đi
export const STREET_HALF_WIDTH = 5.2; // nửa bề rộng lối đi lát gạch

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** z của tâm hàng sạp cuối cùng (hàng đầu ở z = 0). */
export function streetLength(rows: number): number {
  return (rows - 1) * STALL_SPACING;
}

/** Vùng người chơi được đi (server kiểm tra), theo số hàng sạp hiện có. */
export function boundsForRows(rows: number): Bounds {
  return { minX: -6.2, maxX: 6.2, minZ: -6, maxZ: streetLength(rows) + 6 };
}

/**
 * Cuối chợ: mép cuối vùng đi được (sau hàng sạp cuối 6 m). Mọi thứ của chợ (sạp, cây hai bên) dừng ở đây;
 * phía sau (z > marketEndZ) để trống cho sân khấu, xem stageZone.
 */
export function marketEndZ(rows: number): number {
  return boundsForRows(rows).maxZ;
}

/** Chiều sâu khoảng trống dành cho sân khấu sau cuối chợ (m). Nền gạch luôn trải tới hết khoảng này. */
export const STAGE_ZONE_DEPTH = 36;
/** Nửa bề ngang khoảng trống sân khấu (cây hai bên chợ ở |x| ≥ 14). */
export const STAGE_ZONE_HALF_WIDTH = 16;

/**
 * Khoảng trống cuối chợ dành cho sân khấu (màn hình, loa, đèn). Đi theo số hàng: chợ dài ra thì khoảng này lùi theo.
 * Hiện chưa có gì ở đây và người chơi chưa đi vào được (vùng đi dừng ở marketEndZ); khi dựng sân khấu, mở rộng
 * boundsForRows nếu muốn cho người đứng xem.
 */
export function stageZone(rows: number): Bounds {
  const z0 = marketEndZ(rows);
  return { minX: -STAGE_ZONE_HALF_WIDTH, maxX: STAGE_ZONE_HALF_WIDTH, minZ: z0, maxZ: z0 + STAGE_ZONE_DEPTH };
}

/**
 * Cổng chào ở lối vào (z âm, sau chỗ xuất hiện), cách đầu chợ (z = −6) 18 m; đi qua cổng ra ngoài được (ENTRANCE_PATH).
 * Không phụ thuộc số hàng nên thêm/bớt sạp không dựng lại cổng.
 */
export const GATE_Z = -24;

/**
 * Lối qua cổng: từ đầu chợ (z = −6) đi qua giữa hai cột cổng ra tới hết lối lát đá ngoài cổng (gate.ts lát từ GATE_Z − 8).
 * Hẹp hơn khoảng giữa hai chân cột (mặt trong ±6.35) để không đi xuyên chân cột.
 */
export const ENTRANCE_PATH: Bounds = { minX: -5.2, maxX: 5.2, minZ: GATE_Z - 8, maxZ: -6 };

/**
 * Bàn thờ Thần Tài – Ông Địa (client/src/altar.ts): trong cổng, bên trái lối vào, quay mặt ra lối đi (hướng +x).
 * Mặt trước bệ ở x = ALTAR_X + 1; ALTAR_NOOK là chỗ đứng / quỳ lạy trước bàn thờ, kéo tới sát mép lối qua cổng để
 * đi vào được; thêm vào vùng đi. Thắp hương: shared/incense.ts.
 */
export const ALTAR_X = -9.7;
export const ALTAR_Z = -15;
export const ALTAR_NOOK: Bounds = { minX: ALTAR_X + 1.25, maxX: ENTRANCE_PATH.minX, minZ: ALTAR_Z - 1.6, maxZ: ALTAR_Z + 1.6 };

/**
 * Hòm công đức đầu chợ (client/src/donationBox.ts, chỉ hiện khi admin bật): đối diện bàn thờ, bên phải lối vào, mặt
 * nhìn ra lối đi (−x). DONATION_NOOK: chỗ đứng sát trước hòm (nối với lối đi). Hòm cạnh sân khấu: shared/stage.ts.
 */
export const DONATION_GATE = { x: 7.3, z: ALTAR_Z, yaw: -Math.PI / 2 };
export const DONATION_NOOK: Bounds = { minX: ENTRANCE_PATH.maxX, maxX: 6.45, minZ: ALTAR_Z - 1.1, maxZ: ALTAR_Z + 1.1 };

/**
 * Mép trong thảm cỏ dọc dãy sạp (client/src/scenery.ts). Toàn bộ nền lát giữa hai thảm cỏ, từ ngoài cổng tới cuối chợ,
 * đi được (trừ chỗ có vật: sạp, chân cổng, bàn thờ… — shared/stage.ts walkBlocks); cỏ thì không.
 */
export const LAWN_INNER_X = 11.6;
/** Nửa bề ngang nền lát đi được (chừa 0.3 m trước viền đá của thảm cỏ). */
export const PAVED_HALF_W = LAWN_INNER_X - 0.3;
/** Nền lát ngoài cổng đi được tới z này (mặt đất kéo tới GATE_Z − 30). */
export const OUTSIDE_GATE_Z = GATE_Z - 28;

/** Vùng đi mặc định (MIN_ROWS hàng). Server/client dùng boundsForRows(catalog.rows) khi đã có catalog. */
export const BOUNDS: Bounds = boundsForRows(MIN_ROWS);

/**
 * Lều xem bói Tarot (client/src/tarotTent.ts): bên phải đầu chợ, giữa gian ném vòng (z ≈ −9) và sạp hàng 1 (z = 0),
 * cửa lều quay ra lối đi (−x). TAROT_SPOT: chỗ khách đứng trước bàn (hướng +x, nhìn vào lều); TAROT_NOOK: phần trước
 * cửa lều nối với lối đi chợ (x ≤ BOUNDS.maxX) để bước vào được.
 */
export const TAROT_TENT = { x: 9.0, z: -5.0 };
export const TAROT_SPOT = { x: 7.0, z: TAROT_TENT.z, yaw: Math.PI / 2 };
export const TAROT_NOOK: Bounds = { minX: BOUNDS.maxX, maxX: 7.3, minZ: TAROT_TENT.z - 0.9, maxZ: TAROT_TENT.z + 0.9 };

// ---- Trang phục / ngoại hình ----
// Mọi lựa chọn là CHỈ SỐ vào bảng dưới đây → mỗi trường chỉ 1 byte trên mạng,
// và server chỉ cần kiểm tra chỉ số có nằm trong khoảng hay không.
export const SKIN_COLORS = [0xffe0c7, 0xf2c7a5, 0xe0a982, 0xc68863, 0x9a6545, 0x6e4630];
export const HAIR_COLORS = [0x1f1a17, 0x4a2e1f, 0x8a5a2b, 0xc9a25a, 0xe8d3a0, 0xa83a2c, 0x5b6fd6, 0xe86fa8];
export const CLOTH_COLORS = [
  0xffffff, 0x2b2f36, 0xf0735a, 0xe84d4d, 0xf2b33d, 0x3fb57b,
  0x2fb5c2, 0x4f8fe8, 0x24304a, 0x9b6ee8, 0xe85d9a, 0xb98a5a,
  0x8d9198, 0x5d6168, 0xe0912f,
  // Màu pastel (thêm sau): hồng phấn, đào, vàng bơ, xanh bạc hà, xanh da trời nhạt, tím oải hương, san hô nhạt, xanh baby.
  0xf8bbd0, 0xffd3b6, 0xfff1a8, 0xbdecc8, 0xb9dcf5, 0xd5c6f2, 0xffb3a7, 0xa8c8ff,
];
/** Chỉ số màu pastel đầu tiên trong CLOTH_COLORS (bảng chọn tách riêng nhóm pastel). */
export const PASTEL_FROM = 15;
export const SHOE_COLORS = [0xffffff, 0x2b2f36, 0x8a5a2b, 0xe84d4d, 0x4f8fe8, 0xf2b33d];
// Chỉ thêm vào CUỐI các bảng: chỉ số đã lưu (DB, localStorage) giữ nguyên nghĩa.
export const HAIR_STYLES = ["Ngắn", "Dài", "Búi", "Xù", "Đầu đinh", "Trọc", "Đuôi gà", "Tết đuôi sam", "Undercut", "Mào gà", "Hói", "Xoăn dài"];
/** Đầu trọc: kiểu duy nhất không có mesh tóc. Cố định số 5 (các kiểu thêm sau nằm sau nó, chỉ số đã lưu giữ nguyên nghĩa). */
export const HAIR_BALD = 5;
export const TOP_TYPES = ["Áo", "Váy", "Vest", "Bộ đồ", "Áo tu"];
export const TOP_SHIRT = 0;
export const TOP_DRESS = 1;
/** Áo vest: màu áo khoác = topColor, sơ mi trắng + cà vạt màu patternColor. */
export const TOP_SUIT = 2;
/** Bộ đồ đồng bộ: quần cùng màu và hoa văn với áo (đồ bộ, đồ tù, đồ thể thao…). */
export const TOP_SET = 3;
/** Áo tu sĩ: áo dài chấm gần mắt cá, tay áo dài. */
export const TOP_ROBE = 4;
export const PATTERNS = ["Trơn", "Sọc", "Chấm bi", "Caro", "Hoa", "Sọc dọc"];
export const BOTTOM_TYPES = ["Quần dài", "Quần short"];
/** Túi mang theo. Kiểu 0 (túi đeo chéo) là kiểu mọi nhân vật mang trước khi có lựa chọn này. */
export const BAG_TYPES = ["Túi đeo chéo", "Không mang", "Vali kéo", "Túi đeo ngực", "Ba lô"];
export const BAG_CROSS = 0;
export const BAG_NONE = 1;
export const BAG_SUITCASE = 2;
export const BAG_CHEST = 3;
export const BAG_BACKPACK = 4;
/** Khuôn mặt (chọn lần đầu vào chợ; lông mày và chớp mắt luôn có). */
export const EYE_STYLES = ["Thường", "To tròn"];
export const BLUSH_TYPES = ["Không", "Có"];
export const MOUTH_STYLES = ["Cười", "Cười mỉm", "Mèo :3", "Cười tươi"];
export const MOUTH_OPEN = 3;
/** Phụ kiện đội / đeo trên đầu. */
export const ACCESSORIES = ["Không", "Nơ", "Tai mèo", "Kính"];
export const ACC_NONE = 0;
export const ACC_BOW = 1;
export const ACC_CAT_EARS = 2;
export const ACC_GLASSES = 3;
/** Các trường khuôn mặt: chỉ chọn lần đầu (bảng "Đổi trang phục" về sau giữ nguyên). */
export const FACE_KEYS = ["eyes", "blush", "mouth"] as const;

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
  bag: number;
  eyes: number;
  blush: number;
  mouth: number;
  accessory: number;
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
  bag: BAG_TYPES.length,
  eyes: EYE_STYLES.length,
  blush: BLUSH_TYPES.length,
  mouth: MOUTH_STYLES.length,
  accessory: ACCESSORIES.length,
};
export const LOOK_KEYS = Object.keys(LOOK_LIMITS) as (keyof Look)[];
/** Trường thêm sau: dữ liệu cũ (DB, localStorage, client cũ) không có thì lấy giá trị này thay vì coi là sai. */
const LOOK_ADDED: Partial<Look> = { bag: BAG_CROSS, eyes: 0, blush: 0, mouth: 0, accessory: ACC_NONE };

/** Trả về Look hợp lệ, hoặc null nếu dữ liệu sai (server dùng để chặn dữ liệu bậy). */
export function sanitizeLook(input: unknown): Look | null {
  if (!input || typeof input !== "object") return null;
  const src = input as Record<string, unknown>;
  const out = {} as Look;
  for (const k of LOOK_KEYS) {
    const v = src[k] === undefined ? LOOK_ADDED[k] : src[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= LOOK_LIMITS[k]) return null;
    out[k] = v;
  }
  return out;
}

export function randomLook(): Look {
  const r = (n: number) => Math.floor(Math.random() * n);
  const look = {} as Look;
  for (const k of LOOK_KEYS) look[k] = r(LOOK_LIMITS[k]);
  // Ngẫu nhiên chỉ áo / váy thường và có tóc (vest, áo tu, đầu trọc để người chơi tự chọn hoặc chọn set).
  look.topType = r(2);
  look.hairStyle = r(HAIR_STYLES.length - 1);
  if (look.hairStyle >= HAIR_BALD) look.hairStyle++;
  // Đa số mặc đồ trơn cho tự nhiên.
  if (Math.random() < 0.55) look.pattern = 0;
  if (look.patternColor === look.topColor) look.patternColor = (look.topColor + 1) % CLOTH_COLORS.length;
  // Phụ kiện: đa số không đeo.
  if (Math.random() < 0.6) look.accessory = ACC_NONE;
  return look;
}

/**
 * Set đồ chọn nhanh trong bảng trang phục: ghi đè các trường trang phục, giữ nguyên màu da (và tóc nếu set không đổi).
 * Chỉ là cách điền sẵn Look — chọn xong vẫn sửa từng món được.
 */
const C_WHITE = 0, C_BLACK = 1, C_RED = 3, C_BLUE = 7, C_NAVY = 8, C_PINK = 10, C_GREY = 12, C_SAFFRON = 14;
const S_WHITE = 0, S_BLACK = 1, S_BROWN = 2;
export const OUTFIT_SETS: readonly { id: string; label: string; look: Partial<Look> }[] = [
  { id: "vest", label: "Vest", look: { topType: TOP_SUIT, topColor: C_NAVY, pattern: 0, patternColor: C_RED, bottomType: 0, bottomColor: C_BLACK, shoeColor: S_BROWN } },
  { id: "comple", label: "Comple", look: { topType: TOP_SUIT, topColor: C_BLACK, pattern: 0, patternColor: C_RED, bottomType: 0, bottomColor: C_BLACK, shoeColor: S_BLACK } },
  { id: "comple-xam", label: "Comple xám", look: { topType: TOP_SUIT, topColor: C_GREY, pattern: 0, patternColor: C_NAVY, bottomType: 0, bottomColor: C_GREY, shoeColor: S_BLACK } },
  { id: "tu-nhan", label: "Tù nhân", look: { topType: TOP_SET, topColor: C_WHITE, pattern: 5, patternColor: C_BLACK, bottomType: 0, shoeColor: S_BLACK, bag: BAG_NONE } },
  { id: "nha-su", label: "Nhà sư", look: { topType: TOP_ROBE, topColor: C_GREY, pattern: 0, bottomType: 0, bottomColor: C_GREY, shoeColor: S_BROWN, hairStyle: HAIR_BALD, bag: BAG_NONE } },
  { id: "ca-sa", label: "Áo cà sa", look: { topType: TOP_ROBE, topColor: C_SAFFRON, pattern: 0, bottomType: 0, bottomColor: C_SAFFRON, shoeColor: S_BROWN, hairStyle: HAIR_BALD, bag: BAG_NONE } },
  { id: "do-bo", label: "Đồ bộ", look: { topType: TOP_SET, topColor: C_PINK, pattern: 4, patternColor: C_WHITE, bottomType: 0, shoeColor: S_WHITE } },
  { id: "the-thao", label: "Thể thao", look: { topType: TOP_SET, topColor: C_BLUE, pattern: 0, bottomType: 1, shoeColor: S_WHITE } },
];

export const AWNING_COLORS = [0xf0735a, 0x4f8fe8, 0x3fb57b, 0xf2b33d, 0x2fb5c2, 0xe85d9a];

export function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Điểm xuất hiện ngẫu nhiên ở đầu dãy. */
/**
 * Chỗ xuất hiện khi vào chợ: ngoài cổng, cách cổng ~20 m. Camera mặc định nhìn theo +z (về phía chợ)
 * nên người mới vào thấy trọn cổng chào rồi mới đi vào.
 */
export function randomSpawn(): { x: number; z: number } {
  return { x: (Math.random() - 0.5) * 2 * SPAWN_HALF_W, z: GATE_Z - 26 + Math.random() * 9 };
}
/**
 * Nửa bề ngang sân xuất hiện ngoài cổng: rải rộng (≈ 18 × 9 m, cách cổng 17–26 m) để lúc mở chợ hàng trăm người vào cùng lúc không dồn
 * một chỗ. Client quay camera về giữa cổng (spawnCamYaw) nên đứng lệch hai bên vẫn thấy trọn cổng.
 */
export const SPAWN_HALF_W = 9;
/** Hướng camera lúc mới xuất hiện ở (x, z): nhìn về giữa cổng chào. */
export const spawnCamYaw = (x: number, z: number) => Math.atan2(0 - x, GATE_Z - z);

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
/** Quỳ gối chắp tay (như nhà sư), lâu lâu lạy một lạy; đi tiếp là đứng dậy. */
export const POSE_KNEEL = 5;
/** Nhảy hip hop / nhảy bar: như POSE_DANCE (nhịp từ Player.dance, nhảy cùng được), chỉ khác bài nhảy. */
export const POSE_HIPHOP = 6;
export const POSE_BAR = 7;
/** Đang thắp hương ở bàn thờ Thần Tài (shared/incense.ts): diễn theo kịch bản tính từ Player.dance; đi tiếp là thôi. */
export const POSE_INCENSE = 8;
/** Các tư thế đang nhảy: cùng cơ chế nhịp chung (Player.dance) và "nhảy cùng". */
export const isDancePose = (pose: number) => pose === POSE_DANCE || pose === POSE_HIPHOP || pose === POSE_BAR;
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
/** Có người vừa đặt mua ở sạp `stall` (id): người đứng gần sạp nghe tiếng thanh toán. */
export interface PurchaseMsg { stall: number }
/** Chỉ người cách mép trước quầy sạp trong chừng này (m) mới nghe tiếng thanh toán (server lọc, client giảm âm lượng theo khoảng cách). */
export const PURCHASE_SOUND_RADIUS = 18;
/** pose có mặt khi server đặt chỗ vì ngồi/đứng; client đổi tư thế cùng lúc với vị trí. */
export interface CorrectMsg { x: number; z: number; pose?: number }
