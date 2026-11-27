import { schema, t, type SchemaType } from "@colyseus/schema";

/**
 * Ngoại hình: 10 trường uint8 (chỉ số vào bảng màu/kiểu trong shared/config.ts).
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
}, "Look");
export type Look = SchemaType<typeof Look>;

/**
 * Mỗi người chỉ đồng bộ những gì thật sự cần.
 * x, z: int16 theo centimet (2 byte mỗi trường) thay vì float64 (8 byte).
 * Hướng mặt và trạng thái đi/đứng được client tự suy ra từ chuyển động.
 */
export const Player = schema({
  name: t.string(),
  x: t.int16(),
  z: t.int16(),
  look: Look,
}, "Player");
export type Player = SchemaType<typeof Player>;

export const MarketState = schema({
  players: t.map(Player),
}, "MarketState");
export type MarketState = SchemaType<typeof MarketState>;
