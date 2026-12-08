import { schema, t, type SchemaType } from "@colyseus/schema";
import { NO_STALL, POSE_STAND } from "../shared/config.ts";

/**
 * Ngoại hình: 15 trường uint8 (chỉ số vào bảng màu/kiểu trong shared/config.ts).
 * Chỉ được gửi khi người chơi vào phòng và khi đổi trang phục → gần như không tốn băng thông.
 */
export const Look = schema({
  hairStyle: t.uint8(),
  hairColor: t.uint8(),
  skin: t.uint8(),
  topType: t.uint8(),
  topColor: t.uint8(),
  pattern: t.uint8(),
  patternColor: t.uint8(),
  bottomType: t.uint8(),
  bottomColor: t.uint8(),
  shoeColor: t.uint8(),
  /** Túi mang theo (BAG_TYPES). Client cũ không gửi → sanitizeLook đặt túi đeo chéo. */
  bag: t.uint8(),
  /** Khuôn mặt (EYE_STYLES / BLUSH_TYPES / MOUTH_STYLES) và phụ kiện (ACCESSORIES); client cũ không gửi → 0. */
  eyes: t.uint8(),
  blush: t.uint8(),
  mouth: t.uint8(),
  accessory: t.uint8(),
}, "Look");
export type Look = SchemaType<typeof Look>;

/**
 * Mỗi người chỉ đồng bộ những gì thật sự cần.
 * x, z: int16 theo centimet (2 byte mỗi trường) thay vì float64 (8 byte).
 * Hướng mặt và đi/đứng yên được client tự suy ra từ chuyển động; chỉ tư thế ngồi (pose) là đồng bộ.
 */
export const Player = schema({
  name: t.string(),
  x: t.int16(),
  z: t.int16(),
  look: Look,
  /** Id sạp của người bán; NO_STALL (−1) = khách / không có sạp. Chỉ gửi khi vào tầm nhìn và khi đổi. */
  stall: t.int16().default(NO_STALL),
  /** POSE_STAND (0), POSE_SIT (1, ghế người bán), POSE_GROUND (2, ngồi bệt), POSE_LIE (3, nằm), POSE_DANCE (4), POSE_KNEEL (5, quỳ gối), POSE_HIPHOP (6), POSE_BAR (7), POSE_INCENSE (8, thắp hương). */
  pose: t.uint8().default(POSE_STAND),
  /**
   * Mốc nhịp nhảy (giờ server, ms) khi đang nhảy (isDancePose): bài nhảy tính từ mốc này. Nhảy một mình = lúc bấm;
   * "nhảy cùng" ai đó = chép điệu và mốc của họ → cùng phách với cả nhóm của họ.
   * Đang thắp hương (POSE_INCENSE): mốc bắt đầu kịch bản thắp hương (shared/incense.ts).
   */
  dance: t.float64(),
}, "Player");
export type Player = SchemaType<typeof Player>;

export const MarketState = schema({
  /**
   * `.view()`: mỗi client chỉ nhận những Player đã được thêm vào StateView của mình
   * (AOI — xem MarketRoom.aoiTick). Người ở xa không tốn băng thông.
   */
  players: t.map(Player).view(),
  /** Tổng số người trong chợ (gửi cho mọi người, không lọc theo tầm nhìn). */
  online: t.uint16(),
  /**
   * Trạng thái người bán theo sạp, gửi cho MỌI người (không .view()): khóa = id sạp (chuỗi),
   * 1 = đang dạo, 2 = đang ngồi; không có khóa = vắng. Chỉ đổi khi người bán vào/ra/ngồi/đứng (4–5 byte mỗi lần).
   */
  presence: t.map("uint8"),
}, "MarketState");
export type MarketState = SchemaType<typeof MarketState>;
