import type { Sql } from "../db/index.ts";
import {
  IMAGE_MAX_BYTES, MENU_IMAGES_MAX, PRODUCT_IMAGES_MAX, thumbPath,
  type UploadConfirm, type UploadTarget, type UploadTicket,
} from "../../shared/seller.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { bumpVersion, lockStall, type Tx } from "./products.ts";
import { isOwnImagePath, newImagePath } from "./paths.ts";

const maxOf = (t: UploadTarget) => (t.kind === "product" ? PRODUCT_IMAGES_MAX : MENU_IMAGES_MAX);
const limitError = (t: UploadTarget) => new ConflictError(
  t.kind === "product" ? `Mỗi sản phẩm tối đa ${PRODUCT_IMAGES_MAX} ảnh` : `Menu tối đa ${MENU_IMAGES_MAX} ảnh`,
);

/** Ảnh hiện có của sản phẩm (phải thuộc sạp) hoặc của menu. */
async function currentPaths(q: Sql | Tx, stallId: number, t: UploadTarget): Promise<string[]> {
  if (t.kind === "product") {
    const [p] = await q<{ image_paths: string[] }[]>`
      select image_paths from products where id = ${t.productId} and stall_id = ${stallId} and deleted_at is null`;
    if (!p) throw new NotFoundError("Không có sản phẩm");
    return p.image_paths;
  }
  const [s] = await q<{ menu_paths: string[] }[]>`
    select menu_paths from stalls where id = ${stallId} and deleted_at is null`;
  if (!s) throw new NotFoundError("Không có sạp");
  return s.menu_paths;
}

/** Cấp vé upload: đường dẫn mới trong thư mục của sạp và hai signed URL (bản lớn, bản _s). */
export async function createUpload(sql: Sql, store: ImageStore, stallId: number, t: UploadTarget): Promise<UploadTicket> {
  // Kiểm tra sớm để khỏi upload vô ích; confirm sẽ kiểm tra lại.
  if ((await currentPaths(sql, stallId, t)).length >= maxOf(t)) throw limitError(t);
  const path = newImagePath(stallId, t);
  const [full, thumb] = await Promise.all([
    store.createSignedUpload(PUBLIC_BUCKET, path),
    store.createSignedUpload(PUBLIC_BUCKET, thumbPath(path)),
  ]);
  return { path, uploadUrl: full.url, thumbUploadUrl: thumb.url };
}

/** Trình duyệt đã PUT xong hai file: kiểm tra rồi thêm ảnh vào cuối danh sách. Gọi lại với cùng path thì không thêm trùng. */
export async function confirmUpload(
  sql: Sql, store: ImageStore, stallId: number, c: UploadConfirm,
): Promise<{ imagePaths: string[] }> {
  if (!isOwnImagePath(c.path, stallId, c)) throw new ValidationError("Đường dẫn ảnh không thuộc sạp của bạn");
  const files = [c.path, thumbPath(c.path)];
  const sizes = await Promise.all(files.map((f) => store.size(PUBLIC_BUCKET, f)));
  if (sizes.some((s) => s === null)) throw new ValidationError("Ảnh chưa upload xong, thử lại");
  if (sizes.some((s) => (s ?? 0) > IMAGE_MAX_BYTES)) {
    await store.remove(PUBLIC_BUCKET, files);
    throw new ValidationError("Ảnh lớn hơn 2 MB");
  }
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const cur = await currentPaths(tx, stallId, c);
    if (cur.includes(c.path)) return { imagePaths: cur };
    if (cur.length >= maxOf(c)) throw limitError(c);
    const next = [...cur, c.path];
    if (c.kind === "product") await tx`update products set image_paths = ${next}::text[] where id = ${c.productId}`;
    else await tx`update stalls set menu_paths = ${next}::text[] where id = ${stallId}`;
    await bumpVersion(tx, stallId);
    return { imagePaths: next };
  });
}
