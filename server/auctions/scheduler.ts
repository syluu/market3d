import type { Sql } from "../db/index.ts";
import { closeResult, effectiveStart, payCode, type LotResult } from "../../shared/auction.ts";
import type { AuctionChain } from "../../shared/settings.ts";

export interface TickConfig { resultSec: number; chain: AuctionChain }

export interface TickResult {
  closed: { id: number; result: LotResult; winnerId: string | null }[];
  started: { id: number; title: string }[];
  /** Lần tới cần chạy (ms, giờ server): món live hết giờ hoặc món kế tiếp tới giờ mở. null = không có gì đang chờ. */
  nextAt: number | null;
}

/**
 * Một nhịp của bộ lập lịch. Mọi thứ đọc lại từ DB nên chạy lại bao nhiêu lần cũng đúng (khởi động lại server giữa phiên thì
 * nhịp đầu tiên chốt món đã quá giờ và mở món kế tiếp):
 *  1. món live đã tới giờ kết thúc → chốt (người dẫn thắng / không ai trả / chưa đạt giá sàn); bật nối tiếp tự động thì đặt
 *     giờ mở của món kế tiếp = lúc chốt + khoảng nghỉ (nếu sớm hơn giờ hẹn của nó);
 *  2. không còn món live → mở món scheduled sớm nhất đã tới giờ mở thực tế (giờ hẹn, nhưng không sớm hơn lúc món trước chốt
 *     + khoảng hiện kết quả).
 * Index auction_one_live bảo đảm không bao giờ có hai món live. Giả định một process server (như rate limit, presence).
 */
export async function auctionTick(sql: Sql, cfg: TickConfig, nowMs: number, graceMs = 0): Promise<TickResult> {
  const now = new Date(nowMs);
  // Chỉ chốt khi đã quá giờ kết thúc graceMs: lượt trả server nhận trước giờ kết thúc (đang chờ đăng nhập / kết nối DB) vẫn
  // kịp ghi. Giờ chốt (ended_at) vẫn là giờ kết thúc.
  const dueAt = new Date(nowMs - Math.max(0, graceMs));
  const out: TickResult = { closed: [], started: [], nextAt: null };

  await sql.begin(async (tx) => {
    // Khóa dòng: lượt trả đang chạy (cũng khóa dòng này) xong trước; nếu nó cộng giờ thì điều kiện ends_at được xét lại.
    const due = await tx<{ id: number; ends_at: Date; bid_count: number; current_price: number | null; reserve_price: number | null; leader_id: string | null }[]>`
      select id, ends_at, bid_count, current_price, reserve_price, leader_id from auction_lots
      where status = 'live' and ends_at <= ${dueAt} for update`;
    for (const l of due) {
      const result = closeResult({ bidCount: l.bid_count, currentPrice: l.current_price, reservePrice: l.reserve_price });
      const sold = result === "sold";
      await tx`
        update auction_lots set status = 'ended', ended_at = ends_at, result = ${result}, updated_at = ${now},
          winner_id = ${sold ? l.leader_id : null}, final_price = ${sold ? l.current_price : null},
          pay_status = ${sold ? "unpaid" : null}, pay_code = ${sold ? payCode(l.id) : null}
        where id = ${l.id}`;
      out.closed.push({ id: l.id, result, winnerId: sold ? l.leader_id : null });
      if (cfg.chain.enabled) {
        const at = new Date(l.ends_at.getTime() + cfg.chain.gapSec * 1000);
        await tx`
          update auction_lots set starts_at = least(starts_at, ${at}), updated_at = ${now}
          where id = (select id from auction_lots where status = 'scheduled' order by starts_at, sort, id limit 1)`;
      }
    }
  });

  const [live] = await sql<{ ends_at: Date }[]>`select ends_at from auction_lots where status = 'live'`;
  if (live) { out.nextAt = live.ends_at.getTime() + Math.max(0, graceMs); return out; }

  const lastEnded = await lastEndedAt(sql);
  const [next] = await sql<{ id: number; starts_at: Date }[]>`
    select id, starts_at from auction_lots where status = 'scheduled' order by starts_at, sort, id limit 1`;
  if (!next) return out;
  const startAt = effectiveStart(next.starts_at.getTime(), lastEnded, cfg.resultSec);
  if (startAt > nowMs) { out.nextAt = startAt; return out; }

  try {
    const [s] = await sql<{ id: number; title: string; ends_at: Date }[]>`
      update auction_lots set status = 'live', started_at = ${now},
        ends_at = ${now}::timestamptz + make_interval(secs => duration_sec), updated_at = ${now}
      where id = ${next.id} and status = 'scheduled' returning id, title, ends_at`;
    if (s) { out.started.push({ id: s.id, title: s.title }); out.nextAt = s.ends_at.getTime() + Math.max(0, graceMs); }
  } catch (e) {
    if ((e as { code?: string }).code !== "23505") throw e; // đã có món live (process khác vừa mở): nhịp sau xét lại
    out.nextAt = nowMs + 1000;
  }
  return out;
}

/** Lúc món gần nhất chốt / bị hủy khi đang live (ms), null = chưa có. */
export async function lastEndedAt(sql: Sql): Promise<number | null> {
  const [r] = await sql<{ t: Date | null }[]>`select max(ended_at) as t from auction_lots`;
  return r?.t ? r.t.getTime() : null;
}
