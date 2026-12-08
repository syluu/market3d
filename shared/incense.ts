import { ALTAR_X, ALTAR_Z } from "./config.ts";

/**
 * Thắp hương ở bàn thờ Thần Tài – Thổ Địa (client/src/altar.ts, mặt trước nhìn +x).
 *
 * Luồng: đứng gần bàn thờ → nút "Thắp hương" → client gửi "incense" → server giữ cho một CHỖ QUỲ còn trống
 * (INCENSE_SLOTS, xếp theo hàng: giữa chiếu trước rồi lần lượt hai bên, hết hàng đầu thì sang hàng sau) và trả
 * "incenseSlot" → nhân vật tự đi tới chỗ đó → tới nơi gửi "incenseGo" → server đặt Player.pose = POSE_INCENSE và
 * Player.dance = mốc bắt đầu (giờ server). Từ mốc đó mọi máy tự diễn cùng một kịch bản (incenseStep): bước lên lấy hương,
 * lùi về chỗ, quỳ xuống vái 3 vái, đứng dậy, bước lên cắm hương (lúc INCENSE_PLANT_T: hiệu ứng Thần Tài, tiền bay),
 * vái thêm một vái rồi lùi về chỗ. Không có tin nhắn nào thêm trong lúc diễn; hết INCENSE_DUR server cho đứng lại.
 */

/** Hiện nút "Thắp hương" khi đứng cách giữa chiếu trước bàn thờ trong chừng này (m). Server cho dư 1 m. */
export const INCENSE_RANGE = 5;
/** Giữ chỗ quỳ cho người vừa bấm trong chừng này ms để kịp đi tới; quá hạn mà chưa tới thì chỗ đó trống lại. */
export const INCENSE_RESERVE_MS = 12_000;
/**
 * Tới gần chỗ quỳ trong chừng này (m) thì server cho bắt đầu và tự đặt vào đúng chỗ (client không gửi bước nhảy vị trí).
 * Rộng hơn 1.5 m: đi tới mà có người đứng chắn thì client coi như đã tới khi còn cách < 1.5 m (crowd.ts / main.ts).
 */
export const INCENSE_ARRIVE = 1.6;

/** Giữa chiếu đỏ trước bàn thờ (chỗ đứng chuẩn để tính khoảng cách hiện nút). */
export const INCENSE_CENTER = { x: ALTAR_X + 1.95, z: ALTAR_Z };

/**
 * Chỗ quỳ: hai hàng song song với mặt bàn thờ, mỗi hàng 5 chỗ cách nhau 0.75 m. Thứ tự = thứ tự lấp chỗ:
 * giữa → trái → phải → ngoài trái → ngoài phải; hàng đầu (trên chiếu) đầy rồi mới sang hàng sau.
 * Tất cả nằm trong ALTAR_NOOK (vùng đi trước bàn thờ).
 */
const ROW_X = [ALTAR_X + 1.95, ALTAR_X + 2.85];
const ROW_DZ = [0, -0.75, 0.75, -1.5, 1.5];
export const INCENSE_SLOTS: readonly { x: number; z: number }[] = ROW_X.flatMap((x) => ROW_DZ.map((dz) => ({ x, z: ALTAR_Z + dz })));

/** Chỗ trống đầu tiên theo thứ tự lấp chỗ; −1 = hết chỗ. */
export function pickIncenseSlot(taken: ReadonlySet<number>): number {
  for (let i = 0; i < INCENSE_SLOTS.length; i++) if (!taken.has(i)) return i;
  return -1;
}

// ---- Kịch bản (giây tính từ mốc bắt đầu) ----
/** Mép bước lên sát bàn thờ để lấy / cắm hương (cách mặt trước bệ ~0.35 m). */
const FRONT_X = ALTAR_X + 1.35;
/** Mặt nhìn về điểm này (sau bàn thờ): người quỳ ở hai bên hơi xoay vào giữa. */
const FOCUS = { x: ALTAR_X - 3, z: ALTAR_Z };

const T_IN = 0.9, T_TAKE = 1.0, T_BACK = 0.9, T_KNEEL = 0.8, T_BOW = 2.2, BOWS = 3, T_UP = 0.8, T_PLANT = 1.2, T_VAI = 1.3;
const S1 = T_IN;                       // tới mép bàn thờ
const S2 = S1 + T_TAKE;                // lấy hương xong
const S3 = S2 + T_BACK;                // lùi về chỗ
const S4 = S3 + T_KNEEL;               // quỳ xong
const S5 = S4 + T_BOW * BOWS;          // vái xong 3 vái
const S6 = S5 + T_UP;                  // đứng dậy
const S7 = S6 + T_IN;                  // tới bát hương
const S8 = S7 + T_PLANT;               // cắm hương xong
const S9 = S8 + T_VAI;                 // vái thêm một vái
/** Tổng thời gian diễn (giây). */
export const INCENSE_DUR = S9 + T_BACK;
/** Lúc hương được cắm vào bát (giây): hiệu ứng Thần Tài bắt đầu. */
export const INCENSE_PLANT_T = S7 + T_PLANT / 2;
/** Lúc hương xuất hiện trên tay khi lấy (giây). */
const TAKE_T = S1 + T_TAKE / 2;
/** Khoảng thời gian quỳ vái (để test). */
export const INCENSE_KNEEL_SPAN = { from: S4, to: S5, bows: BOWS };

export interface IncenseStep {
  x: number; z: number; yaw: number;
  /** Tốc độ đi (m/s) để vung chân; 0 = đứng yên. */
  speed: number;
  /** 0 = đứng, 1 = quỳ hẳn. */
  kneel: number;
  /** Mức cúi vái 0..1. */
  bow: number;
  /** Mức với tay lên bàn thờ (lấy / cắm hương) 0..1. */
  reach: number;
  /** Mức chắp tay trước ngực 0..1. */
  join: number;
  /** Đang cầm nén hương. */
  holding: boolean;
}

const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const hump = (v: number) => (v <= 0 || v >= 1 ? 0 : Math.sin(v * Math.PI));
const bowCurve = (v: number) => (v <= 0 || v >= 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * v));

/**
 * Tư thế và vị trí ở giây `t` của người thắp hương có chỗ quỳ (ax, az). Hàm thuần, mọi máy tính ra như nhau.
 * Trước 0 và sau INCENSE_DUR: đứng yên ở chỗ quỳ.
 */
export function incenseStep(t: number, ax: number, az: number, out?: IncenseStep): IncenseStep {
  const o = out ?? { x: 0, z: 0, yaw: 0, speed: 0, kneel: 0, bow: 0, reach: 0, join: 0, holding: false };
  // Bước thẳng lên trước chỗ quỳ của mình để lấy / cắm hương: người quỳ cạnh nhau bước lên cũng không chụm vào nhau.
  const takeX = FRONT_X, takeZ = az;
  const plantX = FRONT_X, plantZ = az;
  o.x = ax; o.z = az; o.speed = 0; o.kneel = 0; o.bow = 0; o.reach = 0; o.join = 0; o.holding = false;
  const walk = (fx: number, fz: number, tx: number, tz: number, t0: number, len: number) => {
    const v = (t - t0) / len, w = smooth(v);
    o.x = fx + (tx - fx) * w; o.z = fz + (tz - fz) * w;
    o.speed = (Math.hypot(tx - fx, tz - fz) / len) * 1.5 * hump(v); // vận tốc của đường cong êm (đỉnh 1.5× trung bình)
  };
  if (t <= 0 || t >= INCENSE_DUR) { /* đứng ở chỗ */ }
  else if (t < S1) walk(ax, az, takeX, takeZ, 0, T_IN);
  else if (t < S2) {
    o.x = takeX; o.z = takeZ;
    o.reach = hump((t - S1) / T_TAKE);
    o.holding = t >= TAKE_T;
    o.join = o.holding ? smooth((t - TAKE_T) / (S2 - TAKE_T)) : 0;
  } else if (t < S3) { walk(takeX, takeZ, ax, az, S2, T_BACK); o.holding = true; o.join = 1; }
  else if (t < S4) { o.kneel = smooth((t - S3) / T_KNEEL); o.holding = true; o.join = 1; }
  else if (t < S5) { o.kneel = 1; o.holding = true; o.join = 1; o.bow = bowCurve(((t - S4) % T_BOW) / T_BOW); }
  else if (t < S6) { o.kneel = 1 - smooth((t - S5) / T_UP); o.holding = true; o.join = 1; }
  else if (t < S7) { walk(ax, az, plantX, plantZ, S6, T_IN); o.holding = true; o.join = 1; }
  else if (t < S8) {
    o.x = plantX; o.z = plantZ;
    o.reach = hump((t - S7) / T_PLANT);
    o.holding = t < INCENSE_PLANT_T;
    o.join = o.holding ? 1 - o.reach : 0;
  } else if (t < S9) {
    o.x = plantX; o.z = plantZ;
    const v = (t - S8) / T_VAI;
    o.join = hump(Math.min(1, v * 1.1));
    o.bow = bowCurve(v) * 0.6;
  } else walk(plantX, plantZ, ax, az, S9, T_BACK);
  o.yaw = Math.atan2(FOCUS.x - o.x, FOCUS.z - o.z);
  return o;
}
