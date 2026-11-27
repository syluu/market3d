import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  approveBanner, cancelPendingBanner, confirmBanner, createBannerUpload, getSellerBanner, listPendingBanners,
  rejectBanner, removeBanner,
} from "./banner.ts";
import { getSellerView } from "./stall.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET, type Bucket } from "../imageStore.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import { IMAGE_MAX_BYTES, thumbPath } from "../../shared/seller.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

/** Bản giả có móc: chạy `onCopy` một lần sau lần chép đầu tiên (giả lập người bán gửi bản mới đúng lúc admin duyệt). */
class HookStore extends MemoryImageStore {
  onCopy: (() => Promise<void>) | null = null;
  async copy(fb: Bucket, from: string, tb: Bucket, to: string) {
    await super.copy(fb, from, tb, to);
    const h = this.onCopy;
    this.onCopy = null;
    if (h) await h();
  }
}

const ZERO = "00000000-0000-0000-0000-000000000000";
let db: TestDb, store: HookStore, stall = 0, stall2 = 0;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new HookStore();
});

interface Row {
  banner_path: string | null; banner_pending_path: string | null; banner_status: string;
  banner_reject_reason: string | null; version: number;
}
const row = async (id = stall) => (await db.sql<Row[]>`
  select banner_path, banner_pending_path, banner_status, banner_reject_reason, version from stalls where id = ${id}`)[0];

/** Xin vé, giả lập trình duyệt PUT hai file vào bucket pending, rồi confirm. */
async function submit(id = stall, size = 5000): Promise<string> {
  const t = await createBannerUpload(store, id);
  store.put(PENDING_BUCKET, t.path, size);
  store.put(PENDING_BUCKET, thumbPath(t.path), 900);
  await confirmBanner(db.sql, store, id, t.path);
  return t.path;
}
const both = (p: string) => [p, thumbPath(p)];
const hasAll = (b: Bucket, p: string) => both(p).every((f) => store.has(b, f));
const hasNone = (b: Bucket, p: string) => both(p).every((f) => !store.has(b, f));

describe("người bán gửi banner", () => {
  it("vé: đường dẫn trong thư mục banner của sạp, signed URL của bucket pending", async () => {
    const t = await createBannerUpload(store, stall);
    expect(t.path).toMatch(new RegExp(`^stalls/${stall}/banner/[0-9a-f-]{36}\\.webp$`));
    expect(t.uploadUrl).toContain(`/${PENDING_BUCKET}/${t.path}`);
    expect(t.thumbUploadUrl).toContain(`/${PENDING_BUCKET}/${thumbPath(t.path)}`);
  });

  it("confirm: đặt pending, không đổi version; gọi lại cùng path không đổi gì; gửi bản mới thì xóa bản chờ cũ", async () => {
    const v0 = (await row()).version;
    const a = await submit();
    expect(await row()).toMatchObject({ banner_pending_path: a, banner_status: "pending", banner_path: null, version: v0 });
    const view = await confirmBanner(db.sql, store, stall, a);
    expect(view).toMatchObject({ status: "pending", path: null, rejectReason: null });
    expect(view.pendingUrl).toContain(a);
    expect(view.pendingThumbUrl).toContain(thumbPath(a));
    expect(hasAll(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    expect((await row()).banner_pending_path).toBe(b);
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
  });

  it("confirm: path của sạp khác hoặc sai thư mục → 400; chưa PUT → 400; > 2 MB → 400 và xóa file", async () => {
    const other = (await createBannerUpload(store, stall2)).path;
    store.put(PENDING_BUCKET, other);
    store.put(PENDING_BUCKET, thumbPath(other));
    await expect(confirmBanner(db.sql, store, stall, other)).rejects.toBeInstanceOf(ValidationError);
    await expect(confirmBanner(db.sql, store, stall, `stalls/${stall}/menu/${ZERO}.webp`)).rejects.toBeInstanceOf(ValidationError);
    const t = await createBannerUpload(store, stall);
    await expect(confirmBanner(db.sql, store, stall, t.path)).rejects.toThrow(/chưa upload xong/);
    store.put(PENDING_BUCKET, t.path, IMAGE_MAX_BYTES + 1);
    store.put(PENDING_BUCKET, thumbPath(t.path), 10);
    await expect(confirmBanner(db.sql, store, stall, t.path)).rejects.toThrow(/2 MB/);
    expect(hasNone(PENDING_BUCKET, t.path)).toBe(true);
    expect((await row()).banner_status).toBe("none");
  });

  it("getSellerView trả banner; không có Storage thì không có link xem trước", async () => {
    const a = await submit();
    expect((await getSellerView(db.sql, stall, true, store)).banner).toMatchObject({ status: "pending", path: null });
    expect((await getSellerView(db.sql, stall, true, store)).banner.pendingThumbUrl).toContain(thumbPath(a));
    expect((await getSellerView(db.sql, stall, false)).banner).toEqual({
      status: "pending", path: null, pendingUrl: null, pendingThumbUrl: null, rejectReason: null,
    });
  });
});

describe("admin duyệt / từ chối", () => {
  it("duyệt: chép sang public-images cùng path, đặt banner_path, tăng version, xóa bản chờ; lần sau trả banner cũ để xóa", async () => {
    const a = await submit();
    const v0 = (await row()).version;
    expect(await approveBanner(db.sql, store, stall, a)).toEqual({ replaced: null });
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "approved", version: v0 + 1 });
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    expect((await row()).banner_path).toBe(a); // banner cũ vẫn hiện trong lúc bản mới chờ duyệt
    expect(await approveBanner(db.sql, store, stall, b)).toEqual({ replaced: a });
    expect((await row()).banner_path).toBe(b);
  });

  it("path khác bản đang chờ → 409; path không thuộc sạp → 400; không có sạp → 404; file chờ mất → 409", async () => {
    const a = await submit();
    const b = (await createBannerUpload(store, stall)).path;
    await expect(approveBanner(db.sql, store, stall, b)).rejects.toBeInstanceOf(ConflictError);
    await expect(approveBanner(db.sql, store, stall2, a)).rejects.toBeInstanceOf(ValidationError);
    await expect(approveBanner(db.sql, store, 999999, `stalls/999999/banner/${ZERO}.webp`)).rejects.toBeInstanceOf(NotFoundError);
    await store.remove(PENDING_BUCKET, both(a));
    await expect(approveBanner(db.sql, store, stall, a)).rejects.toThrow(/upload lại/);
    expect((await row()).banner_path).toBeNull();
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("người bán gửi bản mới đúng lúc admin đang duyệt bản cũ → 409, bản chép dở bị xóa, bản mới vẫn chờ", async () => {
    const a = await submit();
    let b = "";
    store.onCopy = async () => { b = await submit(); };
    await expect(approveBanner(db.sql, store, stall, a)).rejects.toBeInstanceOf(ConflictError);
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, banner_status: "pending" });
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasAll(PENDING_BUCKET, b)).toBe(true);
  });

  it("hai admin duyệt cùng lúc: một người được, người kia 409; file public vẫn còn", async () => {
    const a = await submit();
    const r = await Promise.allSettled([approveBanner(db.sql, store, stall, a), approveBanner(db.sql, store, stall, a)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect((await row()).banner_path).toBe(a);
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("từ chối: lưu lý do, xóa bản chờ, banner đã duyệt vẫn giữ; path cũ → 409", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, a);
    const b = await submit();
    await expect(rejectBanner(db.sql, store, stall, `stalls/${stall}/banner/${ZERO}.webp`, "x")).rejects.toBeInstanceOf(ConflictError);
    await rejectBanner(db.sql, store, stall, b, "Ảnh mờ");
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "rejected", banner_reject_reason: "Ảnh mờ" });
    expect(hasNone(PENDING_BUCKET, b)).toBe(true);
    expect(await getSellerBanner(db.sql, store, stall)).toEqual({
      status: "rejected", path: a, pendingUrl: null, pendingThumbUrl: null, rejectReason: "Ảnh mờ",
    });
  });
});

describe("người bán hủy / gỡ", () => {
  it("hủy bản chờ: xóa file, trạng thái về approved/none; hủy khi bị từ chối = ẩn thông báo; không có gì thì vẫn trả trạng thái", async () => {
    const a = await submit();
    expect((await cancelPendingBanner(db.sql, store, stall)).status).toBe("none");
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    await approveBanner(db.sql, store, stall, b);
    const c = await submit();
    await rejectBanner(db.sql, store, stall, c, "Sai nội dung");
    expect(await cancelPendingBanner(db.sql, store, stall)).toMatchObject({ status: "approved", path: b, rejectReason: null });
    expect((await cancelPendingBanner(db.sql, null, stall)).status).toBe("approved");
  });

  it("gỡ banner: banner_path = null, tăng version, trả path để xóa file; bản đang chờ vẫn giữ", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, a);
    const b = await submit();
    const v0 = (await row()).version;
    const r = await removeBanner(db.sql, store, stall);
    expect(r.removed).toBe(a);
    expect(r.banner).toMatchObject({ status: "pending", path: null });
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, version: v0 + 1 });
    expect((await removeBanner(db.sql, store, stall)).removed).toBeNull();
    expect((await row()).version).toBe(v0 + 1);
  });
});

describe("listPendingBanners", () => {
  it("chỉ sạp có bản chờ, theo ô; có link xem trước; banner đang hiện là bản _s", async () => {
    const a = await submit(stall);
    await approveBanner(db.sql, store, stall, a);
    const b = await submit(stall);
    const c = await submit(stall2);
    const list = await listPendingBanners(db.sql, store, "https://img/");
    expect(list.map((x) => x.code)).toEqual(["A01", "B01"]);
    expect(list[0]).toMatchObject({
      stallId: stall, stallName: "SẠP MỘT", sellerName: "Chị Bán", sellerEmail: "ban@x.vn", path: b,
      currentUrl: "https://img/" + thumbPath(a),
    });
    expect(list[0].url).toContain(b);
    expect(list[0].thumbUrl).toContain(thumbPath(b));
    expect(list[1]).toMatchObject({ stallId: stall2, path: c, currentUrl: null });
  });
});
