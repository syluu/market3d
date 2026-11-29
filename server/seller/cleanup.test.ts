import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanupOrphans } from "./cleanup.ts";
import { PENDING_BUCKET, PUBLIC_BUCKET } from "../imageStore.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { MemoryImageStore } from "../test/imageStore.ts";
import { seedSellers } from "../test/seller.ts";

let db: TestDb, store: MemoryImageStore, stall = 0, stall2 = 0;
const OLD = new Date(Date.now() - 2 * 24 * 3600_000);
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => {
  ({ stall, stall2 } = await seedSellers(db.sql));
  store = new MemoryImageStore();
});

describe("cleanupOrphans", () => {
  it("xóa file cũ không ai dùng; giữ file đang dùng (cả _s), file mới, file ngoài stalls/", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/a.webp"]}::text[])`;
    await db.sql`update stalls set menu_paths = ${["stalls/1/menu/m.webp"]}::text[], banner_path = 'stalls/1/banner/b.webp'
      where id = ${stall}`;
    const keep = [
      "stalls/1/products/1/a.webp", "stalls/1/products/1/a_s.webp", "stalls/1/menu/m.webp", "stalls/1/menu/m_s.webp",
      "stalls/1/banner/b.webp", "stalls/1/banner/b_s.webp",
    ];
    for (const k of keep) store.put(PUBLIC_BUCKET, k, 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/orphan_s.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/1/menu/new.webp", 10, new Date()); // vừa upload, chưa confirm
    store.put(PUBLIC_BUCKET, "other/x.webp", 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed.sort()).toEqual(["stalls/1/products/1/orphan.webp", "stalls/1/products/1/orphan_s.webp"]);
    for (const k of keep) expect(store.has(PUBLIC_BUCKET, k)).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "stalls/1/menu/new.webp")).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "other/x.webp")).toBe(true);
  });

  it("ảnh của sản phẩm đã xóa hoặc của sạp đã gỡ là mồ côi", async () => {
    await db.sql`insert into products (stall_id, name, price, category, image_paths, deleted_at)
      values (${stall}, 'A', 1, 'food', ${["stalls/1/products/1/d.webp"]}::text[], now())`;
    await db.sql`update stalls set menu_paths = ${["stalls/2/menu/g.webp"]}::text[], deleted_at = now() where id = ${stall2}`;
    store.put(PUBLIC_BUCKET, "stalls/1/products/1/d.webp", 10, OLD);
    store.put(PUBLIC_BUCKET, "stalls/2/menu/g.webp", 10, OLD);
    expect((await cleanupOrphans(db.sql, store)).removed.sort())
      .toEqual(["stalls/1/products/1/d.webp", "stalls/2/menu/g.webp"]);
  });

  it("định xóa quá nửa số file (và > 20 file) → bỏ qua, không xóa gì", async () => {
    for (let i = 0; i < 30; i++) store.put(PUBLIC_BUCKET, `stalls/9/menu/${i}.webp`, 10, OLD);
    const r = await cleanupOrphans(db.sql, store);
    expect(r.removed).toEqual([]);
    expect(r.skipped).toMatch(/bỏ qua/);
    expect(store.has(PUBLIC_BUCKET, "stalls/9/menu/0.webp")).toBe(true);
  });
});

  it("bucket pending: xóa bản chờ cũ không còn ai tham chiếu; giữ bản đang chờ (cả _s) và file mới; sạp đã gỡ thì xóa", async () => {
    await db.sql`update stalls set banner_pending_path = 'stalls/1/banner/p.webp' where id = ${stall}`;
    await db.sql`update stalls set banner_pending_path = 'stalls/2/banner/g.webp', deleted_at = now() where id = ${stall2}`;
    for (const k of ["stalls/1/banner/p.webp", "stalls/1/banner/p_s.webp", "stalls/1/banner/old.webp", "stalls/1/banner/old_s.webp", "stalls/2/banner/g.webp"]) {
      store.put(PENDING_BUCKET, k, 10, OLD);
    }
    store.put(PENDING_BUCKET, "stalls/1/banner/new.webp", 10, new Date()); // vừa upload, chưa confirm
    const r = await cleanupOrphans(db.sql, store);
    expect(r.pending.removed.sort()).toEqual(["stalls/1/banner/old.webp", "stalls/1/banner/old_s.webp", "stalls/2/banner/g.webp"]);
    expect(r.pending.scanned).toBe(6);
    expect(r.removed).toEqual([]);
    expect(store.has(PENDING_BUCKET, "stalls/1/banner/p_s.webp")).toBe(true);
    expect(store.has(PENDING_BUCKET, "stalls/1/banner/new.webp")).toBe(true);
  });

  it("ảnh slide sân khấu (stage/): giữ ảnh đang có trong stage_slides (cả _s) và file mới; xóa ảnh slide đã bỏ", async () => {
    const used = "stage/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";
    const gone = "stage/1b7a3c1e-1234-4abc-8def-0123456789ab.webp";
    await db.sql`insert into market_settings (key, value) values ('stage_slides', ${db.sql.json([{ image: used, title: "A", caption: "" }, { image: "https://x.com/a.png", title: "B", caption: "" }])})
      on conflict (key) do update set value = excluded.value`;
    for (const f of [used, used.replace(".webp", "_s.webp"), gone, gone.replace(".webp", "_s.webp")]) store.put(PUBLIC_BUCKET, f, 10, OLD);
    store.put(PUBLIC_BUCKET, "stage/2b7a3c1e-1234-4abc-8def-0123456789ab.webp", 10, new Date()); // vừa upload, chưa lưu
    const r = await cleanupOrphans(db.sql, store);
    expect(r.stage.removed.sort()).toEqual([gone, gone.replace(".webp", "_s.webp")]);
    expect(store.has(PUBLIC_BUCKET, used)).toBe(true);
    expect(store.has(PUBLIC_BUCKET, used.replace(".webp", "_s.webp"))).toBe(true);
    expect(store.has(PUBLIC_BUCKET, "stage/2b7a3c1e-1234-4abc-8def-0123456789ab.webp")).toBe(true);
    // Cài đặt hỏng / không có slide → mọi ảnh stage cũ là mồ côi (vẫn theo giới hạn an toàn).
    await db.sql`delete from market_settings where key = 'stage_slides'`;
    expect((await cleanupOrphans(db.sql, store)).stage.removed.sort()).toEqual([used, used.replace(".webp", "_s.webp")]);
  });

  it("ảnh QR hòm công đức và ảnh thông báo (kể cả thông báo đang ẩn, cũng ở stage/) không bị dọn", async () => {
    const qr = "stage/3b7a3c1e-1234-4abc-8def-0123456789ab.webp";
    const ad = "stage/4b7a3c1e-1234-4abc-8def-0123456789ab.webp";
    await db.sql`insert into market_settings (key, value) values ('donation', ${db.sql.json({ enabled: true, image: qr, title: "A", message: "" })})
      on conflict (key) do update set value = excluded.value`;
    await db.sql`insert into market_settings (key, value) values ('announcements', ${db.sql.json({ seconds: 8, items: [{ id: "a1", enabled: false, image: ad, title: "B", description: "", url: "" }] })})
      on conflict (key) do update set value = excluded.value`;
    for (const f of [qr, ad]) { store.put(PUBLIC_BUCKET, f, 10, OLD); store.put(PUBLIC_BUCKET, f.replace(".webp", "_s.webp"), 10, OLD); }
    const r = await cleanupOrphans(db.sql, store);
    for (const f of [qr, ad]) expect(r.stage.removed).not.toContain(f);
    expect(store.has(PUBLIC_BUCKET, qr) && store.has(PUBLIC_BUCKET, ad)).toBe(true);
    await db.sql`delete from market_settings where key in ('donation', 'announcements')`;
  });

  it("nhạc sân khấu (stage-audio/): giữ bài trong stage_tracks, bài đang chọn và file mới; xóa bài đã bỏ; ảnh stage/ không đụng", async () => {
    const f = (i: number, ext = "mp3") => `stage-audio/${i}b7a3c1e-1234-4abc-8def-0123456789ab.${ext}`;
    const set = (key: string, value: unknown) => db.sql`insert into market_settings (key, value) values (${key}, ${db.sql.json(value as never)})
      on conflict (key) do update set value = excluded.value`;
    await set("stage_tracks", [{ path: f(1), title: "A", size: 10 }, { path: f(2, "m4a"), title: "B", size: 10 }]);
    await set("stage_music", { url: f(3), playing: false, startedAt: null, volume: 0.8 });
    for (const p of [f(1), f(2, "m4a"), f(3), f(4), f(5, "wav")]) store.put(PUBLIC_BUCKET, p, 10, OLD);
    store.put(PUBLIC_BUCKET, f(6), 10, new Date()); // vừa upload, chưa xác nhận
    const r = await cleanupOrphans(db.sql, store);
    expect(r.stageAudio.scanned).toBe(6);
    expect(r.stageAudio.removed.sort()).toEqual([f(4), f(5, "wav")]);
    for (const p of [f(1), f(2, "m4a"), f(3), f(6)]) expect(store.has(PUBLIC_BUCKET, p)).toBe(true);
    expect(r.stage.removed).toEqual([]);
    // Giá trị stage_tracks hỏng (không phải mảng) → không dọn nhạc (thà để thừa còn hơn xóa nhầm cả thư viện).
    await set("stage_tracks", { hong: true });
    await expect(cleanupOrphans(db.sql, store)).rejects.toThrow(/stage_tracks/);
    expect(store.has(PUBLIC_BUCKET, f(1))).toBe(true);
    await db.sql`delete from market_settings where key in ('stage_tracks', 'stage_music')`;
  });
