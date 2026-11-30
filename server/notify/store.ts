import type { Sql } from "../db/index.ts";
import { NotFoundError } from "../admin/errors.ts";

/** Webhook Google Chat của sạp (null = chưa khai). */
export async function getStallWebhook(sql: Sql, stallId: number): Promise<string | null> {
  const [r] = await sql<{ notify_webhook: string | null }[]>`
    select notify_webhook from stalls where id = ${stallId} and deleted_at is null`;
  if (!r) throw new NotFoundError("Không có sạp");
  return r.notify_webhook;
}

/** url đã kiểm tra bằng parseChatWebhook; null = xoá. */
export async function setStallWebhook(sql: Sql, stallId: number, url: string | null): Promise<string | null> {
  const rows = await sql`update stalls set notify_webhook = ${url} where id = ${stallId} and deleted_at is null returning id`;
  if (!rows.length) throw new NotFoundError("Không có sạp");
  return url;
}
