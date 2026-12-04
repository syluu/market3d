import type { Sql } from "../db/index.ts";
import { slotPosition, type Role } from "../../shared/catalog.ts";
import type { AdminUser } from "../../shared/admin.ts";
import { ValidationError, type UserPatch } from "../validate.ts";
import { NotFoundError } from "./errors.ts";
import { invalidateUser } from "../userCache.ts";

interface Row {
  id: string; email: string; display_name: string; role: Role; disabled: boolean;
  stall_id: number | null; slot: number | null;
}

const toAdminUser = (r: Row): AdminUser => ({
  id: r.id, email: r.email, displayName: r.display_name, role: r.role, disabled: r.disabled,
  stallId: r.stall_id, stallCode: r.slot === null ? null : slotPosition(r.slot).code,
});

const userQuery = (sql: Sql) => sql`
  select u.id, u.email, u.display_name, u.role, u.disabled, s.id as stall_id, s.slot
  from users u left join stalls s on s.seller_id = u.id and s.deleted_at is null`;

/** Tối đa 50 người, mới nhất trước. q rỗng = tất cả. */
export async function listUsers(sql: Sql, q: string): Promise<AdminUser[]> {
  const term = q.trim();
  const like = "%" + term.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await sql<Row[]>`
    ${userQuery(sql)}
    where ${term === ""} or u.email ilike ${like} or u.display_name ilike ${like}
    order by u.created_at desc limit 50`;
  return rows.map(toAdminUser);
}

export async function updateUser(sql: Sql, actorId: string, id: string, patch: UserPatch): Promise<AdminUser> {
  if (id === actorId && ((patch.role !== undefined && patch.role !== "admin") || patch.disabled === true)) {
    throw new ValidationError("Không thể tự bỏ quyền admin hoặc tự khóa chính mình");
  }
  await sql.begin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`select id from users where id = ${id} for update`;
    if (!u) throw new NotFoundError("Không có người dùng");
    if (patch.role !== undefined) {
      const [own] = await tx`select 1 from stalls where seller_id = ${id} and deleted_at is null`;
      const role: Role = patch.role === "admin" ? "admin" : own ? "seller" : "user";
      await tx`update users set role = ${role} where id = ${id}`;
    }
    if (patch.disabled !== undefined) await tx`update users set disabled = ${patch.disabled} where id = ${id}`;
  });
  // Đã ghi xong: yêu cầu kế tiếp của người này đọc lại từ DB (bị khóa → 403 ngay, không chờ hết hạn bộ đệm).
  invalidateUser(id);
  const [row] = await sql<Row[]>`${userQuery(sql)} where u.id = ${id}`;
  return toAdminUser(row);
}
