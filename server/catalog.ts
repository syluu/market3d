import { createHash } from "node:crypto";
import { sanitizeLook } from "../shared/config.ts";
import {
  EMPTY_CATALOG, isCategory, rowsFor,
  type Catalog, type CatalogStall, type ProductView, type StallDetail,
} from "../shared/catalog.ts";
import type { Sql } from "./db/index.ts";
import type { StallOwner } from "./world.ts";
import { loadSettings } from "./settings.ts";
import { publicSettings, type BotSettings } from "../shared/settings.ts";
import { acceptsOrders } from "../shared/orders.ts";

interface StallRow {
  id: number; slot: number; name: string; awning_color: number; banner_path: string | null;
  version: number; seller_name: string | null; seller_look: unknown;
  seller_id: string | null;
  pay_bank: string | null; pay_account: string | null; pay_name: string | null;
}

/** Như ảnh menu/sản phẩm: base rỗng (chạy local không có Supabase) thì trả nguyên đường dẫn trong DB. */
const url = (base: string, path: string | null) => (path ? base + path : null);

function toStall(r: StallRow, base: string, counter: CatalogStall["counter"]): CatalogStall {
  return {
    id: r.id,
    slot: r.slot,
    name: r.name,
    awningColor: r.awning_color,
    seller: r.seller_name === null ? null : { name: r.seller_name, look: sanitizeLook(r.seller_look) },
    bannerUrl: url(base, r.banner_path),
    counter,
    version: r.version,
    acceptsOrders: acceptsOrders({ sellerId: r.seller_id, payBank: r.pay_bank, payAccount: r.pay_account, payName: r.pay_name }),
  };
}

const stallColumns = (sql: Sql) => sql`
  s.id, s.slot, s.name, s.awning_color, s.banner_path, s.version, s.seller_id,
  s.pay_bank, s.pay_account, s.pay_name,
  u.display_name as seller_name, u.look as seller_look`; // pay_*: chỉ để tính acceptsOrders, không gửi ra ngoài

export async function loadCatalogAndOwners(sql: Sql, imageBase: string): Promise<{ catalog: Catalog; owners: Map<number, StallOwner>; bots: BotSettings }> {
  const rows = await sql<StallRow[]>`
    select ${stallColumns(sql)}
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null
    order by s.slot`;
  const items = await sql<{ id: number; stall_id: number; category: string; image: string | null }[]>`
    select p.id, p.stall_id, p.category, p.image_paths[1] as image
    from products p join stalls s on s.id = p.stall_id
    where p.deleted_at is null and p.on_counter and s.deleted_at is null
    order by p.stall_id, p.sort_order, p.id`;
  const counters = new Map<number, CatalogStall["counter"]>();
  for (const it of items) {
    if (!isCategory(it.category)) continue;
    const list = counters.get(it.stall_id) ?? [];
    list.push({ productId: it.id, category: it.category, image: it.image });
    counters.set(it.stall_id, list);
  }
  const all = await loadSettings(sql);
  const settings = publicSettings(all);
  const maxSlot = rows.length ? rows[rows.length - 1].slot : -1;
  const owners = new Map<number, StallOwner>();
  for (const r of rows) if (r.seller_id) owners.set(r.id, { slot: r.slot, userId: r.seller_id });
  return {
    catalog: {
      rows: rowsFor(maxSlot),
      stalls: rows.map((r) => toStall(r, imageBase, counters.get(r.id) ?? [])),
      settings,
    },
    owners,
    bots: all.bots,
  };
}

/** Catalog công khai (không có user id). */
export async function loadCatalog(sql: Sql, imageBase: string): Promise<Catalog> {
  return (await loadCatalogAndOwners(sql, imageBase)).catalog;
}

export async function loadStallDetail(sql: Sql, imageBase: string, id: number): Promise<StallDetail | null> {
  const [row] = await sql<(StallRow & { menu_paths: string[] })[]>`
    select ${stallColumns(sql)}, s.menu_paths
    from stalls s left join users u on u.id = s.seller_id
    where s.id = ${id} and s.deleted_at is null`;
  if (!row) return null;
  const prows = await sql<{
    id: number; name: string; price: number; description: string; category: string;
    image_paths: string[]; on_counter: boolean;
  }[]>`
    select id, name, price, description, category, image_paths, on_counter
    from products where stall_id = ${id} and deleted_at is null
    order by sort_order, id`;
  const products: ProductView[] = [];
  const counter: CatalogStall["counter"] = [];
  for (const p of prows) {
    if (!isCategory(p.category)) continue;
    products.push({
      id: p.id, name: p.name, price: p.price, description: p.description, category: p.category,
      images: p.image_paths.map((x) => imageBase + x),
    });
    if (p.on_counter) counter.push({ productId: p.id, category: p.category, image: p.image_paths[0] ?? null });
  }
  return {
    ...toStall(row, imageBase, counter),
    menu: row.menu_paths.map((x) => imageBase + x),
    products,
  };
}

export function etagOf(value: unknown): string {
  return '"' + createHash("sha1").update(JSON.stringify(value)).digest("base64url") + '"';
}

/**
 * Catalog trong RAM. Không có loader (thiếu DB) → luôn rỗng.
 * Loader lỗi → giữ bản cũ (hoặc rỗng) và thử lại sau retryMs.
 */
export class CatalogStore {
  current: { catalog: Catalog; etag: string } = { catalog: EMPTY_CATALOG, etag: etagOf(EMPTY_CATALOG) };
  private listeners: ((c: Catalog) => void)[] = [];
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private loader: (() => Promise<Catalog>) | null, private retryMs = 30_000) {}

  onChange(fn: (c: Catalog) => void) { this.listeners.push(fn); }

  async start() { await this.reload(); }

  stop() { if (this.retry) clearTimeout(this.retry); this.retry = null; }

  private loaded = false;
  /** Đã có dữ liệu thật (hoặc không có DB nên catalog rỗng là đúng). Trước đó /api/stalls trả 503. */
  get ready(): boolean { return !this.loader || this.loaded; }

  private running: Promise<void> | null = null;
  private queued: Promise<void> | null = null;

  /**
   * Tuần tự hóa: tối đa một lần tải đang chạy và một lần chờ. Người gọi luôn đợi được một lần tải
   * BẮT ĐẦU sau lời gọi của mình, nên admin vừa ghi sẽ thấy thay đổi của mình, và lần tải cũ về muộn không đè bản mới.
   */
  reload(): Promise<void> {
    if (!this.loader) return Promise.resolve();
    if (!this.running) {
      this.running = this.load().finally(() => { this.running = null; });
      return this.running;
    }
    this.queued ??= this.running.then(() => { this.queued = null; return this.reload(); });
    return this.queued;
  }

  private async load(): Promise<void> {
    if (!this.loader) return;
    try {
      const catalog = await this.loader();
      this.current = { catalog, etag: etagOf(catalog) };
      this.loaded = true;
      for (const fn of this.listeners) fn(catalog);
    } catch (e) {
      console.warn(`[catalog] Không tải được (${(e as Error).message}), thử lại sau ${this.retryMs / 1000}s`);
      this.stop();
      this.retry = setTimeout(() => { this.retry = null; void this.reload(); }, this.retryMs);
    }
  }
}
