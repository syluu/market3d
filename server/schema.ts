import { schema, t, type SchemaType } from "@colyseus/schema";

/**
 * Mỗi người chỉ đồng bộ những gì thật sự cần.
 * x, z: int16 theo centimet (2 byte mỗi trường) thay vì float64 (8 byte).
 * Hướng mặt và trạng thái đi/đứng được client tự suy ra từ chuyển động.
 */
export const Player = schema({
  name: t.string(),
  x: t.int16(),
  z: t.int16(),
  shirt: t.uint8(),
  hair: t.uint8(),
}, "Player");
export type Player = SchemaType<typeof Player>;

export const MarketState = schema({
  players: t.map(Player),
}, "MarketState");
export type MarketState = SchemaType<typeof MarketState>;
