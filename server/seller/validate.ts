import { isCategory } from "../../shared/catalog.ts";
import {
  BANNER_REASON_MAX, MENU_IMAGES_MAX, PRICE_MAX, PRODUCT_DESC_MAX, PRODUCT_IMAGES_MAX, PRODUCT_NAME_MAX, PRODUCTS_MAX,
  type MenuEdit, type ProductInput, type UploadConfirm, type UploadRequest, type UploadTarget,
} from "../../shared/seller.ts";
import type { BannerSubmission } from "../../shared/admin.ts";
import { MAX_STOCK } from "../../shared/orders.ts";
import { asObject, ValidationError } from "../validate.ts";

const PATH_MAX = 200;
const ID_MAX = 999_999_999;

function intIn(v: unknown, min: number, max: number, msg: string): number {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new ValidationError(msg);
  return v as number;
}

/** Mảng tối đa `max` phần tử, không trùng; mỗi phần tử kiểm tra bằng `item`. */
function uniqueList<T>(v: unknown, max: number, item: (x: unknown) => T, what: string): T[] {
  if (!Array.isArray(v) || v.length > max) throw new ValidationError(`${what} phải là danh sách tối đa ${max} phần tử`);
  const out = v.map(item);
  if (new Set(out).size !== out.length) throw new ValidationError(`${what} bị trùng`);
  return out;
}

const pathItem = (x: unknown): string => {
  if (typeof x !== "string" || !x || x.length > PATH_MAX) throw new ValidationError("Đường dẫn ảnh không hợp lệ");
  return x;
};

export function parseProductInput(body: unknown, mode: "create" | "update"): ProductInput {
  const b = asObject(body);
  const out: ProductInput = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string") throw new ValidationError("Tên sản phẩm không hợp lệ");
    const n = b.name.replace(/\s+/g, " ").trim();
    if (!n || n.length > PRODUCT_NAME_MAX) throw new ValidationError(`Tên sản phẩm cần 1–${PRODUCT_NAME_MAX} ký tự`);
    out.name = n;
  }
  if (b.price !== undefined) out.price = intIn(b.price, 0, PRICE_MAX, `Giá phải là số nguyên từ 0 đến ${PRICE_MAX}`);
  if (b.description !== undefined) {
    if (typeof b.description !== "string") throw new ValidationError("Mô tả không hợp lệ");
    const d = b.description.replace(/\r\n?/g, "\n").trim();
    if (d.length > PRODUCT_DESC_MAX) throw new ValidationError(`Mô tả tối đa ${PRODUCT_DESC_MAX} ký tự`);
    out.description = d;
  }
  if (b.category !== undefined) {
    if (!isCategory(b.category)) throw new ValidationError("Loại sản phẩm không hợp lệ");
    out.category = b.category;
  }
  if (b.onCounter !== undefined) {
    if (typeof b.onCounter !== "boolean") throw new ValidationError("onCounter phải là true/false");
    out.onCounter = b.onCounter;
  }
  if (b.stock !== undefined) out.stock = intIn(b.stock, 0, MAX_STOCK, `Số lượng phải là số nguyên 0–${MAX_STOCK}`);
  if (b.imagePaths !== undefined) {
    if (mode === "create") throw new ValidationError("Thêm ảnh bằng /api/uploads sau khi tạo sản phẩm");
    out.imagePaths = uniqueList(b.imagePaths, PRODUCT_IMAGES_MAX, pathItem, "Danh sách ảnh");
  }
  if (b.removeImagePaths !== undefined) {
    if (mode === "create") throw new ValidationError("Chưa có ảnh nào để xóa");
    out.removeImagePaths = uniqueList(b.removeImagePaths, PRODUCT_IMAGES_MAX, pathItem, "Danh sách ảnh cần xóa");
  }
  if (mode === "create") {
    if (out.name === undefined) throw new ValidationError("Thiếu tên sản phẩm");
    if (out.price === undefined) throw new ValidationError("Thiếu giá");
    if (out.category === undefined) throw new ValidationError("Thiếu loại sản phẩm");
  } else if (Object.keys(out).length === 0) {
    throw new ValidationError("Không có gì để cập nhật");
  }
  return out;
}

/** PUT /api/seller/products/order → { ids } */
export function parseIdList(body: unknown): number[] {
  return uniqueList(asObject(body).ids, PRODUCTS_MAX, (x) => intIn(x, 1, ID_MAX, "id không hợp lệ"), "Danh sách sản phẩm");
}

/** PUT /api/seller/menu → { paths } (đổi thứ tự) hoặc { remove } (bớt ảnh) */
export function parseMenuEdit(body: unknown): MenuEdit {
  const b = asObject(body);
  if ((b.paths === undefined) === (b.remove === undefined)) throw new ValidationError("Gửi paths (đổi thứ tự) hoặc remove (bớt ảnh)");
  if (b.paths !== undefined) return { paths: uniqueList(b.paths, MENU_IMAGES_MAX, pathItem, "Danh sách ảnh menu") };
  return { remove: uniqueList(b.remove, MENU_IMAGES_MAX, pathItem, "Danh sách ảnh cần xóa") };
}

/** POST /api/uploads → { kind: 'product', productId } | { kind: 'menu' }. Banner để bước 6. */
export function parseUploadTarget(body: unknown): UploadTarget {
  const b = asObject(body);
  if (b.kind === "product") return { kind: "product", productId: intIn(b.productId, 1, ID_MAX, "productId không hợp lệ") };
  if (b.kind === "menu") return { kind: "menu" };
  throw new ValidationError("kind phải là product hoặc menu");
}

/** POST /api/uploads/confirm → như trên, kèm path. Thư mục của path được kiểm tra ở uploads.ts. */
export function parseUploadConfirm(body: unknown): UploadConfirm {
  const target = parseUploadTarget(body);
  return { ...target, path: pathItem(asObject(body).path) };
}

/** POST /api/uploads → thêm { kind: 'banner' } (bước 6). parseUploadTarget giữ nguyên cho uploads.ts. */
export function parseUploadRequest(body: unknown): UploadRequest {
  const b = asObject(body);
  if (b.kind === "banner") return { kind: "banner" };
  if (b.kind !== "product" && b.kind !== "menu") throw new ValidationError("kind phải là product, menu hoặc banner");
  return parseUploadTarget(b);
}

/** POST /api/uploads/confirm → như trên, kèm path. Thư mục của path được kiểm tra ở uploads.ts / banner.ts. */
export function parseUploadConfirmRequest(body: unknown): UploadRequest & { path: string } {
  return { ...parseUploadRequest(body), path: pathItem(asObject(body).path) };
}

/** Đúng định dạng listPendingBanners trả về (UTC, 6 chữ số micro giây). So sánh dạng chuỗi, không ép kiểu. */
const SUBMITTED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** POST /api/admin/banners/:id/approve → { path, submittedAt }: bản admin đang xem (khác bản đang chờ → 409). */
export function parseBannerDecision(body: unknown): BannerSubmission {
  const b = asObject(body);
  if (typeof b.submittedAt !== "string" || !SUBMITTED_AT.test(b.submittedAt)) {
    throw new ValidationError("Thiếu thời điểm gửi banner (submittedAt), hãy tải lại danh sách");
  }
  return { path: pathItem(b.path), submittedAt: b.submittedAt };
}

/** POST /api/admin/banners/:id/reject → { path, submittedAt, reason } */
export function parseBannerReject(body: unknown): BannerSubmission & { reason: string } {
  const b = asObject(body);
  const sub = parseBannerDecision(b);
  if (typeof b.reason !== "string") throw new ValidationError("Cần lý do từ chối");
  const reason = b.reason.replace(/\s+/g, " ").trim();
  if (!reason || reason.length > BANNER_REASON_MAX) {
    throw new ValidationError(`Lý do từ chối cần 1–${BANNER_REASON_MAX} ký tự`);
  }
  return { ...sub, reason };
}
