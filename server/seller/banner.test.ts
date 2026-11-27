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
import type { BannerSubmission } from "../../shared/admin.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { SELLER, SELLER2, seedSellers } from "../test/seller.ts";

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
  banner_reject_reason: string | null; version: number; banner_pending_at: Date | null;
}
const row = async (id = stall) => (await db.sql<Row[]>`
  select banner_path, banner_pending_path, banner_status, banner_reject_reason, version, banner_pending_at
  from stalls where id = ${id}`)[0];
const sellerOf = (id: number) => (id === stall2 ? SELLER2 : SELLER);
/** Bản admin đang xem: đường dẫn + thời điểm gửi lấy từ danh sách chờ duyệt (như trang admin). */
async function sub(path: string, id = stall): Promise<BannerSubmission> {
  const b = (await listPendingBanners(db.sql, store, "")).find((x) => x.stallId === id);
  return { path, submittedAt: b?.submittedAt ?? OLD };
}
const OLD = "2020-01-01T00:00:00.000000Z";

/** Xin vé, giả lập trình duyệt PUT hai file vào bucket pending, rồi confirm. */
async function submit(id = stall, size = 5000): Promise<string> {
  const t = await createBannerUpload(store, id);
  store.put(PENDING_BUCKET, t.path, size);
  store.put(PENDING_BUCKET, thumbPath(t.path), 900);
  await confirmBanner(db.sql, store, id, sellerOf(id), t.path);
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
    const view = await confirmBanner(db.sql, store, stall, SELLER, a);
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
    await expect(confirmBanner(db.sql, store, stall, SELLER, other)).rejects.toBeInstanceOf(ValidationError);
    await expect(confirmBanner(db.sql, store, stall, SELLER, `stalls/${stall}/menu/${ZERO}.webp`)).rejects.toBeInstanceOf(ValidationError);
    const t = await createBannerUpload(store, stall);
    await expect(confirmBanner(db.sql, store, stall, SELLER, t.path)).rejects.toThrow(/chưa upload xong/);
    store.put(PENDING_BUCKET, t.path, IMAGE_MAX_BYTES + 1);
    store.put(PENDING_BUCKET, thumbPath(t.path), 10);
    await expect(confirmBanner(db.sql, store, stall, SELLER, t.path)).rejects.toThrow(/2 MB/);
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
    expect(await approveBanner(db.sql, store, stall, await sub(a, stall))).toEqual({ replaced: null });
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "approved", version: v0 + 1 });
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    expect((await row()).banner_path).toBe(a); // banner cũ vẫn hiện trong lúc bản mới chờ duyệt
    expect(await approveBanner(db.sql, store, stall, await sub(b, stall))).toEqual({ replaced: a });
    expect((await row()).banner_path).toBe(b);
  });

  it("path khác bản đang chờ → 409; path không thuộc sạp → 400; không có sạp → 404; file chờ mất → 409", async () => {
    const a = await submit();
    const b = (await createBannerUpload(store, stall)).path;
    await expect(approveBanner(db.sql, store, stall, await sub(b, stall))).rejects.toBeInstanceOf(ConflictError);
    await expect(approveBanner(db.sql, store, stall2, await sub(a, stall2))).rejects.toBeInstanceOf(ValidationError);
    await expect(approveBanner(db.sql, store, 999999, { path: `stalls/999999/banner/${ZERO}.webp`, submittedAt: OLD })).rejects.toBeInstanceOf(NotFoundError);
    await store.remove(PENDING_BUCKET, both(a));
    await expect(approveBanner(db.sql, store, stall, await sub(a, stall))).rejects.toThrow(/upload lại/);
    expect((await row()).banner_path).toBeNull();
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("người bán gửi bản mới đúng lúc admin đang duyệt bản cũ → 409, bản chép dở bị xóa, bản mới vẫn chờ", async () => {
    const a = await submit();
    let b = "";
    store.onCopy = async () => { b = await submit(); };
    await expect(approveBanner(db.sql, store, stall, await sub(a, stall))).rejects.toBeInstanceOf(ConflictError);
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, banner_status: "pending" });
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasAll(PENDING_BUCKET, b)).toBe(true);
  });

  it("hai admin duyệt cùng lúc: một người được, người kia 409; file public vẫn còn", async () => {
    const a = await submit();
    const seen = await sub(a);
    const r = await Promise.allSettled([approveBanner(db.sql, store, stall, seen), approveBanner(db.sql, store, stall, seen)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect((await row()).banner_path).toBe(a);
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
  });

  it("từ chối: lưu lý do, xóa bản chờ, banner đã duyệt vẫn giữ; path cũ → 409", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, await sub(a, stall));
    const b = await submit();
    await expect(rejectBanner(db.sql, store, stall, await sub(`stalls/${stall}/banner/${ZERO}.webp`), "x")).rejects.toBeInstanceOf(ConflictError);
    await rejectBanner(db.sql, store, stall, await sub(b, stall), "Ảnh mờ");
    expect(await row()).toMatchObject({ banner_path: a, banner_pending_path: null, banner_status: "rejected", banner_reject_reason: "Ảnh mờ" });
    expect(hasNone(PENDING_BUCKET, b)).toBe(true);
    expect(await getSellerBanner(db.sql, store, stall)).toEqual({
      status: "rejected", path: a, pendingUrl: null, pendingThumbUrl: null, rejectReason: "Ảnh mờ",
    });
  });
});

describe("mỗi lần gửi có thời điểm riêng (submittedAt)", () => {
  /** Giả lập trình duyệt PUT hai file (kích thước = "nội dung") vào đúng path rồi confirm. */
  async function putAndConfirm(path: string, size: number) {
    store.put(PENDING_BUCKET, path, size);
    store.put(PENDING_BUCKET, thumbPath(path), size + 1);
    await confirmBanner(db.sql, store, stall, SELLER, path);
  }

  it("hủy rồi dùng lại vé cũ gửi nội dung khác vào đúng path → duyệt/từ chối bằng submittedAt cũ 409, không lộ ra public; submittedAt mới thì duyệt được", async () => {
    const t = await createBannerUpload(store, stall);
    await putAndConfirm(t.path, 1000); // ảnh vô hại admin đang xem
    const seen = (await listPendingBanners(db.sql, store, ""))[0];
    expect(seen.submittedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    await cancelPendingBanner(db.sql, store, stall, SELLER);
    expect(hasNone(PENDING_BUCKET, t.path)).toBe(true);
    expect((await row()).banner_pending_at).toBeNull();
    await putAndConfirm(t.path, 6666); // nội dung khác, admin chưa xem
    const now = (await listPendingBanners(db.sql, store, ""))[0];
    expect(now.path).toBe(seen.path);
    expect(now.submittedAt).not.toBe(seen.submittedAt);

    const stale = { path: seen.path, submittedAt: seen.submittedAt };
    await expect(approveBanner(db.sql, store, stall, stale)).rejects.toThrow(/Banner đã thay đổi, hãy tải lại danh sách/);
    await expect(approveBanner(db.sql, store, stall, stale)).rejects.toBeInstanceOf(ConflictError);
    expect(hasNone(PUBLIC_BUCKET, t.path)).toBe(true);
    await expect(rejectBanner(db.sql, store, stall, stale, "x")).rejects.toThrow(/Banner đã thay đổi/);
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: t.path, banner_status: "pending", banner_reject_reason: null });
    expect(hasAll(PENDING_BUCKET, t.path)).toBe(true);

    expect(await approveBanner(db.sql, store, stall, { path: now.path, submittedAt: now.submittedAt })).toEqual({ replaced: null });
    expect(await store.size(PUBLIC_BUCKET, t.path)).toBe(6666);
    expect(await row()).toMatchObject({ banner_path: t.path, banner_pending_path: null, banner_pending_at: null });
  });

  it("confirm lại cùng path cũng đổi submittedAt; từ chối bằng submittedAt mới thì được và xóa thời điểm", async () => {
    const a = await submit();
    const first = await sub(a);
    await confirmBanner(db.sql, store, stall, SELLER, a);
    const second = await sub(a);
    expect(second.submittedAt).not.toBe(first.submittedAt);
    await expect(rejectBanner(db.sql, store, stall, first, "Mờ")).rejects.toBeInstanceOf(ConflictError);
    await rejectBanner(db.sql, store, stall, second, "Mờ");
    expect(await row()).toMatchObject({ banner_pending_path: null, banner_pending_at: null, banner_status: "rejected" });
  });

  it("người bán hủy rồi gửi lại đúng path trong lúc admin đang chép bản cũ → 409, bản chép bị xóa khỏi public; bản mới duyệt thì chép nội dung mới", async () => {
    const a = await submit();
    const seen = await sub(a);
    store.onCopy = async () => {
      await cancelPendingBanner(db.sql, store, stall, SELLER);
      await putAndConfirm(a, 7777);
    };
    await expect(approveBanner(db.sql, store, stall, seen)).rejects.toBeInstanceOf(ConflictError);
    expect(hasNone(PUBLIC_BUCKET, a)).toBe(true);
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: a, banner_status: "pending" });
    await approveBanner(db.sql, store, stall, await sub(a));
    expect(await store.size(PUBLIC_BUCKET, a)).toBe(7777);
    expect(await store.size(PUBLIC_BUCKET, thumbPath(a))).toBe(7778);
  });
});

describe("gửi lại đúng path của banner đang hiện", () => {
  it("→ 400 (bản duyệt không chép đè được file đang hiện), DB không đổi", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, await sub(a));
    const before = await row();
    store.put(PENDING_BUCKET, a);
    store.put(PENDING_BUCKET, thumbPath(a));
    await expect(confirmBanner(db.sql, store, stall, SELLER, a)).rejects.toBeInstanceOf(ValidationError);
    expect(await row()).toEqual(before);
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
  });
});

describe("sạp vừa đổi người bán", () => {
  it("confirm / hủy / gỡ bằng người không còn là người bán của sạp → 409, DB và file không đổi", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, await sub(a));
    const b = await submit();
    const before = await row();
    const t = await createBannerUpload(store, stall);
    store.put(PENDING_BUCKET, t.path);
    store.put(PENDING_BUCKET, thumbPath(t.path));
    await expect(confirmBanner(db.sql, store, stall, SELLER2, t.path)).rejects.toThrow(/Sạp đã đổi người bán/);
    await expect(cancelPendingBanner(db.sql, store, stall, SELLER2)).rejects.toBeInstanceOf(ConflictError);
    await expect(removeBanner(db.sql, store, stall, SELLER2)).rejects.toThrow(/Sạp đã đổi người bán/);
    expect(await row()).toEqual(before);
    expect(hasAll(PUBLIC_BUCKET, a)).toBe(true);
    expect(hasAll(PENDING_BUCKET, b)).toBe(true);
  });
});

describe("người bán hủy / gỡ", () => {
  it("hủy bản chờ: xóa file, trạng thái về approved/none; hủy khi bị từ chối = ẩn thông báo; không có gì thì vẫn trả trạng thái", async () => {
    const a = await submit();
    expect((await cancelPendingBanner(db.sql, store, stall, SELLER)).status).toBe("none");
    expect(hasNone(PENDING_BUCKET, a)).toBe(true);
    const b = await submit();
    await approveBanner(db.sql, store, stall, await sub(b, stall));
    const c = await submit();
    await rejectBanner(db.sql, store, stall, await sub(c, stall), "Sai nội dung");
    expect(await cancelPendingBanner(db.sql, store, stall, SELLER)).toMatchObject({ status: "approved", path: b, rejectReason: null });
    expect((await cancelPendingBanner(db.sql, null, stall, SELLER)).status).toBe("approved");
  });

  it("gỡ banner: banner_path = null, tăng version, trả path để xóa file; bản đang chờ vẫn giữ", async () => {
    const a = await submit();
    await approveBanner(db.sql, store, stall, await sub(a, stall));
    const b = await submit();
    const v0 = (await row()).version;
    const r = await removeBanner(db.sql, store, stall, SELLER);
    expect(r.removed).toBe(a);
    expect(r.banner).toMatchObject({ status: "pending", path: null });
    expect(await row()).toMatchObject({ banner_path: null, banner_pending_path: b, version: v0 + 1 });
    expect((await removeBanner(db.sql, store, stall, SELLER)).removed).toBeNull();
    expect((await row()).version).toBe(v0 + 1);
  });
});

describe("listPendingBanners", () => {
  it("chỉ sạp có bản chờ, theo ô; có link xem trước; banner đang hiện là bản _s", async () => {
    const a = await submit(stall);
    await approveBanner(db.sql, store, stall, await sub(a, stall));
    const b = await submit(stall);
    const c = await submit(stall2);
    const list = await listPendingBanners(db.sql, store, "https://img/");
    expect(list.map((x) => x.code)).toEqual(["A01", "B01"]);
    expect(list[0]).toMatchObject({
      stallId: stall, stallName: "SẠP MỘT", sellerName: "Chị Bán", sellerEmail: "ban@x.vn", path: b,
      currentUrl: "https://img/" + thumbPath(a),
    });
    expect(list[0].submittedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(new Date(list[0].submittedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(list[0].url).toContain(b);
    expect(list[0].thumbUrl).toContain(thumbPath(b));
    expect(list[1]).toMatchObject({ stallId: stall2, path: c, currentUrl: null });
  });
});
