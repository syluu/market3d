import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CatalogStore, loadCatalog, loadCatalogAndOwners, loadStallDetail } from "./catalog.ts";
import { createTestDb, type TestDb } from "./test/db.ts";
import { DEFAULT_SETTINGS, publicSettings } from "../shared/settings.ts";

const IMG = "https://x.supabase.co/storage/v1/object/public/public-images/";
let db: TestDb;
let stallA = 0, stallB = 0;

beforeAll(async () => {
  db = await createTestDb();
  const sql = db.sql;
  await sql`insert into users (id, email, display_name, look, role) values
    ('11111111-1111-1111-1111-111111111111', 'ban@x.vn', 'Chị Ba',
     ${sql.json({ hairStyle: 1, hairColor: 0, skin: 2, topType: 0, topColor: 3, pattern: 0, patternColor: 1, bottomType: 0, bottomColor: 2, shoeColor: 1 })},
     'seller')`;
  const a = await sql`insert into stalls (slot, name, awning_color, seller_id, banner_path)
    values (0, 'SẠP CHỊ BA', 2, '11111111-1111-1111-1111-111111111111', 'stalls/1/banner/b.webp') returning id`;
  stallA = a[0].id;
  const b = await sql`insert into stalls (slot, name, seller_email) values (27, 'SẠP CHỜ', 'moi@x.vn') returning id`;
  stallB = b[0].id;
  await sql`insert into stalls (slot, name, deleted_at) values (3, 'ĐÃ GỠ', now())`;
  await sql`insert into products (stall_id, name, price, category, on_counter, sort_order, image_paths) values
    (${stallA}, 'Bánh mì', 20000, 'food', true, 2, '{stalls/1/products/1/a.webp}'),
    (${stallA}, 'Trà đá', 5000, 'drink', true, 1, '{}'),
    (${stallA}, 'Ẩn', 1, 'other', false, 0, '{}')`;
  await sql`insert into products (stall_id, name, price, category, on_counter, deleted_at) values
    (${stallA}, 'Đã xóa', 1, 'toy', true, now())`;
});
afterAll(async () => { await db.drop(); });

describe("loadCatalog", () => {
  it("chỉ sạp chưa gỡ, sắp theo ô, số hàng theo ô lớn nhất", async () => {
    const c = await loadCatalog(db.sql, IMG);
    expect(c.rows).toBe(14); // ô 27 → hàng 13 → 14 hàng
    expect(c.stalls.map((s) => s.slot)).toEqual([0, 27]);
  });

  it("thông tin người bán, banner, đồ trên quầy theo sort_order", async () => {
    const [a] = (await loadCatalog(db.sql, IMG)).stalls;
    expect(a).toMatchObject({ id: stallA, name: "SẠP CHỊ BA", awningColor: 2, bannerUrl: IMG + "stalls/1/banner/b.webp", version: 1 });
    expect(a.seller?.name).toBe("Chị Ba");
    expect(a.seller?.look?.topColor).toBe(3);
    expect(a.counter.map((c) => c.category)).toEqual(["drink", "food"]);
    // ảnh đầu tiên (đường dẫn trong bucket, chưa ghép imageBase) để vẽ thẻ ảnh trên quầy; chưa có ảnh → null
    expect(a.counter.map((c) => c.image)).toEqual([null, "stalls/1/products/1/a.webp"]);
  });

  it("sạp chưa có người bán đăng nhập thì seller = null", async () => {
    const b = (await loadCatalog(db.sql, IMG)).stalls[1];
    expect(b).toMatchObject({ id: stallB, seller: null, bannerUrl: null, counter: [] });
  });
});

  it("acceptsOrders: chỉ true khi có người bán VÀ đã khai đủ tài khoản nhận tiền; không lộ tài khoản ra catalog", async () => {
    const flags = async () => (await loadCatalog(db.sql, IMG)).stalls.map((s) => s.acceptsOrders);
    // A có người bán nhưng chưa khai tài khoản; B chưa có người bán
    expect(await flags()).toEqual([false, false]);
    await db.sql`update stalls set pay_bank = '970436', pay_account = '0011001234567', pay_name = 'NGUYEN VAN BA' where id = ${stallA}`;
    await db.sql`update stalls set pay_bank = '970436', pay_account = '99999999', pay_name = 'AI DO' where id = ${stallB}`;
    try {
      expect(await flags()).toEqual([true, false]); // B có tài khoản nhưng chưa có người bán → vẫn chưa nhận
      const c = await loadCatalog(db.sql, IMG);
      expect(JSON.stringify(c)).not.toMatch(/0011001234567|99999999|pay_|NGUYEN VAN BA|AI DO/);
      expect((await loadStallDetail(db.sql, IMG, stallA))?.acceptsOrders).toBe(true);
      await db.sql`update stalls set pay_name = null where id = ${stallA}`; // thiếu một trường → chưa nhận
      expect(await flags()).toEqual([false, false]);
    } finally {
      await db.sql`update stalls set pay_bank = null, pay_account = null, pay_name = null`;
    }
  });

  it("imageBase rỗng (chạy local không có Supabase): bannerUrl là đường dẫn nguyên văn, như ảnh menu/sản phẩm", async () => {
    const [a, b] = (await loadCatalog(db.sql, "")).stalls;
    expect(a.bannerUrl).toBe("stalls/1/banner/b.webp");
    expect(b.bannerUrl).toBeNull();
  });

describe("loadCatalog: cài đặt công khai", () => {
  it("chưa có dòng nào → mặc định; có dòng → theo DB", async () => {
    expect((await loadCatalog(db.sql, IMG)).settings).toEqual(publicSettings(DEFAULT_SETTINGS));
    await db.sql`insert into market_settings (key, value) values ('gate_theme', '"christmas"'), ('gate_title', '"CHỢ NOEL"')`;
    expect((await loadCatalog(db.sql, IMG)).settings).toEqual(publicSettings({ ...DEFAULT_SETTINGS, gateTheme: "christmas", gateTitle: "CHỢ NOEL" }));
    await db.sql`delete from market_settings`;
  });
});

describe("loadCatalogAndOwners", () => {
  it("trả chủ sạp (chỉ sạp đã có seller_id), không đưa user id vào catalog công khai", async () => {
    const { catalog, owners } = await loadCatalogAndOwners(db.sql, IMG);
    expect([...owners]).toEqual([[stallA, { slot: 0, userId: "11111111-1111-1111-1111-111111111111" }]]);
    expect(owners.has(stallB)).toBe(false); // mới có seller_email, chưa có seller_id
    expect(JSON.stringify(catalog)).not.toContain("11111111-1111");
    expect(catalog).toEqual(await loadCatalog(db.sql, IMG));
  });
});

describe("loadStallDetail", () => {
  it("sản phẩm chưa xóa kèm URL ảnh", async () => {
    const d = await loadStallDetail(db.sql, IMG, stallA);
    expect(d?.products.map((p) => p.name)).toEqual(["Ẩn", "Trà đá", "Bánh mì"]);
    expect(d?.products[2].images).toEqual([IMG + "stalls/1/products/1/a.webp"]);
  });
  it("sạp không tồn tại → null", async () => {
    expect(await loadStallDetail(db.sql, IMG, 999999)).toBeNull();
  });
});

describe("CatalogStore", () => {
  it("không có DB: catalog rỗng 5 hàng", async () => {
    const store = new CatalogStore(null);
    await store.start();
    expect(store.current.catalog).toEqual({ rows: 5, stalls: [], settings: DEFAULT_SETTINGS });
    store.stop();
  });

  it("DB lỗi: giữ catalog rỗng, thử lại, rồi báo onChange khi tải được", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const store = new CatalogStore(async () => {
      calls++;
      if (calls === 1) throw new Error("db down");
      return { rows: 12, stalls: [], settings: DEFAULT_SETTINGS };
    }, 30_000);
    const seen: number[] = [];
    store.onChange((c) => seen.push(c.rows));
    await store.start();
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(2);
    expect(seen).toEqual([12]);
    store.stop();
    vi.useRealTimers();
  });

  it("reload chồng nhau: lần tải cũ về muộn không đè bản mới", async () => {
    const resolvers: ((rows: number) => void)[] = [];
    const store = new CatalogStore(() => new Promise((res) => {
      resolvers.push((rows) => res({ rows, stalls: [], settings: DEFAULT_SETTINGS }));
    }));
    const p1 = store.reload();
    const p2 = store.reload();
    expect(resolvers.length).toBe(1);
    resolvers[0](5); // bản cũ
    await p1;
    await vi.waitFor(() => expect(resolvers.length).toBe(2));
    resolvers[1](7); // bản mới (bắt đầu sau lời gọi thứ hai)
    await p2;
    expect(store.current.catalog.rows).toBe(7);
  });

  it("ETag đổi khi nội dung đổi", async () => {
    let rows = 12;
    const store = new CatalogStore(async () => ({ rows, stalls: [], settings: DEFAULT_SETTINGS }));
    await store.start();
    const e1 = store.current.etag;
    rows = 13;
    await store.reload();
    expect(store.current.etag).not.toBe(e1);
    store.stop();
  });
});
