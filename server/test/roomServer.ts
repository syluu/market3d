import { defineRoom, defineServer } from "colyseus";
import type { Application } from "express";
import { ROOM_NAME } from "../../shared/config.ts";
import { AuthError, type Auth, type AuthUser } from "../auth.ts";
import { MarketRoom } from "../MarketRoom.ts";
import { setStallOwners, world, type StallOwner } from "../world.ts";

/** Người dùng giả: token cố định → tài khoản cố định. Chỉ dùng cho test và server demo, không bao giờ trong server/index.ts. */
export interface FakeUser { token: string; userId: string; name: string; stallId: number | null; look?: AuthUser["look"] }

export function fakeAuth(users: FakeUser[]): Auth {
  const stub = {
    async userFromToken(token: string): Promise<AuthUser> {
      const u = users.find((x) => x.token === token);
      if (!u) throw new AuthError("Token giả không đúng");
      return {
        id: u.userId, email: `${u.userId}@test.local`, displayName: u.name, role: u.stallId ? "seller" : "user", staff: null,
        disabled: false, look: u.look ?? null, stallId: u.stallId, nameConfirmed: true,
      };
    },
  };
  return stub as unknown as Auth; // authorizeJoin chỉ gọi userFromToken
}

/** Dựng server Colyseus thật (room "market") với Auth giả; khách không token vẫn vào được. */
export async function startRoomServer(opts: {
  port: number; users: FakeUser[]; owners: Map<number, StallOwner>; express?: (app: Application) => void;
}) {
  world.auth = fakeAuth(opts.users);
  world.allowGuests = true;
  setStallOwners(opts.owners);
  const server = defineServer({ rooms: { [ROOM_NAME]: defineRoom(MarketRoom) }, express: opts.express });
  await server.listen(opts.port);
  return { url: `ws://localhost:${opts.port}`, stop: () => server.gracefullyShutdown(false) };
}
