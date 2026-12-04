import type { Sql } from "./db/index.ts";
import type { AuthUser } from "./auth.ts";
import type { MePatch } from "./validate.ts";
import { ConflictError } from "./admin/errors.ts";
import { invalidateUser } from "./userCache.ts";

/** Báo lỗi khi đổi tên sau khi đã chốt (409). */
export const NAME_LOCKED = "Tên hiển thị đã được chọn và không đổi được nữa";

/**
 * Người dùng tự sửa tên hiển thị / trang phục của mình (PATCH /api/me).
 * Tên chỉ chọn MỘT lần (lần đầu vào chợ): giữ tên Google (confirmName) hoặc tự đặt (displayName) → name_confirmed = true,
 * sau đó không đổi được nữa (ConflictError). Chặn ngay trong câu UPDATE (`and not name_confirmed`) nên hai yêu cầu
 * đồng thời cũng không đổi được hai lần. Gửi lại đúng tên đang dùng thì coi như chốt tên đó.
 * Trả về user sau khi sửa và tên có thực sự đổi không (để nạp lại catalog nếu là người bán).
 */
export async function updateMe(sql: Sql, user: AuthUser, patch: MePatch): Promise<{ user: AuthUser; nameChanged: boolean }> {
  let displayName = user.displayName, nameConfirmed = user.nameConfirmed;
  if (patch.displayName !== undefined && patch.displayName !== user.displayName) {
    const [r] = await sql<{ display_name: string }[]>`
      update users set display_name = ${patch.displayName}, name_confirmed = true
      where id = ${user.id} and not name_confirmed
      returning display_name`;
    if (!r) throw new ConflictError(NAME_LOCKED);
    displayName = r.display_name;
    nameConfirmed = true;
  } else if (patch.displayName !== undefined || patch.confirmName === true) {
    await sql`update users set name_confirmed = true where id = ${user.id}`;
    nameConfirmed = true;
  }
  if (patch.look) await sql`update users set look = ${sql.json({ ...patch.look })} where id = ${user.id}`;
  invalidateUser(user.id);
  return {
    user: { ...user, displayName, nameConfirmed, look: patch.look ?? user.look },
    nameChanged: displayName !== user.displayName,
  };
}
