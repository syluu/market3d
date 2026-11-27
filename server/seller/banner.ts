import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import type { AdminBanner, BannerSubmission } from "../../shared/admin.ts";
import {
  BANNER_PREVIEW_TTL_S, IMAGE_MAX_BYTES, thumbPath,
  type BannerStatus, type SellerBanner, type UploadTicket,
} from "../../shared/seller.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket, type ImageStore } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import type { Tx } from "./products.ts";
import { isOwnBannerPath, newBannerPath, withThumbs } from "./paths.ts";

export interface BannerRow {
  banner_path: string | null;
  banner_pending_path: string | null;
  banner_status: BannerStatus;
  banner_reject_reason: string | null;
}

const STALE = "Người bán vừa đổi banner. Tải lại danh sách rồi thử lại.";
const CHANGED = "Banner đã thay đổi, hãy tải lại danh sách";
const GONE = "File banner chờ duyệt không còn. Người bán cần upload lại.";
const SELLER_CHANGED = "Sạp đã đổi người bán";

/**
 * Thời điểm gửi bản chờ duyệt dạng chuỗi UTC đủ micro giây ("2026-11-28T03:04:05.123456Z"). Server và admin chỉ
 * so sánh chuỗi này, không đổi qua Date của JS (Date chỉ giữ mili giây, hai lần gửi có thể trùng).
 */
const PENDING_AT = `to_char(banner_pending_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

interface LockedBanner extends BannerRow {
  seller_id: string | null;
  /** banner_pending_at theo định dạng PENDING_AT */
  pending_at: string | null;
}

/** Trạng thái theo bản gửi gần nhất: đang chờ > bị từ chối (chưa bấm "Đã hiểu") > đã duyệt > chưa có. */
export function bannerStatusOf(approved: string | null, pending: string | null, rejectReason: string | null): BannerStatus {
  if (pending) return "pending";
  if (rejectReason) return "rejected";
  return approved ? "approved" : "none";
}

async function lockBanner(tx: Tx, stallId: number): Promise<LockedBanner> {
  const [s] = await tx<LockedBanner[]>`
    select banner_path, banner_pending_path, banner_status, banner_reject_reason, seller_id,
      ${tx.unsafe(PENDING_AT)} as pending_at
    from stalls where id = ${stallId} and deleted_at is null for update`;
  if (!s) throw new NotFoundError("Không có sạp");
  return s;
}

/**
 * Khóa dòng sạp cho thao tác của người bán. Admin có thể vừa đổi người bán sau khi request đã qua bước xác thực
 * (stallId lấy lúc đăng nhập) → 409, không ghi gì.
 */
async function lockOwnBanner(tx: Tx, stallId: number, userId: string): Promise<LockedBanner> {
  const s = await lockBanner(tx, stallId);
  if (s.seller_id !== userId) throw new ConflictError(SELLER_CHANGED);
  return s;
}

/** Bản admin đang xem phải đúng lần gửi đang chờ: cùng path và cùng thời điểm gửi (so sánh chuỗi). */
function checkSubmission(cur: { banner_pending_path: string | null; pending_at: string | null }, sub: BannerSubmission): void {
  if (cur.banner_pending_path !== sub.path) throw new ConflictError(STALE);
  if (cur.pending_at !== sub.submittedAt) throw new ConflictError(CHANGED);
}

/** Xóa file (kèm bản _s) sau khi DB đã ghi xong. Lỗi chỉ ghi log: job dọn ảnh mồ côi sẽ xóa sau. */
export async function dropBannerFiles(store: ImageStore | null, bucket: Bucket, paths: (string | null)[]): Promise<void> {
  const list = paths.filter((p): p is string => !!p);
  if (!store || list.length === 0) return;
  try { await store.remove(bucket, withThumbs(list)); }
  catch (e) { console.warn(`[banner] Không xóa được file trong ${bucket}:`, (e as Error).message); }
}

/** Banner cho trang người bán. Bản chờ duyệt nằm ở bucket riêng tư → xem qua signed URL hạn 10 phút. */
export async function bannerView(r: BannerRow, store: ImageStore | null): Promise<SellerBanner> {
  let pendingUrl: string | null = null, pendingThumbUrl: string | null = null;
  const p = r.banner_pending_path;
  if (p && store) {
    try {
      const urls = await store.createSignedUrls(PENDING_BUCKET, withThumbs([p]), BANNER_PREVIEW_TTL_S);
      pendingUrl = urls.get(p) ?? null;
      pendingThumbUrl = urls.get(thumbPath(p)) ?? null;
    } catch (e) {
      console.warn("[banner] Không tạo được link xem trước:", (e as Error).message);
    }
  }
  return { status: r.banner_status, path: r.banner_path, pendingUrl, pendingThumbUrl, rejectReason: r.banner_reject_reason };
}

export async function getSellerBanner(sql: Sql, store: ImageStore | null, stallId: number): Promise<SellerBanner> {
  const [s] = await sql<BannerRow[]>`
    select banner_path, banner_pending_path, banner_status, banner_reject_reason
    from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  return bannerView(s, store);
}

// ---------- Người bán ----------

/** Vé upload banner: đường dẫn mới và hai signed URL trong bucket pending (riêng tư). */
export async function createBannerUpload(store: ImageStore, stallId: number): Promise<UploadTicket> {
  const path = newBannerPath(stallId);
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PENDING_BUCKET, path),
    store.createSignedUpload(PENDING_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/**
 * Trình duyệt đã PUT xong hai file vào pending: kiểm tra rồi đặt làm bản chờ duyệt (thay bản chờ cũ nếu có).
 * Không tăng version: catalog công khai không đổi. Mỗi lần confirm (kể cả lại cùng path) đặt thời điểm gửi mới:
 * hủy rồi dùng lại vé upload cũ gửi nội dung khác vào cùng path thì admin đang xem bản cũ sẽ bị 409.
 */
export async function confirmBanner(
  sql: Sql, store: ImageStore, stallId: number, userId: string, path: string,
): Promise<SellerBanner> {
  if (!isOwnBannerPath(path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp của bạn");
  const files = withThumbs([path]);
  const sizes = await Promise.all(files.map((f) => store.size(PENDING_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Banner chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PENDING_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  const old = await sql.begin(async (tx) => {
    const s = await lockOwnBanner(tx, stallId, userId);
    // Banner đang hiện đã nằm ở public-images: gửi lại đúng path đó thì bản duyệt sẽ không chép đè được.
    if (s.banner_path === path) throw new ValidationError("Banner này đang hiện rồi, hãy chọn ảnh khác");
    await tx`update stalls set banner_pending_path = ${path}, banner_pending_at = clock_timestamp(),
      banner_status = 'pending', banner_reject_reason = null where id = ${stallId}`;
    return s.banner_pending_path !== path ? s.banner_pending_path : null;
  });
  await dropAbandoned(store, old);
  return getSellerBanner(sql, store, stallId);
}

/**
 * Bản chờ duyệt bị bỏ (hủy, thay, từ chối): xóa file trong pending, và cả bản chép dở sang public-images
 * (lần duyệt lỗi giữa chừng có thể để lại) để lần gửi sau vào cùng path không bị bản cũ chặn chép.
 * `path` lấy lúc đã khóa dòng sạp và khác banner đang hiện.
 */
async function dropAbandoned(store: ImageStore | null, path: string | null): Promise<void> {
  await dropBannerFiles(store, PENDING_BUCKET, [path]);
  await dropBannerFiles(store, PUBLIC_BUCKET, [path]);
}

/** Hủy bản chờ duyệt, hoặc ẩn thông báo bị từ chối ("Đã hiểu"). Không có gì để hủy thì chỉ trả trạng thái. */
export async function cancelPendingBanner(
  sql: Sql, store: ImageStore | null, stallId: number, userId: string,
): Promise<SellerBanner> {
  const old = await sql.begin(async (tx) => {
    const s = await lockOwnBanner(tx, stallId, userId);
    await tx`update stalls set banner_pending_path = null, banner_pending_at = null, banner_reject_reason = null,
      banner_status = ${bannerStatusOf(s.banner_path, null, null)} where id = ${stallId}`;
    return s.banner_pending_path !== s.banner_path ? s.banner_pending_path : null;
  });
  await dropAbandoned(store, old);
  return getSellerBanner(sql, store, stallId);
}

/**
 * Gỡ banner đang hiện trong chợ. Tăng version (catalog đổi). Trả `removed` để route xóa file
 * SAU khi đã nạp lại catalog (không để người trong chợ tải một file vừa bị xóa).
 */
export async function removeBanner(
  sql: Sql, store: ImageStore | null, stallId: number, userId: string,
): Promise<{ banner: SellerBanner; removed: string | null }> {
  const removed = await sql.begin(async (tx) => {
    const s = await lockOwnBanner(tx, stallId, userId);
    if (!s.banner_path) return null;
    await tx`update stalls set banner_path = null, version = version + 1,
      banner_status = ${bannerStatusOf(null, s.banner_pending_path, s.banner_reject_reason)} where id = ${stallId}`;
    return s.banner_path;
  });
  return { banner: await getSellerBanner(sql, store, stallId), removed };
}

// ---------- Admin ----------

/** Chép một file pending → public-images cùng đường dẫn. File đích đã có (admin khác vừa chép) thì thôi. */
async function copyToPublic(store: ImageStore, path: string): Promise<void> {
  if ((await store.size(PUBLIC_BUCKET, path)) !== null) return;
  if ((await store.size(PENDING_BUCKET, path)) === null) throw new ConflictError(GONE);
  try {
    await store.copy(PENDING_BUCKET, path, PUBLIC_BUCKET, path);
  } catch (e) {
    // Supabase từ chối chép đè: nếu file đích vừa có thì coi như xong.
    if ((await store.size(PUBLIC_BUCKET, path)) === null) throw e;
  }
}

/**
 * Duyệt đúng bản admin đang xem (`path` + `submittedAt`). Bản đang chờ đã khác, hoặc người bán đã gửi lại
 * (kể cả cùng path) → 409. Trả `replaced` (banner cũ) để route xóa file sau khi đã nạp lại catalog.
 */
export async function approveBanner(
  sql: Sql, store: ImageStore, stallId: number, sub: BannerSubmission,
): Promise<{ replaced: string | null }> {
  const { path } = sub;
  if (!isOwnBannerPath(path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp này");
  const [cur] = await sql<{ banner_pending_path: string | null; pending_at: string | null }[]>`
    select banner_pending_path, ${sql.unsafe(PENDING_AT)} as pending_at
    from stalls where id = ${stallId} and deleted_at is null`;
  if (!cur) throw new NotFoundError("Không có sạp");
  checkSubmission(cur, sub);
  let replaced: string | null = null;
  try {
    // Chép trước khi khóa dòng sạp: gọi Storage mất vài trăm ms, không giữ khóa DB lâu như vậy.
    for (const f of withThumbs([path])) await copyToPublic(store, f);
    replaced = await sql.begin(async (tx) => {
      const s = await lockBanner(tx, stallId);
      checkSubmission(s, sub);
      await tx`update stalls set banner_path = ${path}, banner_pending_path = null, banner_pending_at = null,
        banner_status = 'approved', banner_reject_reason = null, version = version + 1 where id = ${stallId}`;
      return s.banner_path;
    });
  } catch (e) {
    // Bỏ bản đã chép sang public chỉ khi chắc chắn không ai dùng nó và cũng không còn ai duyệt nó được nữa.
    // Cùng path nhưng lần gửi khác: bản đã chép có thể là nội dung cũ (hoặc nửa cũ nửa mới) → bỏ.
    const [now] = await sql<{ banner_path: string | null; banner_pending_path: string | null; pending_at: string | null }[]>`
      select banner_path, banner_pending_path, ${sql.unsafe(PENDING_AT)} as pending_at from stalls where id = ${stallId}`;
    const stillPending = now?.banner_pending_path === path && now.pending_at === sub.submittedAt;
    if (now && now.banner_path !== path && !stillPending) {
      await dropBannerFiles(store, PUBLIC_BUCKET, [path]);
    }
    throw e;
  }
  await dropBannerFiles(store, PENDING_BUCKET, [path]);
  return { replaced: replaced !== path ? replaced : null };
}

/** Từ chối đúng bản admin đang xem (`path` + `submittedAt`). Banner đã duyệt (nếu có) vẫn hiện. Không tăng version. */
export async function rejectBanner(
  sql: Sql, store: ImageStore, stallId: number, sub: BannerSubmission, reason: string,
): Promise<void> {
  if (!isOwnBannerPath(sub.path, stallId)) throw new ValidationError("Đường dẫn banner không thuộc sạp này");
  const old = await sql.begin(async (tx) => {
    const s = await lockBanner(tx, stallId);
    checkSubmission(s, sub);
    await tx`update stalls set banner_pending_path = null, banner_pending_at = null, banner_status = 'rejected',
      banner_reject_reason = ${reason} where id = ${stallId}`;
    return s.banner_path !== sub.path ? sub.path : null;
  });
  await dropAbandoned(store, old);
}

/** Danh sách chờ duyệt theo ô, kèm signed URL xem trước (một request cho mọi file). */
export async function listPendingBanners(sql: Sql, store: ImageStore, imageBase: string): Promise<AdminBanner[]> {
  const rows = await sql<{
    id: number; slot: number; name: string; banner_path: string | null; banner_pending_path: string;
    submitted_at: string; seller_email: string | null; seller_name: string | null;
  }[]>`
    select s.id, s.slot, s.name, s.banner_path, s.banner_pending_path, ${sql.unsafe(PENDING_AT)} as submitted_at,
      coalesce(u.email, s.seller_email) as seller_email, u.display_name as seller_name
    from stalls s left join users u on u.id = s.seller_id
    where s.deleted_at is null and s.banner_pending_path is not null
    order by s.slot`;
  const urls = await store.createSignedUrls(
    PENDING_BUCKET, withThumbs(rows.map((r) => r.banner_pending_path)), BANNER_PREVIEW_TTL_S,
  );
  return rows.map((r) => ({
    stallId: r.id,
    code: slotPosition(r.slot).code,
    stallName: r.name,
    sellerName: r.seller_name,
    sellerEmail: r.seller_email,
    path: r.banner_pending_path,
    submittedAt: r.submitted_at,
    url: urls.get(r.banner_pending_path) ?? null,
    thumbUrl: urls.get(thumbPath(r.banner_pending_path)) ?? null,
    currentUrl: r.banner_path ? imageBase + thumbPath(r.banner_path) : null,
  }));
}
