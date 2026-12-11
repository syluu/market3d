import type { Sql } from "../db/index.ts";
import type { PendingCounts } from "../../shared/admin.ts";

/** Số việc đang chờ admin / cộng tác viên (nhãn tab). Chỉ đọc DB, một câu truy vấn. */
export async function pendingCounts(sql: Sql): Promise<PendingCounts> {
  const [r] = await sql<PendingCounts[]>`
    select
      (select count(*)::int from stalls where deleted_at is null and banner_pending_path is not null) as banners,
      (select count(*)::int from stall_requests where status = 'pending') as rentals,
      (select count(*)::int from donations where status = 'claimed') as donations,
      (select count(*)::int from orders where status = 'claimed') as orders,
      (select count(*)::int from auction_lots where pay_status = 'claimed' or status = 'pending') as auctions`;
  return { banners: r.banners, rentals: r.rentals, donations: r.donations, orders: r.orders, auctions: r.auctions };
}
