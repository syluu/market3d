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

/**
 * Tin đơn của sạp gửi đi đâu và tag ai: admin cho người bán tự khai (sellerWebhooks) → webhook của sạp;
 * không → webhook chung của chợ (marketWebhook). Luôn tag chủ sạp nếu đã biết ID Google (đăng nhập sau khi có cột google_id).
 */
export async function stallNotifyTarget(
  sql: Sql, stallId: number, s: { sellerWebhooks: boolean; marketWebhook: string | null },
): Promise<{ url: string | null; mention: string | null }> {
  const [r] = await sql<{ notify_webhook: string | null; google_id: string | null }[]>`
    select s.notify_webhook, u.google_id from stalls s left join users u on u.id = s.seller_id
    where s.id = ${stallId} and s.deleted_at is null`;
  if (!r) return { url: null, mention: null };
  return { url: s.sellerWebhooks ? r.notify_webhook : s.marketWebhook, mention: r.google_id };
}

/** ID Google của một người dùng (để tag chính họ trong tin gửi thử). */
export async function userGoogleId(sql: Sql, userId: string): Promise<string | null> {
  const [r] = await sql<{ google_id: string | null }[]>`select google_id from users where id = ${userId}`;
  return r?.google_id ?? null;
}
