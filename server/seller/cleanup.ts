import type { Sql } from "../db/index.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket, type ImageStore } from "../imageStore.ts";
import { withThumbs } from "./paths.ts";
import { STAGE_DIR, referencedStageImages } from "../admin/stageImages.ts";
import { referencedStageAudio } from "../admin/stageAudio.ts";
import { STAGE_AUDIO_DIR } from "../../shared/stageAudio.ts";
import { referencedAuctionImages } from "../auctions/images.ts";
import { AUCTION_DIR } from "../../shared/auction.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface BucketSweep {
  scanned: number;
  removed: string[];
  /** Có giá trị khi job tự bỏ qua để an toàn. */
  skipped?: string;
}

/**
 * Kết quả cho public-images (giữ hình dạng cũ) + bucket pending (bước 6) + ảnh slide sân khấu (public-images/stage/)
 * + nhạc sân khấu đã upload (public-images/stage-audio/).
 */
export interface CleanupResult extends BucketSweep {
  pending: BucketSweep;
  stage: BucketSweep;
  stageAudio: BucketSweep;
  /** Ảnh món đấu giá (public-images/auction/). */
  auction: BucketSweep;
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

/** Banner đang chờ duyệt (kèm bản _s) của sạp chưa gỡ: file duy nhất được phép nằm lâu trong bucket pending. */
export async function referencedPending(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`
    select banner_pending_path as path from stalls where deleted_at is null and banner_pending_path is not null`;
  return new Set(withThumbs(rows.map((r) => r.path)));
}

/**
 * Xóa file trong bucket/<prefix> (mặc định stalls/) cũ hơn minAgeMs mà DB không tham chiếu.
 * Liệt kê Storage TRƯỚC rồi mới đọc DB: ảnh confirm trong lúc chạy vẫn được tính là đang dùng.
 * An toàn: định xóa > 20 file và > một nửa số file thì dừng (thường do DB và Storage khác project).
 */
async function sweep(
  store: ImageStore, bucket: Bucket, used: () => Promise<Set<string>>, now: number, minAgeMs: number, prefix = "stalls/",
): Promise<BucketSweep> {
  const files = await store.list(bucket, prefix);
  const keep = await used();
  const orphans = files
    .filter((f) => now - f.createdAt.getTime() > minAgeMs && !keep.has(f.path))
    .map((f) => f.path);
  if (orphans.length > 20 && orphans.length > files.length / 2) {
    return { scanned: files.length, removed: [], skipped: `${bucket}/${prefix}: định xóa ${orphans.length}/${files.length} file, quá nhiều nên bỏ qua để an toàn` };
  }
  if (orphans.length) await store.remove(bucket, orphans);
  return { scanned: files.length, removed: orphans };
}

export async function cleanupOrphans(sql: Sql, store: ImageStore, now = Date.now(), minAgeMs = DAY): Promise<CleanupResult> {
  const pub = await sweep(store, PUBLIC_BUCKET, () => referencedImages(sql), now, minAgeMs);
  const pending = await sweep(store, PENDING_BUCKET, () => referencedPending(sql), now, minAgeMs);
  // Ảnh slide sân khấu: chỉ giữ ảnh đang có trong cài đặt stage_slides (slide bị xóa, upload rồi không lưu → xóa sau 24 giờ).
  const stage = await sweep(store, PUBLIC_BUCKET, () => referencedStageImages(sql), now, minAgeMs, STAGE_DIR);
  // Nhạc sân khấu: chỉ giữ file có trong thư viện stage_tracks (hoặc bài đang chọn); xóa bài / upload rồi bỏ dở → xóa sau 24 giờ.
  const stageAudio = await sweep(store, PUBLIC_BUCKET, () => referencedStageAudio(sql), now, minAgeMs, STAGE_AUDIO_DIR);
  // Ảnh món đấu giá: giữ ảnh của mọi món (kể cả đã kết thúc); upload rồi không lưu vào món → xóa sau 24 giờ.
  const auction = await sweep(store, PUBLIC_BUCKET, () => referencedAuctionImages(sql), now, minAgeMs, AUCTION_DIR);
  return { ...pub, pending, stage, stageAudio, auction };
}

/** Chạy lần đầu sau delayMs (mặc định 5 phút sau khi khởi động), rồi cứ 24 giờ một lần. Lỗi chỉ ghi log. */
export function startOrphanCleanup(sql: Sql, store: ImageStore, delayMs = 5 * 60_000): () => void {
  const run = async () => {
    try {
      const r = await cleanupOrphans(sql, store);
      for (const [name, s] of [[PUBLIC_BUCKET, r], [PENDING_BUCKET, r.pending], [`${PUBLIC_BUCKET}/${STAGE_DIR}`, r.stage], [`${PUBLIC_BUCKET}/${STAGE_AUDIO_DIR}`, r.stageAudio]] as const) {
        if (s.skipped) console.warn(`[cleanup] ${s.skipped}`);
        else if (s.removed.length) console.log(`[cleanup] ${name}: đã xóa ${s.removed.length}/${s.scanned} file mồ côi`);
      }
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
