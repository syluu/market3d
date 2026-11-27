import type { Sql } from "../db/index.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { withThumbs } from "./paths.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface CleanupResult {
  scanned: number;
  removed: string[];
  /** Có giá trị khi job tự bỏ qua để an toàn. */
  skipped?: string;
}

/** Mọi ảnh DB còn dùng (kèm bản _s): sản phẩm chưa xóa của sạp chưa gỡ, ảnh menu, banner đã duyệt. */
export async function referencedImages(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`
    select unnest(p.image_paths) as path from products p join stalls s on s.id = p.stall_id
      where p.deleted_at is null and s.deleted_at is null
    union all
    select unnest(menu_paths) from stalls where deleted_at is null
    union all
    select banner_path from stalls where deleted_at is null and banner_path is not null`;
  return new Set(withThumbs(rows.map((r) => r.path)));
}

/**
 * Xóa file trong public-images/stalls/ cũ hơn minAgeMs mà DB không tham chiếu.
 * Liệt kê Storage TRƯỚC rồi mới đọc DB: ảnh confirm trong lúc chạy vẫn được tính là đang dùng.
 * An toàn: định xóa > 20 file và > một nửa số file thì dừng (thường do DB và Storage khác project).
 */
export async function cleanupOrphans(sql: Sql, store: ImageStore, now = Date.now(), minAgeMs = DAY): Promise<CleanupResult> {
  const files = await store.list(PUBLIC_BUCKET, "stalls/");
  const used = await referencedImages(sql);
  const orphans = files
    .filter((f) => now - f.createdAt.getTime() > minAgeMs && !used.has(f.path))
    .map((f) => f.path);
  if (orphans.length > 20 && orphans.length > files.length / 2) {
    return { scanned: files.length, removed: [], skipped: `định xóa ${orphans.length}/${files.length} file, quá nhiều nên bỏ qua để an toàn` };
  }
  if (orphans.length) await store.remove(PUBLIC_BUCKET, orphans);
  return { scanned: files.length, removed: orphans };
}

/** Chạy lần đầu sau delayMs (mặc định 5 phút sau khi khởi động), rồi cứ 24 giờ một lần. Lỗi chỉ ghi log. */
export function startOrphanCleanup(sql: Sql, store: ImageStore, delayMs = 5 * 60_000): () => void {
  const run = async () => {
    try {
      const r = await cleanupOrphans(sql, store);
      if (r.skipped) console.warn(`[cleanup] ${r.skipped}`);
      else if (r.removed.length) console.log(`[cleanup] Đã xóa ${r.removed.length}/${r.scanned} ảnh mồ côi`);
    } catch (e) {
      console.warn("[cleanup] Lỗi khi dọn ảnh:", (e as Error).message);
    }
  };
  let interval: ReturnType<typeof setInterval> | null = null;
  const first = setTimeout(() => {
    void run();
    interval = setInterval(() => { void run(); }, DAY);
    interval.unref();
  }, delayMs);
  first.unref();
  return () => { clearTimeout(first); if (interval) clearInterval(interval); };
}
