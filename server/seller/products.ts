import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import type { CategoryId } from "../../shared/catalog.ts";
import { COUNTER_MAX, PRODUCTS_MAX, type ProductInput, type SellerProduct } from "../../shared/seller.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

export type Tx = postgres.TransactionSql<{}>;

export interface ProductRow {
  id: number; name: string; price: number; description: string; category: CategoryId;
  image_paths: string[]; on_counter: boolean; stock: number;
}

export const toSellerProduct = (r: ProductRow): SellerProduct => ({
  id: r.id, name: r.name, price: r.price, description: r.description, category: r.category,
  imagePaths: r.image_paths, onCounter: r.on_counter, stock: r.stock,
});

/**
 * Khóa dòng sạp đến hết transaction. Các thao tác ghi của cùng một sạp nhờ vậy chạy lần lượt,
 * nên phép đếm giới hạn (10 món bày, 10 ảnh…) không bị vượt khi bấm nhanh liên tục.
 */
export async function lockStall(tx: Tx, stallId: number): Promise<void> {
  const [s] = await tx`select id from stalls where id = ${stallId} and deleted_at is null for update`;
  if (!s) throw new NotFoundError("Không có sạp");
}

export const IMAGES_STALE = "Danh sách ảnh đã thay đổi, hãy tải lại";

/**
 * Áp một sửa đổi danh sách ảnh lên danh sách hiện có (đọc dưới khóa sạp). Danh sách client gửi
 * chỉ để đổi thứ tự (phải là hoán vị của danh sách hiện có); bớt ảnh phải nêu rõ bằng `remove`.
 * Nhờ vậy ảnh mới vừa confirm mà client chưa thấy không bao giờ bị xóa nhầm.
 */
export function editImageList(cur: string[], edit: { paths?: string[]; remove?: string[] }): { next: string[]; removed: string[] } {
  let next = cur;
  const removed = edit.remove ?? [];
  if (removed.some((x) => !cur.includes(x))) throw new ConflictError(IMAGES_STALE);
  next = cur.filter((x) => !removed.includes(x));
  if (edit.paths) {
    if (edit.paths.length !== next.length || edit.paths.some((x) => !next.includes(x))) throw new ConflictError(IMAGES_STALE);
    next = edit.paths;
  }
  return { next, removed };
}

export async function bumpVersion(tx: Tx, stallId: number): Promise<void> {
  await tx`update stalls set version = version + 1 where id = ${stallId}`;
}

async function assertCounterRoom(tx: Tx, stallId: number, exceptId: number) {
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from products
    where stall_id = ${stallId} and deleted_at is null and on_counter and id <> ${exceptId}`;
  if (n >= COUNTER_MAX) throw new ConflictError(`Đã bày đủ ${COUNTER_MAX} món (quầy trước + kệ sau). Bỏ bớt một món trước.`);
}

async function findProduct(tx: Tx, stallId: number, id: number): Promise<ProductRow> {
  const [p] = await tx<ProductRow[]>`
    select * from products where id = ${id} and stall_id = ${stallId} and deleted_at is null`;
  if (!p) throw new NotFoundError("Không có sản phẩm");
  return p;
}

export type NewProduct = ProductInput & Required<Pick<ProductInput, "name" | "price" | "category">>;

export async function createProduct(sql: Sql, stallId: number, input: NewProduct): Promise<SellerProduct> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const [{ n, next }] = await tx<{ n: number; next: number }[]>`
      select count(*)::int as n, (coalesce(max(sort_order), -1) + 1)::int as next
      from products where stall_id = ${stallId} and deleted_at is null`;
    if (n >= PRODUCTS_MAX) throw new ConflictError(`Mỗi sạp tối đa ${PRODUCTS_MAX} sản phẩm`);
    if (input.onCounter) await assertCounterRoom(tx, stallId, 0);
    const [row] = await tx<ProductRow[]>`
      insert into products (stall_id, name, price, description, category, on_counter, stock, sort_order)
      values (${stallId}, ${input.name}, ${input.price}, ${input.description ?? ""}, ${input.category},
              ${input.onCounter ?? false}, ${input.stock ?? 0}, ${next})
      returning *`;
    await bumpVersion(tx, stallId);
    return toSellerProduct(row);
  });
}

/** Sửa sản phẩm. Trả kèm danh sách ảnh bị bỏ (chỉ khi removeImagePaths) (để xóa file sau khi DB đã ghi xong). */
export async function updateProduct(
  sql: Sql, stallId: number, id: number, input: ProductInput,
): Promise<{ product: SellerProduct; removed: string[] }> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const cur = await findProduct(tx, stallId, id);
    if (input.onCounter && !cur.on_counter) await assertCounterRoom(tx, stallId, id);
    let removed: string[] = [];
    if (input.imagePaths || input.removeImagePaths) {
      const e = editImageList(cur.image_paths, { paths: input.imagePaths, remove: input.removeImagePaths });
      removed = e.removed;
      await tx`update products set image_paths = ${e.next}::text[] where id = ${id}`;
    }
    const fields: Record<string, unknown> = {};
    if (input.name !== undefined) fields.name = input.name;
    if (input.price !== undefined) fields.price = input.price;
    if (input.description !== undefined) fields.description = input.description;
    if (input.category !== undefined) fields.category = input.category;
    if (input.onCounter !== undefined) fields.on_counter = input.onCounter;
    if (input.stock !== undefined) fields.stock = input.stock;
    if (Object.keys(fields).length) {
      await tx`update products set ${tx(fields, ...Object.keys(fields))} where id = ${id}`;
    }
    await bumpVersion(tx, stallId);
    return { product: toSellerProduct(await findProduct(tx, stallId, id)), removed };
  });
}

/** Xóa mềm. Trả về ảnh của sản phẩm để xóa file. */
export async function deleteProduct(sql: Sql, stallId: number, id: number): Promise<string[]> {
  return sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const [row] = await tx<{ image_paths: string[] }[]>`
      update products set deleted_at = now(), on_counter = false
      where id = ${id} and stall_id = ${stallId} and deleted_at is null
      returning image_paths`;
    if (!row) throw new NotFoundError("Không có sản phẩm");
    await bumpVersion(tx, stallId);
    return row.image_paths;
  });
}

/** Thứ tự mới: ids phải đúng và đủ các sản phẩm đang có của sạp. */
export async function reorderProducts(sql: Sql, stallId: number, ids: number[]): Promise<void> {
  await sql.begin(async (tx) => {
    await lockStall(tx, stallId);
    const rows = await tx<{ id: number }[]>`select id from products where stall_id = ${stallId} and deleted_at is null`;
    const cur = new Set(rows.map((r) => r.id));
    if (ids.length !== cur.size || ids.some((x) => !cur.has(x))) {
      throw new ValidationError("Danh sách sản phẩm không khớp. Tải lại trang rồi thử lại.");
    }
    await tx`
      update products p set sort_order = v.ord::int - 1
      from unnest(${ids}::int[]) with ordinality as v(id, ord)
      where p.id = v.id and p.stall_id = ${stallId}`;
    await bumpVersion(tx, stallId);
  });
}
