import type { Sql } from "./db/index.ts";
import type { AuthUser } from "./auth.ts";
import type { MePatch } from "./validate.ts";

/**
 * Người dùng tự sửa tên hiển thị / trang phục của mình (PATCH /api/me).
 * Đổi tên hoặc confirmName → name_confirmed = true (không hỏi lại lần sau).
 * Trả về user sau khi sửa và tên có thực sự đổi không (để nạp lại catalog nếu là người bán).
 */
export async function updateMe(sql: Sql, user: AuthUser, patch: MePatch): Promise<{ user: AuthUser; nameChanged: boolean }> {
  const confirm = patch.displayName !== undefined || patch.confirmName === true;
  const [row] = await sql<{ display_name: string; name_confirmed: boolean }[]>`
    update users set
      display_name = ${patch.displayName ?? sql`display_name`},
      name_confirmed = name_confirmed or ${confirm}
      ${patch.look ? sql`, look = ${sql.json({ ...patch.look })}` : sql``}
    where id = ${user.id}
    returning display_name, name_confirmed`;
  if (!row) throw new Error(`Không có user ${user.id}`);
  return {
    user: { ...user, displayName: row.display_name, nameConfirmed: row.name_confirmed, look: patch.look ?? user.look },
    nameChanged: row.display_name !== user.displayName,
  };
}
