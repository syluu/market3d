# Bước 7: Mua hàng và thanh toán VietQR – Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người mua đặt hàng ở một sạp (trừ kho ngay, giữ 15 phút), quét VietQR của người bán để chuyển khoản, người bán bấm "Đã nhận tiền" để xác nhận. Người bán và admin xem đơn, doanh thu, số lượng bán, tồn kho.

**Architecture:**
- Migration `005_orders.sql` thêm `products.stock`, tài khoản nhận tiền trên `stalls`, và hai bảng `orders` / `order_items`.
- Logic nằm trong `server/orders/*.ts`, gồm các hàm thuần trên `Sql` và được test bằng Postgres thật. Mỗi chuyển trạng thái là một câu `UPDATE … WHERE status = any(…)` có điều kiện, kèm trả kho trong cùng transaction.
- Router `server/api/orders.ts` phục vụ người mua (`/api/orders`), người bán (`/api/seller/...`), admin (gắn vào router `/api/admin` có sẵn), và API tồn kho công khai.
- Payload VietQR (EMVCo/NAPAS) tạo bằng `shared/vietqr.ts`, rồi vẽ ra canvas ở trình duyệt bằng thư viện `qrcode`.
- Trạng thái đơn được cập nhật bằng polling.
- Trang Admin thêm tab Đơn hàng và Doanh thu (Preact + htm). Chợ 3D thêm giỏ hàng, modal thanh toán và "Đơn của tôi" viết bằng DOM thuần.

**Tech Stack:** như bước 1–2 (Express 5, postgres.js, Preact + htm, Vite, vitest), thêm `qrcode`.

**Spec:** `docs/superpowers/specs/2026-11-28-orders-payment-design.md`

**Phần A (Task 1–9)** làm được ngay. **Phần B (Task 10–11)** cần xong bước 3 (`/seller`, `client/src/seller/app.ts`) và bước 4 (popup sản phẩm, `client/src/stallPopup.ts`). Task 12 là kiểm tra tổng thể và tài liệu.

**Lưu ý cho bước 3:** router `/api/seller` của task này đã chạy `auth.required` và `requireStall`. Khi viết bước 3, nên thêm route sản phẩm và upload vào cùng router này (export ra), thay vì tạo router thứ hai cũng gắn ở `/api/seller`. Nếu tạo router thứ hai, JWT sẽ bị kiểm tra hai lần cho mỗi request.

---

## Bản đồ file

| File | Tạo/Sửa | Trách nhiệm |
|---|---|---|
| `server/db/migrations/005_orders.sql` | Tạo | `stock`, `pay_*`, `orders`, `order_items` |
| `server/db/migrate.test.ts` | Sửa | Danh sách bảng mới |
| `shared/orders.ts` (+ test) | Tạo | Kiểu dữ liệu, giới hạn, nhãn trạng thái, ngân hàng, ngày giờ VN |
| `shared/vietqr.ts` (+ test) | Tạo | Payload VietQR + CRC16 |
| `server/validate.ts` | Sửa | Export `asObject` |
| `server/orders/validate.ts` (+ test) | Tạo | Kiểm tra body/query của đơn, thanh toán, kho, khoảng ngày |
| `server/test/orders.ts` | Tạo | Seed dữ liệu test dùng chung |
| `server/orders/orders.ts` (+ test) | Tạo | Đặt hàng, chuyển trạng thái, hết hạn, đọc đơn |
| `server/orders/payment.ts` (+ test) | Tạo | Tài khoản nhận tiền của sạp, sửa kho, kho công khai |
| `server/orders/reports.ts` (+ test) | Tạo | Lọc đơn, số liệu người bán/admin, CSV |
| `server/api/handle.ts` | Tạo | Bọc handler: lỗi nghiệp vụ → 400/404/409 (chuyển từ `api/admin.ts`) |
| `server/auth.ts` | Sửa | `requireStall` |
| `server/api/orders.ts` (+ test) | Tạo | Router người mua, người bán, admin, kho công khai |
| `server/api/admin.ts` | Sửa | Dùng `handle.ts`, gắn `adminOrderRoutes` |
| `server/index.ts` | Sửa | Gắn router, job hết hạn mỗi 60 giây |
| `client/src/orders/api.ts` | Tạo | Gọi API đơn hàng (người mua, người bán, admin) |
| `client/src/orders/table.ts`, `client/src/orders/stats.ts` | Tạo | Bảng đơn và các khối số liệu (Preact), dùng chung admin/người bán |
| `client/src/admin/orders.ts`, `client/src/admin/revenue.ts` | Tạo | Tab Đơn hàng, Doanh thu |
| `client/src/admin/app.ts`, `client/src/admin/admin.css` | Sửa | Thêm tab, CSS |
| `client/src/uiLock.ts`, `client/src/modal.ts` | Tạo | Khóa phím khi có modal; modal + helper DOM |
| `client/src/cart.ts` (+ test) | Tạo | Giỏ hàng một sạp, lưu sessionStorage |
| `client/src/checkout.ts`, `client/src/payment.ts`, `client/src/myOrders.ts`, `client/src/buyButton.ts` | Tạo | Giỏ/đặt hàng, màn hình QR, đơn của tôi, nút mua cho popup |
| `client/index.html`, `client/src/main.ts`, `client/src/style.css` | Sửa | Nút Giỏ, Đơn của tôi; khóa phím; CSS modal |
| `client/src/seller/{orders,revenue,payment}.ts` | Tạo (Phần B) | Ba tab người bán |
| `client/src/seller/app.ts`, `client/src/stallPopup.ts` | Sửa (Phần B) | Gắn tab; gắn `buyButton` |
| `README.md`, spec chính | Sửa | Tài liệu |

Mọi lệnh chạy từ thư mục gốc repo. Postgres test (`market3d-pg`, cổng 54329) phải đang chạy (`npm run test:db` nếu chưa).

---

## Phần A

### Task 1: Migration và kiểu dữ liệu dùng chung

**Files:** Tạo `server/db/migrations/005_orders.sql`, `shared/orders.ts`, `shared/orders.test.ts`. Sửa `server/db/migrate.test.ts`.

- [ ] **Step 1: Sửa test migration cho danh sách bảng mới (test sẽ fail)**

Trong `server/db/migrate.test.ts`, đổi dòng `expect(tables…)` thành:

```ts
    expect(tables.map((t) => t.table_name)).toEqual(["order_items", "orders", "products", "schema_migrations", "stalls", "users"]);
```

Thêm test cuối `describe("migrate")`:

```ts
  it("stock không âm, tài khoản ngân hàng đúng định dạng", async () => {
    const [{ id }] = await db.sql<{ id: number }[]>`insert into stalls (slot, name) values (9, 'K') returning id`;
    await expect(db.sql`insert into products (stall_id, name, price, category, stock) values (${id}, 'x', 1, 'food', -1)`)
      .rejects.toThrow(/products_stock_check/);
    await expect(db.sql`update stalls set pay_account = '12ab' where id = ${id}`).rejects.toThrow(/stalls_pay_account_check/);
    await db.sql`update stalls set pay_bank = '970436', pay_account = '0011001234567', pay_name = 'NGUYEN VAN A' where id = ${id}`;
  });
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run server/db/migrate.test.ts`
Expected: FAIL. Danh sách bảng thiếu `order_items`, `orders`.

- [ ] **Step 3: Tạo `server/db/migrations/005_orders.sql`**

```sql
-- Bước 7: mua hàng. Tồn kho, tài khoản nhận tiền của sạp, đơn hàng.
alter table products add column stock int not null default 0 check (stock >= 0);

alter table stalls
  add column pay_bank    text check (pay_bank ~ '^[0-9]{6}$'),
  add column pay_account text check (pay_account ~ '^[0-9]{6,19}$'),
  add column pay_name    text check (char_length(pay_name) between 2 and 50);

create table orders (
  id            serial primary key,
  code          text not null unique,
  buyer_id      uuid not null references users(id),
  stall_id      int  not null references stalls(id),
  total         int  not null check (total >= 0),
  note          text not null default '',
  status        text not null default 'pending'
                check (status in ('pending','claimed','paid','completed','cancelled','expired')),
  pay_bank      text not null,
  pay_account   text not null,
  pay_name      text not null,
  expires_at    timestamptz not null,
  claimed_at    timestamptz,
  paid_at       timestamptz,
  completed_at  timestamptz,
  cancelled_at  timestamptz,
  cancel_reason text,
  confirmed_by  uuid references users(id),
  created_at    timestamptz not null default now()
);
create index orders_stall on orders (stall_id, id desc);
create index orders_buyer on orders (buyer_id, id desc);
create index orders_open on orders (status, expires_at) where status in ('pending','claimed');
create index orders_paid on orders (paid_at) where status in ('paid','completed');

create table order_items (
  order_id   int  not null references orders(id) on delete cascade,
  product_id int  not null references products(id),
  name       text not null,
  price      int  not null check (price >= 0),
  qty        int  not null check (qty between 1 and 99),
  primary key (order_id, product_id)
);
```

- [ ] **Step 4: Chạy lại test migration**

Run: `npx vitest run server/db/migrate.test.ts`
Expected: PASS (3 test)

- [ ] **Step 5: Viết test cho helper ngày giờ trong `shared/orders.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { addDays, bankName, formatVnd, vnToday } from "./orders.ts";

describe("ngày giờ Việt Nam", () => {
  it("vnToday theo UTC+7", () => {
    expect(vnToday(new Date("2026-11-27T16:59:00Z"))).toBe("2026-11-27");
    expect(vnToday(new Date("2026-11-27T17:00:00Z"))).toBe("2026-11-28");
  });
  it("addDays qua tháng, qua năm", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("hiển thị", () => {
  it("formatVnd, bankName", () => {
    expect(formatVnd(1234567)).toBe("1.234.567 đ");
    expect(bankName("970436")).toBe("Vietcombank");
    expect(bankName("000000")).toBe("000000");
  });
});
```

- [ ] **Step 6: Tạo `shared/orders.ts`**

```ts
/** Đơn hàng: kiểu dữ liệu API, giới hạn, ngân hàng, ngày giờ VN. Dùng chung server và client. */

export const ORDER_TTL_MIN = 15;
export const MAX_ORDER_ITEMS = 20;
export const MAX_QTY = 99;
/** Số đơn "pending" tối đa một người mua được giữ cùng lúc */
export const MAX_OPEN_ORDERS = 3;
export const MAX_ORDER_TOTAL = 50_000_000;
export const MAX_STOCK = 9999;
export const NOTE_MAX = 200;
export const REASON_MAX = 200;

export const ORDER_STATUSES = ["pending", "claimed", "paid", "completed", "cancelled", "expired"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Chờ chuyển khoản",
  claimed: "Chờ người bán xác nhận",
  paid: "Đã thanh toán",
  completed: "Đã giao",
  cancelled: "Đã huỷ",
  expired: "Hết hạn",
};

/** Bộ lọc danh sách đơn → các trạng thái (null = tất cả). */
export const STATUS_FILTERS = {
  open: ["pending", "claimed"],
  paid: ["paid"],
  completed: ["completed"],
  closed: ["cancelled", "expired"],
  all: null,
} as const satisfies Record<string, readonly OrderStatus[] | null>;
export type StatusFilter = keyof typeof STATUS_FILTERS;

/** bank = mã BIN 6 số của NAPAS; name = IN HOA không dấu */
export interface PaymentInfo { bank: string; account: string; name: string }

export interface OrderItemView { productId: number; name: string; price: number; qty: number }

export interface OrderView {
  id: number;
  code: string;
  status: OrderStatus;
  stall: { id: number; code: string; name: string };
  buyer: { id: string; name: string; email: string };
  items: OrderItemView[];
  total: number;
  note: string;
  payment: PaymentInfo;
  createdAt: string;
  expiresAt: string;
  claimedAt: string | null;
  paidAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

/** Ngày dạng YYYY-MM-DD theo giờ Việt Nam, tính cả hai đầu */
export interface StatsRange { from: string; to: string }
export interface StatsTotals { revenue: number; orders: number; itemsSold: number; openOrders: number; openAmount: number }
export interface DayStat { day: string; revenue: number; orders: number }
/** stock = null: sản phẩm đã xoá nhưng từng bán */
export interface ProductStat { productId: number; name: string; qty: number; revenue: number; stock: number | null }
export interface StallStat { stallId: number; code: string; name: string; revenue: number; orders: number; itemsSold: number; openOrders: number }
export interface SellerStats { range: StatsRange; totals: StatsTotals; byDay: DayStat[]; byProduct: ProductStat[] }
export interface AdminStats { range: StatsRange; totals: StatsTotals; byDay: DayStat[]; byStall: StallStat[] }

/** Mã BIN theo NAPAS. Đối chiếu tại https://api.vietqr.io/v2/banks khi thêm ngân hàng. */
export const BANKS: readonly { bin: string; name: string }[] = [
  { bin: "970436", name: "Vietcombank" },
  { bin: "970415", name: "VietinBank" },
  { bin: "970418", name: "BIDV" },
  { bin: "970405", name: "Agribank" },
  { bin: "970407", name: "Techcombank" },
  { bin: "970422", name: "MB Bank" },
  { bin: "970416", name: "ACB" },
  { bin: "970432", name: "VPBank" },
  { bin: "970423", name: "TPBank" },
  { bin: "970403", name: "Sacombank" },
  { bin: "970437", name: "HDBank" },
  { bin: "970441", name: "VIB" },
  { bin: "970443", name: "SHB" },
  { bin: "970426", name: "MSB" },
  { bin: "970448", name: "OCB" },
  { bin: "970440", name: "SeABank" },
  { bin: "970431", name: "Eximbank" },
  { bin: "970449", name: "LPBank" },
];

export const bankName = (bin: string) => BANKS.find((b) => b.bin === bin)?.name ?? bin;
export const formatVnd = (n: number) => n.toLocaleString("vi-VN") + " đ";

/** Hôm nay theo giờ Việt Nam (UTC+7, không có giờ mùa hè). */
export function vnToday(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "27/11 14:05" giờ Việt Nam */
export function formatVnTime(iso: string): string {
  return new Date(iso).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}
```

- [ ] **Step 7: Kiểm tra mã BIN**

Mở https://api.vietqr.io/v2/banks trong trình duyệt. Với mỗi dòng trong `BANKS`, kiểm tra trường `bin` khớp với ngân hàng có `shortName` tương ứng. Nếu lệch thì sửa theo trang đó.

- [ ] **Step 8: Chạy test và typecheck**

Run: `npx vitest run shared/orders.test.ts server/db/migrate.test.ts && npm run typecheck`
Expected: PASS, typecheck không lỗi

- [ ] **Step 9: Commit**

```bash
git add server/db/migrations/005_orders.sql server/db/migrate.test.ts shared/orders.ts shared/orders.test.ts
git commit -m "DB: tồn kho, tài khoản nhận tiền của sạp, bảng orders/order_items; kiểu dữ liệu đơn hàng"
```

---

### Task 2: Payload VietQR

**Files:** Tạo `shared/vietqr.ts`, `shared/vietqr.test.ts`

- [ ] **Step 1: Viết test**

```ts
import { describe, expect, it } from "vitest";
import { crc16, vietQrPayload } from "./vietqr.ts";

describe("crc16 (CCITT-FALSE)", () => {
  it("vector chuẩn", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
});

describe("vietQrPayload", () => {
  it("QR động có số tiền và nội dung", () => {
    const p = vietQrPayload({ bin: "970436", account: "0011001234567", amount: 45000, content: "M3DABC234" });
    const body =
      "000201" + "010212" +
      "3857" + "0010A000000727" + "0127" + "0006970436" + "0113" + "0011001234567" + "0208QRIBFTTA" +
      "5303704" + "540545000" + "5802VN" + "6213" + "0809M3DABC234" + "6304";
    expect(p).toBe(body + crc16(body));
  });

  it("không có số tiền → QR tĩnh (01=11), không có trường 54/62", () => {
    const p = vietQrPayload({ bin: "970422", account: "123456789" });
    expect(p.startsWith("000201010211")).toBe(true);
    expect(p).not.toContain("5405");
    expect(p).toMatch(/5802VN6304[0-9A-F]{4}$/);
  });

  it("trường quá 99 ký tự → lỗi", () => {
    expect(() => vietQrPayload({ bin: "970422", account: "1", content: "x".repeat(100) })).toThrow(/quá dài/);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run shared/vietqr.test.ts`
Expected: FAIL. Không tìm thấy module `./vietqr.ts`.

- [ ] **Step 3: Tạo `shared/vietqr.ts`**

```ts
/**
 * Payload VietQR (chuẩn EMVCo, quy định của NAPAS) để chuyển khoản qua app ngân hàng.
 * Chỉ dùng ký tự ASCII; nội dung là mã đơn (chữ và số).
 */

function tlv(id: string, value: string): string {
  if (value.length > 99) throw new Error(`VietQR: trường ${id} quá dài`);
  return id + String(value.length).padStart(2, "0") + value;
}

/** CRC-16/CCITT-FALSE: khởi tạo 0xFFFF, đa thức 0x1021. Trả về 4 ký tự HEX in hoa. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface VietQrInput {
  /** Mã BIN ngân hàng (6 số) */
  bin: string;
  account: string;
  /** VND; bỏ trống = QR tĩnh (người chuyển tự nhập số tiền) */
  amount?: number;
  /** Nội dung chuyển khoản */
  content?: string;
}

export function vietQrPayload(i: VietQrInput): string {
  const merchant = tlv("00", "A000000727") + tlv("01", tlv("00", i.bin) + tlv("01", i.account)) + tlv("02", "QRIBFTTA");
  let s = tlv("00", "01") + tlv("01", i.amount ? "12" : "11") + tlv("38", merchant) + tlv("53", "704");
  if (i.amount) s += tlv("54", String(i.amount));
  s += tlv("58", "VN");
  if (i.content) s += tlv("62", tlv("08", i.content));
  s += "6304";
  return s + crc16(s);
}
```

- [ ] **Step 4: Chạy test**

Run: `npx vitest run shared/vietqr.test.ts`
Expected: PASS (4 test)

- [ ] **Step 5: Commit**

```bash
git add shared/vietqr.ts shared/vietqr.test.ts
git commit -m "VietQR: tạo payload EMVCo/NAPAS và CRC16"
```

---

### Task 3: Kiểm tra đầu vào cho đơn hàng

**Files:** Sửa `server/validate.ts`. Tạo `server/orders/validate.ts`, `server/orders/validate.test.ts`.

- [ ] **Step 1: Export `asObject` trong `server/validate.ts`**

Đổi dòng `function asObject(body: unknown): Record<string, unknown> {` thành:

```ts
export function asObject(body: unknown): Record<string, unknown> {
```

- [ ] **Step 2: Viết test `server/orders/validate.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  normAccountName, parseListQuery, parseOrderInput, parsePaymentInput, parseRange, parseReason, parseStock,
} from "./validate.ts";

describe("parseOrderInput", () => {
  it("hợp lệ, ghi chú gọn khoảng trắng", () => {
    expect(parseOrderInput({ stallId: 3, items: [{ productId: 7, qty: 2 }], note: "  ít   đá " }))
      .toEqual({ stallId: 3, items: [{ productId: 7, qty: 2 }], note: "ít đá" });
    expect(parseOrderInput({ stallId: 3, items: [{ productId: 7, qty: 1 }] }).note).toBe("");
  });
  it("từ chối món trùng, số lượng sai, đơn rỗng, quá 20 món", () => {
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 1 }, { productId: 1, qty: 2 }] })).toThrow(/trùng/);
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 0 }] })).toThrow(/Số lượng/);
    expect(() => parseOrderInput({ stallId: 1, items: [{ productId: 1, qty: 100 }] })).toThrow(/Số lượng/);
    expect(() => parseOrderInput({ stallId: 1, items: [] })).toThrow(/1–20/);
    const many = Array.from({ length: 21 }, (_, i) => ({ productId: i + 1, qty: 1 }));
    expect(() => parseOrderInput({ stallId: 1, items: many })).toThrow(/1–20/);
    expect(() => parseOrderInput({ stallId: "1", items: [{ productId: 1, qty: 1 }] })).toThrow(/stallId/);
  });
});

describe("thanh toán", () => {
  it("normAccountName: bỏ dấu, IN HOA, gọn khoảng trắng", () => {
    expect(normAccountName("  Nguyễn Văn  Đức ")).toBe("NGUYEN VAN DUC");
  });
  it("parsePaymentInput", () => {
    expect(parsePaymentInput({ bank: "970436", account: " 0011001234567 ", name: "trần thị hai" }))
      .toEqual({ bank: "970436", account: "0011001234567", name: "TRAN THI HAI" });
    expect(parsePaymentInput({ bank: null })).toBeNull();
    expect(() => parsePaymentInput({ bank: "999999", account: "123456", name: "AB" })).toThrow(/Ngân hàng/);
    expect(() => parsePaymentInput({ bank: "970436", account: "12ab56", name: "AB" })).toThrow(/Số tài khoản/);
    expect(() => parsePaymentInput({ bank: "970436", account: "123456", name: "A1" })).toThrow(/Tên chủ tài khoản/);
  });
});

describe("kho, lý do", () => {
  it("parseStock", () => {
    expect(parseStock({ stock: 0 })).toBe(0);
    expect(() => parseStock({ stock: -1 })).toThrow(/Tồn kho/);
    expect(() => parseStock({ stock: 1.5 })).toThrow(/Tồn kho/);
    expect(() => parseStock({ stock: 10000 })).toThrow(/Tồn kho/);
  });
  it("parseReason bắt buộc", () => {
    expect(parseReason({ reason: " Không thấy tiền " })).toBe("Không thấy tiền");
    expect(() => parseReason({})).toThrow(/lý do/);
  });
});

describe("parseRange", () => {
  const now = new Date("2026-11-27T20:00:00Z"); // 28/11 giờ VN
  it("mặc định 30 ngày đến hôm nay (giờ VN)", () => {
    expect(parseRange({}, now)).toEqual({ from: "2026-10-30", to: "2026-11-28" });
  });
  it("từ chối ngày sai, from > to, quá 366 ngày", () => {
    expect(() => parseRange({ from: "2026-02-30", to: "2026-03-01" }, now)).toThrow(/không hợp lệ/);
    expect(() => parseRange({ from: "2026-11-10", to: "2026-11-01" }, now)).toThrow(/trước/);
    expect(() => parseRange({ from: "2025-01-01", to: "2026-11-01" }, now)).toThrow(/366/);
    expect(parseRange({ from: "2025-11-28", to: "2026-11-28" }, now)).toEqual({ from: "2025-11-28", to: "2026-11-28" });
  });
});

describe("parseListQuery", () => {
  it("mặc định đơn đang mở; stallId chỉ khi được phép", () => {
    expect(parseListQuery({}, true)).toEqual({ statuses: ["pending", "claimed"] });
    expect(parseListQuery({ status: "all", stallId: "4", q: "  m3d " }, true)).toEqual({ statuses: null, stallId: 4, q: "m3d" });
    expect(parseListQuery({ stallId: "4" }, false)).toEqual({ statuses: ["pending", "claimed"] });
    expect(parseListQuery({ status: "paid", from: "2026-11-01", to: "2026-11-02" }, false))
      .toEqual({ statuses: ["paid"], range: { from: "2026-11-01", to: "2026-11-02" } });
  });
  it("status lạ → lỗi (kể cả thuộc tính của Object.prototype)", () => {
    expect(() => parseListQuery({ status: "toString" }, true)).toThrow(/status/);
  });
});
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `npx vitest run server/orders/validate.test.ts`
Expected: FAIL. Không tìm thấy module `./validate.ts`.

- [ ] **Step 4: Tạo `server/orders/validate.ts`**

```ts
import { asObject, parseId, ValidationError } from "../validate.ts";
import {
  addDays, BANKS, MAX_ORDER_ITEMS, MAX_QTY, MAX_STOCK, NOTE_MAX, REASON_MAX, STATUS_FILTERS, vnToday,
  type OrderStatus, type PaymentInfo, type StatsRange, type StatusFilter,
} from "../../shared/orders.ts";

export interface OrderInput { stallId: number; items: { productId: number; qty: number }[]; note: string }

/** Bộ lọc danh sách đơn (dùng ở reports.ts). */
export interface OrderFilter {
  stallId?: number;
  /** null = mọi trạng thái */
  statuses: readonly OrderStatus[] | null;
  /** Lọc theo ngày đặt (giờ VN) */
  range?: StatsRange;
  /** Tìm trong mã đơn, email, tên người mua */
  q?: string;
  limit?: number;
}

const posInt = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;

function cleanText(v: unknown, max: number, label: string): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new ValidationError(`${label} không hợp lệ`);
  const t = v.replace(/\s+/g, " ").trim();
  if (t.length > max) throw new ValidationError(`${label} tối đa ${max} ký tự`);
  return t;
}

export function parseOrderInput(body: unknown): OrderInput {
  const b = asObject(body);
  if (!posInt(b.stallId, 1e9)) throw new ValidationError("stallId không hợp lệ");
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > MAX_ORDER_ITEMS) {
    throw new ValidationError(`Đơn cần 1–${MAX_ORDER_ITEMS} món`);
  }
  const seen = new Set<number>();
  const items = b.items.map((raw) => {
    const it = asObject(raw);
    if (!posInt(it.productId, 1e9)) throw new ValidationError("productId không hợp lệ");
    if (!posInt(it.qty, MAX_QTY)) throw new ValidationError(`Số lượng phải là 1–${MAX_QTY}`);
    if (seen.has(it.productId)) throw new ValidationError("Món bị trùng trong đơn");
    seen.add(it.productId);
    return { productId: it.productId, qty: it.qty };
  });
  return { stallId: b.stallId, items, note: cleanText(b.note, NOTE_MAX, "Ghi chú") };
}

export function parseReason(body: unknown): string {
  const r = cleanText(asObject(body).reason, REASON_MAX, "Lý do");
  if (!r) throw new ValidationError("Cần nhập lý do");
  return r;
}

/** Tên chủ tài khoản như app ngân hàng hiển thị: IN HOA, không dấu. */
export function normAccountName(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toUpperCase().replace(/\s+/g, " ").trim();
}

/** `{ bank: null }` = xoá thông tin nhận tiền. */
export function parsePaymentInput(body: unknown): PaymentInfo | null {
  const b = asObject(body);
  if (b.bank === null) return null;
  if (typeof b.bank !== "string" || !BANKS.some((x) => x.bin === b.bank)) throw new ValidationError("Ngân hàng không hợp lệ");
  const account = typeof b.account === "string" ? b.account.trim() : "";
  if (!/^[0-9]{6,19}$/.test(account)) throw new ValidationError("Số tài khoản gồm 6–19 chữ số");
  const name = typeof b.name === "string" ? normAccountName(b.name) : "";
  if (!/^[A-Z ]{2,50}$/.test(name)) throw new ValidationError("Tên chủ tài khoản cần 2–50 chữ cái");
  return { bank: b.bank, account, name };
}

export function parseStock(body: unknown): number {
  const s = asObject(body).stock;
  if (!Number.isInteger(s) || (s as number) < 0 || (s as number) > MAX_STOCK) {
    throw new ValidationError(`Tồn kho phải là số nguyên 0–${MAX_STOCK}`);
  }
  return s as number;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(v: unknown, label: string): string {
  if (typeof v !== "string" || !DAY_RE.test(v)) throw new ValidationError(`${label} phải có dạng YYYY-MM-DD`);
  const d = new Date(v + "T00:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError(`${label} không hợp lệ`);
  return v;
}

/** from/to giờ VN, tính cả hai đầu. Mặc định 30 ngày gần nhất; tối đa 366 ngày. */
export function parseRange(q: Record<string, unknown>, now = new Date()): StatsRange {
  const to = q.to === undefined || q.to === "" ? vnToday(now) : parseDay(q.to, "to");
  const from = q.from === undefined || q.from === "" ? addDays(to, -29) : parseDay(q.from, "from");
  if (from > to) throw new ValidationError("from phải trước hoặc bằng to");
  if (addDays(from, 365) < to) throw new ValidationError("Khoảng tối đa 366 ngày");
  return { from, to };
}

/** Query của danh sách đơn. allowStall = admin được lọc theo sạp. */
export function parseListQuery(q: Record<string, unknown>, allowStall: boolean): OrderFilter {
  const status = q.status === undefined || q.status === "" ? "open" : q.status;
  if (typeof status !== "string" || !Object.hasOwn(STATUS_FILTERS, status)) throw new ValidationError("status không hợp lệ");
  const f: OrderFilter = { statuses: STATUS_FILTERS[status as StatusFilter] };
  if (allowStall && q.stallId !== undefined && q.stallId !== "") f.stallId = parseId(String(q.stallId));
  if ((q.from !== undefined && q.from !== "") || (q.to !== undefined && q.to !== "")) f.range = parseRange(q);
  const text = typeof q.q === "string" ? q.q.trim().slice(0, 100) : "";
  if (text) f.q = text;
  return f;
}
```

- [ ] **Step 5: Chạy test**

Run: `npx vitest run server/orders/validate.test.ts server/validate.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add server/validate.ts server/orders/validate.ts server/orders/validate.test.ts
git commit -m "Đơn hàng: kiểm tra đầu vào (đơn, tài khoản nhận tiền, kho, khoảng ngày, bộ lọc)"
```

---

### Task 4: Đặt hàng, chuyển trạng thái, hết hạn (`server/orders/orders.ts`)

**Files:** Tạo `server/test/orders.ts`, `server/orders/orders.ts`, `server/orders/orders.test.ts`

- [ ] **Step 1: Tạo dữ liệu seed dùng chung `server/test/orders.ts`**

```ts
import type { Sql } from "../db/index.ts";

export const SELLER = "00000000-0000-0000-0000-000000000051";
export const SELLER2 = "00000000-0000-0000-0000-000000000052";
export const BUYER = "00000000-0000-0000-0000-0000000000b1";
export const BUYER2 = "00000000-0000-0000-0000-0000000000b2";
export const ADMIN = "00000000-0000-0000-0000-0000000000a1";

export interface Market { stall1: number; stall2: number; tea: number; bread: number; coffee: number }

/**
 * Xoá sạch và tạo lại:
 * - sạp 1 (A01) của SELLER, có tài khoản nhận tiền: Trà sữa 30.000đ (kho 5), Bánh mì 20.000đ (kho 1)
 * - sạp 2 (B01) của SELLER2, CHƯA có tài khoản: Cà phê 25.000đ (kho 10)
 */
export async function seedMarket(sql: Sql): Promise<Market> {
  await sql`delete from order_items`;
  await sql`delete from orders`;
  await sql`delete from products`;
  await sql`delete from stalls`;
  await sql`delete from users`;
  await sql`insert into users (id, email, display_name, role) values
    (${SELLER}, 'ban@x.vn', 'Người Bán', 'seller'), (${SELLER2}, 'ban2@x.vn', 'Người Bán Hai', 'seller'),
    (${BUYER}, 'mua@x.vn', 'Người Mua', 'user'), (${BUYER2}, 'mua2@x.vn', 'Người Mua Hai', 'user'),
    (${ADMIN}, 'boss@x.vn', 'Boss', 'admin')`;
  const [s1] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email, pay_bank, pay_account, pay_name)
    values (0, 'SẠP MỘT', ${SELLER}, 'ban@x.vn', '970436', '0011001234567', 'NGUYEN VAN BAN') returning id`;
  const [s2] = await sql<{ id: number }[]>`
    insert into stalls (slot, name, seller_id, seller_email) values (1, 'SẠP HAI', ${SELLER2}, 'ban2@x.vn') returning id`;
  const [tea] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock, sort_order) values (${s1.id}, 'Trà sữa', 30000, 'drink', 5, 0) returning id`;
  const [bread] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock, sort_order) values (${s1.id}, 'Bánh mì', 20000, 'food', 1, 1) returning id`;
  const [coffee] = await sql<{ id: number }[]>`
    insert into products (stall_id, name, price, category, stock) values (${s2.id}, 'Cà phê', 25000, 'drink', 10) returning id`;
  return { stall1: s1.id, stall2: s2.id, tea: tea.id, bread: bread.id, coffee: coffee.id };
}
```

- [ ] **Step 2: Viết test `server/orders/orders.test.ts`**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, BUYER2, SELLER, seedMarket, type Market } from "../test/orders.ts";
import { createOrder, expireOrders, getOrder, listBuyerOrders, transition } from "./orders.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

const stockOf = async (id: number) => (await db.sql<{ stock: number }[]>`select stock from products where id = ${id}`)[0].stock;
const order = (buyer: string, items: [number, number][], stallId = m.stall1) =>
  createOrder(db.sql, buyer, { stallId, items: items.map(([productId, qty]) => ({ productId, qty })), note: "" });
const expireNow = (id: number) => db.sql`update orders set expires_at = now() - interval '1 second' where id = ${id}`;

describe("createOrder", () => {
  it("trừ kho, tính tổng theo giá trong DB, chép tài khoản nhận tiền", async () => {
    const o = await order(BUYER, [[m.tea, 2], [m.bread, 1]]);
    expect(o).toMatchObject({
      status: "pending", total: 80000,
      stall: { id: m.stall1, code: "A01", name: "SẠP MỘT" },
      buyer: { id: BUYER, name: "Người Mua", email: "mua@x.vn" },
      payment: { bank: "970436", account: "0011001234567", name: "NGUYEN VAN BAN" },
    });
    expect(o.code).toMatch(/^M3D[A-HJ-NP-Z2-9]{6}$/);
    expect(o.items).toEqual([
      { productId: m.tea, name: "Trà sữa", price: 30000, qty: 2 },
      { productId: m.bread, name: "Bánh mì", price: 20000, qty: 1 },
    ]);
    expect(Date.parse(o.expiresAt) - Date.parse(o.createdAt)).toBe(15 * 60_000);
    expect(await stockOf(m.tea)).toBe(3);
    expect(await stockOf(m.bread)).toBe(0);
  });

  it("không đủ hàng → ConflictError, kho không đổi", async () => {
    await expect(order(BUYER, [[m.tea, 1], [m.bread, 2]])).rejects.toThrow(/chỉ còn 1/);
    expect(await stockOf(m.tea)).toBe(5);
    expect(await stockOf(m.bread)).toBe(1);
  });

  it("hai người tranh món cuối cùng → đúng một người mua được", async () => {
    const r = await Promise.allSettled([order(BUYER, [[m.bread, 1]]), order(BUYER2, [[m.bread, 1]])]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
    expect(await stockOf(m.bread)).toBe(0);
  });

  it("tối đa 3 đơn chờ thanh toán; huỷ bớt thì đặt tiếp được", async () => {
    const first = await order(BUYER, [[m.tea, 1]]);
    await order(BUYER, [[m.tea, 1]]);
    await order(BUYER, [[m.tea, 1]]);
    await expect(order(BUYER, [[m.tea, 1]])).rejects.toBeInstanceOf(ConflictError);
    await transition(db.sql, { buyerId: BUYER }, first.id, "cancel", { actorId: BUYER, reason: "Người mua huỷ" });
    await expect(order(BUYER, [[m.tea, 1]])).resolves.toMatchObject({ status: "pending" });
  });

  it("món của sạp khác → 404; sạp chưa có tài khoản → 409; chủ sạp tự mua → 400", async () => {
    await expect(order(BUYER, [[m.coffee, 1]])).rejects.toBeInstanceOf(NotFoundError);
    await expect(order(BUYER, [[m.coffee, 1]], m.stall2)).rejects.toBeInstanceOf(ConflictError);
    await expect(order(SELLER, [[m.tea, 1]])).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("transition", () => {
  it("claim → confirm → complete, lưu người xác nhận", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    const c = await transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER });
    expect(c.status).toBe("claimed");
    expect(c.claimedAt).not.toBeNull();
    const p = await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
    expect(p.status).toBe("paid");
    expect(p.paidAt).not.toBeNull();
    const [{ confirmed_by }] = await db.sql<{ confirmed_by: string }[]>`select confirmed_by from orders where id = ${o.id}`;
    expect(confirmed_by).toBe(SELLER);
    expect((await transition(db.sql, { stallId: m.stall1 }, o.id, "complete", { actorId: SELLER })).status).toBe("completed");
    expect(await stockOf(m.tea)).toBe(4);
  });

  it("người mua khác hoặc sạp khác → 404", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { buyerId: BUYER2 }, o.id, "claim", { actorId: BUYER2 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(transition(db.sql, { stallId: m.stall2 }, o.id, "confirm", { actorId: SELLER })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("chuyển sai trạng thái → 409 kèm trạng thái hiện tại", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { admin: true }, o.id, "complete", { actorId: SELLER })).rejects.toThrow(/Chờ chuyển khoản/);
  });

  it("báo đã chuyển sau khi hết hạn → 409 'hết hạn'", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expireNow(o.id);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "claim", { actorId: BUYER })).rejects.toThrow(/hết hạn/);
  });

  it("người mua huỷ → trả kho; huỷ lần hai → 409", async () => {
    const o = await order(BUYER, [[m.tea, 2]]);
    const c = await transition(db.sql, { buyerId: BUYER }, o.id, "cancel", { actorId: BUYER, reason: "Người mua huỷ" });
    expect(c).toMatchObject({ status: "cancelled", cancelReason: "Người mua huỷ" });
    expect(await stockOf(m.tea)).toBe(5);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "cancel", { actorId: BUYER })).rejects.toBeInstanceOf(ConflictError);
    expect(await stockOf(m.tea)).toBe(5);
  });

  it("người bán huỷ đơn đã thanh toán (đã hoàn tiền) → trả kho", async () => {
    const o = await order(BUYER, [[m.bread, 1]]);
    await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
    const r = await transition(db.sql, { stallId: m.stall1 }, o.id, "reject", { actorId: SELLER, reason: "Đã hoàn tiền" });
    expect(r.status).toBe("cancelled");
    expect(await stockOf(m.bread)).toBe(1);
  });

  it("người mua không được tự xác nhận (lỗi lập trình)", async () => {
    const o = await order(BUYER, [[m.tea, 1]]);
    await expect(transition(db.sql, { buyerId: BUYER }, o.id, "confirm", { actorId: BUYER })).rejects.toThrow(/không được/);
  });
});

describe("expireOrders", () => {
  it("pending quá hạn → expired + trả kho; claimed không bị đụng", async () => {
    const a = await order(BUYER, [[m.tea, 2]]);
    const b = await order(BUYER, [[m.tea, 1]]);
    await transition(db.sql, { buyerId: BUYER }, b.id, "claim", { actorId: BUYER });
    await expireNow(a.id);
    await expireNow(b.id);
    expect(await expireOrders(db.sql)).toBe(1);
    expect((await getOrder(db.sql, { buyerId: BUYER }, a.id)).status).toBe("expired");
    expect((await getOrder(db.sql, { buyerId: BUYER }, b.id)).status).toBe("claimed");
    expect(await stockOf(m.tea)).toBe(4);
    expect(await expireOrders(db.sql)).toBe(0);
  });
});

describe("đọc đơn", () => {
  it("listBuyerOrders chỉ đơn của mình, mới nhất trước; getOrder người khác → 404", async () => {
    const a = await order(BUYER, [[m.tea, 1]]);
    const b = await order(BUYER, [[m.bread, 1]]);
    await order(BUYER2, [[m.tea, 1]]);
    expect((await listBuyerOrders(db.sql, BUYER)).map((o) => o.id)).toEqual([b.id, a.id]);
    await expect(getOrder(db.sql, { buyerId: BUYER2 }, a.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `npx vitest run server/orders/orders.test.ts`
Expected: FAIL. Không tìm thấy module `./orders.ts`.

- [ ] **Step 4: Tạo `server/orders/orders.ts`**

```ts
import { randomInt } from "node:crypto";
import type postgres from "postgres";
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import {
  MAX_OPEN_ORDERS, MAX_ORDER_TOTAL, ORDER_STATUS_LABEL, ORDER_TTL_MIN, formatVnd,
  type OrderItemView, type OrderStatus, type OrderView,
} from "../../shared/orders.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";
import type { OrderInput } from "./validate.ts";

type Tx = postgres.TransactionSql<{}>;
type Q = Sql | Tx;

/** Ai đang thao tác: người mua (chỉ đơn của mình), người bán (chỉ đơn của sạp mình) hoặc admin. */
export type Scope = { buyerId: string } | { stallId: number } | { admin: true };
export type Action = "claim" | "cancel" | "confirm" | "reject" | "complete";

type Who = "buyer" | "seller" | "admin";
const RULES: Record<Action, { from: OrderStatus[]; to: OrderStatus; who: Who[]; restock: boolean }> = {
  claim: { from: ["pending"], to: "claimed", who: ["buyer"], restock: false },
  cancel: { from: ["pending"], to: "cancelled", who: ["buyer"], restock: true },
  confirm: { from: ["pending", "claimed"], to: "paid", who: ["seller", "admin"], restock: false },
  reject: { from: ["pending", "claimed", "paid"], to: "cancelled", who: ["seller", "admin"], restock: true },
  complete: { from: ["paid"], to: "completed", who: ["seller", "admin"], restock: false },
};
const STAMP: Partial<Record<OrderStatus, string>> = {
  claimed: "claimed_at", paid: "paid_at", completed: "completed_at", cancelled: "cancelled_at",
};

// ---- Mã đơn ----
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bỏ I, O, 0, 1 cho dễ đọc
export function newOrderCode(): string {
  let s = "M3D";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

// ---- Đọc đơn ----
export interface OrderRow {
  id: number; code: string; status: OrderStatus; total: number; note: string;
  pay_bank: string; pay_account: string; pay_name: string;
  created_at: Date; expires_at: Date; claimed_at: Date | null; paid_at: Date | null;
  completed_at: Date | null; cancelled_at: Date | null; cancel_reason: string | null;
  stall_id: number; stall_slot: number; stall_name: string;
  buyer_id: string; buyer_name: string; buyer_email: string;
  items: OrderItemView[];
}

/** `select … from orders o join stalls s join users u` — nối thêm `where …` phía sau. */
export const orderSelect = (q: Q) => q`
  select o.id, o.code, o.status, o.total, o.note, o.pay_bank, o.pay_account, o.pay_name,
    o.created_at, o.expires_at, o.claimed_at, o.paid_at, o.completed_at, o.cancelled_at, o.cancel_reason,
    s.id as stall_id, s.slot as stall_slot, s.name as stall_name,
    u.id as buyer_id, u.display_name as buyer_name, u.email as buyer_email,
    (select coalesce(json_agg(json_build_object(
        'productId', i.product_id, 'name', i.name, 'price', i.price, 'qty', i.qty) order by i.product_id), '[]')
     from order_items i where i.order_id = o.id) as items
  from orders o join stalls s on s.id = o.stall_id join users u on u.id = o.buyer_id`;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toView(r: OrderRow): OrderView {
  return {
    id: r.id, code: r.code, status: r.status,
    stall: { id: r.stall_id, code: slotPosition(r.stall_slot).code, name: r.stall_name },
    buyer: { id: r.buyer_id, name: r.buyer_name, email: r.buyer_email },
    items: r.items, total: r.total, note: r.note,
    payment: { bank: r.pay_bank, account: r.pay_account, name: r.pay_name },
    createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString(),
    claimedAt: iso(r.claimed_at), paidAt: iso(r.paid_at), completedAt: iso(r.completed_at),
    cancelledAt: iso(r.cancelled_at), cancelReason: r.cancel_reason,
  };
}

function scopeCond(q: Q, s: Scope) {
  if ("buyerId" in s) return q`o.buyer_id = ${s.buyerId}`;
  if ("stallId" in s) return q`o.stall_id = ${s.stallId}`;
  return q`true`;
}

/** Đơn trong phạm vi của người gọi; không có (hoặc không thuộc quyền) → 404. */
export async function getOrder(q: Q, scope: Scope, id: number): Promise<OrderView> {
  const [r] = await q<OrderRow[]>`${orderSelect(q)} where o.id = ${id} and ${scopeCond(q, scope)}`;
  if (!r) throw new NotFoundError("Không có đơn");
  return toView(r);
}

export async function listBuyerOrders(sql: Sql, buyerId: string): Promise<OrderView[]> {
  const rows = await sql<OrderRow[]>`${orderSelect(sql)} where o.buyer_id = ${buyerId} order by o.id desc limit 50`;
  return rows.map(toView);
}

// ---- Kho ----
/** Cộng lại kho theo order_items của các đơn. Khóa sản phẩm theo thứ tự id (cùng thứ tự với lúc đặt) để tránh deadlock. */
async function restoreStock(tx: Tx, orderIds: number[]) {
  if (!orderIds.length) return;
  await tx`select id from products where id in (select product_id from order_items where order_id = any(${orderIds}))
    order by id for update`;
  await tx`update products p set stock = p.stock + s.qty
    from (select product_id, sum(qty)::int as qty from order_items where order_id = any(${orderIds}) group by product_id) s
    where p.id = s.product_id`;
}

// ---- Đặt hàng ----
async function insertOrder(tx: Tx, buyerId: string, input: OrderInput, code: string): Promise<number> {
  // Khóa dòng user: hai request song song của cùng người không vượt MAX_OPEN_ORDERS.
  await tx`select id from users where id = ${buyerId} for update`;
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from orders where buyer_id = ${buyerId} and status = 'pending'`;
  if (n >= MAX_OPEN_ORDERS) {
    throw new ConflictError(`Bạn đang có ${n} đơn chưa thanh toán. Thanh toán hoặc huỷ bớt trước khi đặt thêm.`);
  }

  const [stall] = await tx<{ seller_id: string | null; pay_bank: string | null; pay_account: string | null; pay_name: string | null }[]>`
    select seller_id, pay_bank, pay_account, pay_name from stalls where id = ${input.stallId} and deleted_at is null`;
  if (!stall) throw new NotFoundError("Không có sạp");
  if (stall.seller_id === buyerId) throw new ValidationError("Không thể mua hàng của sạp mình");
  if (!stall.seller_id || !stall.pay_bank || !stall.pay_account || !stall.pay_name) {
    throw new ConflictError("Sạp này chưa nhận thanh toán");
  }

  const ids = input.items.map((i) => i.productId).sort((a, b) => a - b);
  // Khóa theo thứ tự id → hai đơn cùng món không deadlock.
  const products = await tx<{ id: number; name: string; price: number; stock: number }[]>`
    select id, name, price, stock from products
    where id = any(${ids}) and stall_id = ${input.stallId} and deleted_at is null
    order by id for update`;
  const byId = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  for (const it of input.items) {
    const p = byId.get(it.productId);
    if (!p) throw new NotFoundError("Có món không còn bán ở sạp này");
    if (p.stock < it.qty) throw new ConflictError(p.stock === 0 ? `"${p.name}" đã hết hàng` : `"${p.name}" chỉ còn ${p.stock}`);
    total += p.price * it.qty;
  }
  if (total > MAX_ORDER_TOTAL) throw new ValidationError(`Tổng đơn tối đa ${formatVnd(MAX_ORDER_TOTAL)}`);

  const [{ id }] = await tx<{ id: number }[]>`
    insert into orders (code, buyer_id, stall_id, total, note, pay_bank, pay_account, pay_name, expires_at)
    values (${code}, ${buyerId}, ${input.stallId}, ${total}, ${input.note},
      ${stall.pay_bank}, ${stall.pay_account}, ${stall.pay_name}, now() + ${`${ORDER_TTL_MIN} minutes`}::interval)
    returning id`;
  for (const it of input.items) {
    const p = byId.get(it.productId)!;
    await tx`update products set stock = stock - ${it.qty} where id = ${p.id}`;
    await tx`insert into order_items (order_id, product_id, name, price, qty) values (${id}, ${p.id}, ${p.name}, ${p.price}, ${it.qty})`;
  }
  return id;
}

export async function createOrder(sql: Sql, buyerId: string, input: OrderInput): Promise<OrderView> {
  for (let attempt = 0; ; attempt++) {
    try {
      const id = await sql.begin((tx) => insertOrder(tx, buyerId, input, newOrderCode()));
      return getOrder(sql, { buyerId }, id);
    } catch (e) {
      const err = e as { code?: string; constraint_name?: string };
      if (err.code === "23505" && err.constraint_name === "orders_code_key" && attempt < 3) continue;
      throw e;
    }
  }
}

// ---- Chuyển trạng thái ----
/** UPDATE không khớp dòng nào → giải thích vì sao (404 hoặc 409). */
async function explain(q: Q, scope: Scope, id: number): Promise<never> {
  const [o] = await q<{ status: OrderStatus; expired: boolean }[]>`
    select o.status, o.expires_at <= now() as expired from orders o where o.id = ${id} and ${scopeCond(q, scope)}`;
  if (!o) throw new NotFoundError("Không có đơn");
  if (o.status === "pending" && o.expired) throw new ConflictError("Đơn đã hết hạn giữ hàng");
  throw new ConflictError(`Đơn đang ở trạng thái "${ORDER_STATUS_LABEL[o.status]}"`);
}

export async function transition(
  sql: Sql, scope: Scope, id: number, action: Action, opts: { actorId: string; reason?: string },
): Promise<OrderView> {
  const rule = RULES[action];
  const who: Who = "buyerId" in scope ? "buyer" : "stallId" in scope ? "seller" : "admin";
  if (!rule.who.includes(who)) throw new Error(`transition: ${who} không được ${action}`);
  const stamp = STAMP[rule.to]!;
  const ok = await sql.begin(async (tx) => {
    const rows = await tx`
      update orders o set status = ${rule.to}, ${tx(stamp)} = now(),
        confirmed_by = coalesce(${action === "confirm" ? opts.actorId : null}::uuid, confirmed_by),
        cancel_reason = coalesce(${opts.reason ?? null}::text, cancel_reason)
      where o.id = ${id} and ${scopeCond(tx, scope)} and o.status = any(${rule.from})
        ${action === "claim" ? tx`and o.expires_at > now()` : tx``}
      returning o.id`;
    if (!rows.length) return false;
    if (rule.restock) await restoreStock(tx, [id]);
    return true;
  });
  if (!ok) await explain(sql, scope, id);
  return getOrder(sql, scope, id);
}

// ---- Hết hạn ----
/** pending quá expires_at → expired và trả kho. Trả về số đơn đã xử lý. */
export async function expireOrders(sql: Sql): Promise<number> {
  return sql.begin(async (tx) => {
    const rows = await tx<{ id: number }[]>`
      update orders set status = 'expired', cancelled_at = now()
      where id in (select id from orders where status = 'pending' and expires_at <= now() for update skip locked)
      returning id`;
    await restoreStock(tx, rows.map((r) => r.id));
    return rows.length;
  });
}
```

- [ ] **Step 5: Chạy test**

Run: `npx vitest run server/orders/orders.test.ts`
Expected: PASS (14 test). Nếu test "tranh món cuối cùng" bị lỗi kết nối, kiểm tra `createTestDb` có `max: 2` (cần 2 kết nối chạy song song).

- [ ] **Step 6: Typecheck và commit**

Run: `npm run typecheck`
Expected: không lỗi

```bash
git add server/test/orders.ts server/orders/orders.ts server/orders/orders.test.ts
git commit -m "Đơn hàng: đặt hàng giữ kho, chuyển trạng thái có điều kiện, hết hạn trả kho"
```

---

### Task 5: Tài khoản nhận tiền và tồn kho (`server/orders/payment.ts`)

**Files:** Tạo `server/orders/payment.ts`, `server/orders/payment.test.ts`

- [ ] **Step 1: Viết test**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, seedMarket, type Market } from "../test/orders.ts";
import { getPayment, setPayment, setStock, stallStock } from "./payment.ts";
import { createOrder } from "./orders.ts";
import { NotFoundError } from "../admin/errors.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

describe("tài khoản nhận tiền", () => {
  it("đọc, đặt, xoá; đặt xong thì sạp nhận đơn được", async () => {
    expect(await getPayment(db.sql, m.stall1)).toEqual({ bank: "970436", account: "0011001234567", name: "NGUYEN VAN BAN" });
    expect(await getPayment(db.sql, m.stall2)).toBeNull();
    const p = { bank: "970422", account: "123456789", name: "TRAN THI HAI" };
    expect(await setPayment(db.sql, m.stall2, p)).toEqual(p);
    const o = await createOrder(db.sql, BUYER, { stallId: m.stall2, items: [{ productId: m.coffee, qty: 1 }], note: "" });
    expect(o.payment).toEqual(p);
    await setPayment(db.sql, m.stall2, null);
    expect(await getPayment(db.sql, m.stall2)).toBeNull();
    // Đơn đã tạo giữ nguyên thông tin cũ
    const [{ pay_account }] = await db.sql<{ pay_account: string }[]>`select pay_account from orders where id = ${o.id}`;
    expect(pay_account).toBe("123456789");
  });

  it("sạp đã gỡ → 404", async () => {
    await db.sql`update stalls set deleted_at = now() where id = ${m.stall2}`;
    await expect(getPayment(db.sql, m.stall2)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setPayment(db.sql, m.stall2, null)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("tồn kho", () => {
  it("người bán sửa kho sản phẩm của mình; sạp khác hoặc đã xoá → 404", async () => {
    expect(await setStock(db.sql, m.stall1, m.tea, 42)).toEqual({ productId: m.tea, stock: 42 });
    await expect(setStock(db.sql, m.stall2, m.tea, 1)).rejects.toBeInstanceOf(NotFoundError);
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    await expect(setStock(db.sql, m.stall1, m.bread, 1)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("stallStock: chỉ sản phẩm còn bán", async () => {
    expect(await stallStock(db.sql, m.stall1)).toEqual({ [m.tea]: 5, [m.bread]: 1 });
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    expect(await stallStock(db.sql, m.stall1)).toEqual({ [m.tea]: 5 });
    expect(await stallStock(db.sql, 999999)).toEqual({});
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run server/orders/payment.test.ts`
Expected: FAIL. Không tìm thấy module `./payment.ts`.

- [ ] **Step 3: Tạo `server/orders/payment.ts`**

```ts
import type { Sql } from "../db/index.ts";
import type { PaymentInfo } from "../../shared/orders.ts";
import { NotFoundError } from "../admin/errors.ts";

export async function getPayment(sql: Sql, stallId: number): Promise<PaymentInfo | null> {
  const [r] = await sql<{ pay_bank: string | null; pay_account: string | null; pay_name: string | null }[]>`
    select pay_bank, pay_account, pay_name from stalls where id = ${stallId} and deleted_at is null`;
  if (!r) throw new NotFoundError("Không có sạp");
  return r.pay_bank && r.pay_account && r.pay_name ? { bank: r.pay_bank, account: r.pay_account, name: r.pay_name } : null;
}

/** null = xoá (sạp ngừng nhận đơn). Đơn đã tạo giữ bản chép riêng nên không bị ảnh hưởng. */
export async function setPayment(sql: Sql, stallId: number, p: PaymentInfo | null): Promise<PaymentInfo | null> {
  const rows = await sql`
    update stalls set pay_bank = ${p?.bank ?? null}, pay_account = ${p?.account ?? null}, pay_name = ${p?.name ?? null}
    where id = ${stallId} and deleted_at is null returning id`;
  if (!rows.length) throw new NotFoundError("Không có sạp");
  return p;
}

/** Đặt "số còn bán được" của một sản phẩm thuộc sạp. */
export async function setStock(sql: Sql, stallId: number, productId: number, stock: number) {
  const [r] = await sql<{ id: number; stock: number }[]>`
    update products set stock = ${stock}
    where id = ${productId} and stall_id = ${stallId} and deleted_at is null returning id, stock`;
  if (!r) throw new NotFoundError("Không có sản phẩm");
  return { productId: r.id, stock: r.stock };
}

/** Tồn kho công khai: { productId: stock } của các sản phẩm còn bán. */
export async function stallStock(sql: Sql, stallId: number): Promise<Record<number, number>> {
  const rows = await sql<{ id: number; stock: number }[]>`
    select p.id, p.stock from products p join stalls s on s.id = p.stall_id
    where p.stall_id = ${stallId} and p.deleted_at is null and s.deleted_at is null`;
  return Object.fromEntries(rows.map((r) => [r.id, r.stock]));
}
```

- [ ] **Step 4: Chạy test**

Run: `npx vitest run server/orders/payment.test.ts`
Expected: PASS (4 test)

- [ ] **Step 5: Commit**

```bash
git add server/orders/payment.ts server/orders/payment.test.ts
git commit -m "Sạp: tài khoản nhận tiền, sửa tồn kho, API tồn kho công khai (hàm DB)"
```

---

### Task 6: Lọc đơn, số liệu và CSV (`server/orders/reports.ts`)

**Files:** Tạo `server/orders/reports.ts`, `server/orders/reports.test.ts`

- [ ] **Step 1: Viết test**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../test/db.ts";
import { BUYER, BUYER2, SELLER, seedMarket, type Market } from "../test/orders.ts";
import { createOrder, transition } from "./orders.ts";
import { adminStats, listOrders, ordersCsv, sellerStats } from "./reports.ts";
import type { OrderView } from "../../shared/orders.ts";

let db: TestDb;
let m: Market;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

const order = (buyer: string, productId: number, qty: number) =>
  createOrder(db.sql, buyer, { stallId: m.stall1, items: [{ productId, qty }], note: "" });
/** Xác nhận rồi đặt paid_at cố định để kiểm tra chia ngày theo giờ VN. */
async function paidAt(o: OrderView, at: string) {
  await transition(db.sql, { stallId: m.stall1 }, o.id, "confirm", { actorId: SELLER });
  await db.sql`update orders set paid_at = ${at} where id = ${o.id}`;
}

describe("listOrders", () => {
  it("lọc theo trạng thái, sạp, từ khoá; đơn đang mở lên đầu", async () => {
    const a = await order(BUYER, m.tea, 1);
    const b = await order(BUYER2, m.tea, 1);
    await transition(db.sql, { stallId: m.stall1 }, a.id, "confirm", { actorId: SELLER });
    expect((await listOrders(db.sql, { statuses: ["pending", "claimed"] })).map((o) => o.id)).toEqual([b.id]);
    expect((await listOrders(db.sql, { statuses: null })).map((o) => o.id)).toEqual([b.id, a.id]);
    expect(await listOrders(db.sql, { statuses: null, stallId: m.stall2 })).toEqual([]);
    expect((await listOrders(db.sql, { statuses: null, q: a.code.slice(2).toLowerCase() })).map((o) => o.id)).toEqual([a.id]);
    expect((await listOrders(db.sql, { statuses: null, q: "mua2@" })).map((o) => o.id)).toEqual([b.id]);
    expect(await listOrders(db.sql, { statuses: null, q: "%" })).toEqual([]);
  });

  it("lọc theo ngày đặt (giờ VN)", async () => {
    const a = await order(BUYER, m.tea, 1);
    await db.sql`update orders set created_at = '2026-11-20T17:30:00Z' where id = ${a.id}`; // 21/11 00:30 VN
    expect(await listOrders(db.sql, { statuses: null, range: { from: "2026-11-20", to: "2026-11-20" } })).toEqual([]);
    expect((await listOrders(db.sql, { statuses: null, range: { from: "2026-11-21", to: "2026-11-21" } })).map((o) => o.id)).toEqual([a.id]);
  });
});

describe("số liệu", () => {
  it("doanh thu theo paid_at giờ VN, đã bán, đang chờ, theo sản phẩm và theo sạp", async () => {
    const o1 = await order(BUYER, m.tea, 2);    // 60.000
    const o2 = await order(BUYER2, m.bread, 1); // 20.000
    await order(BUYER, m.tea, 1);               // đang chờ 30.000
    await paidAt(o1, "2026-11-20T17:30:00Z");   // 21/11 00:30 VN
    await paidAt(o2, "2026-11-21T16:59:00Z");   // 21/11 23:59 VN
    const range = { from: "2026-11-21", to: "2026-11-21" };

    const s = await sellerStats(db.sql, m.stall1, range);
    expect(s.totals).toEqual({ revenue: 80000, orders: 2, itemsSold: 3, openOrders: 1, openAmount: 30000 });
    expect(s.byDay).toEqual([{ day: "2026-11-21", revenue: 80000, orders: 2 }]);
    expect(s.byProduct).toEqual([
      { productId: m.tea, name: "Trà sữa", qty: 2, revenue: 60000, stock: 2 },
      { productId: m.bread, name: "Bánh mì", qty: 1, revenue: 20000, stock: 0 },
    ]);

    expect((await sellerStats(db.sql, m.stall1, { from: "2026-11-20", to: "2026-11-20" })).totals.revenue).toBe(0);

    const a = await adminStats(db.sql, range);
    expect(a.totals.revenue).toBe(80000);
    expect(a.byStall).toEqual([
      { stallId: m.stall1, code: "A01", name: "SẠP MỘT", revenue: 80000, orders: 2, itemsSold: 3, openOrders: 1 },
      { stallId: m.stall2, code: "B01", name: "SẠP HAI", revenue: 0, orders: 0, itemsSold: 0, openOrders: 0 },
    ]);
  });

  it("sản phẩm đã xoá nhưng từng bán vẫn có trong byProduct (stock = null)", async () => {
    const o = await order(BUYER, m.bread, 1);
    await paidAt(o, "2026-11-21T03:00:00Z");
    await db.sql`update products set deleted_at = now() where id = ${m.bread}`;
    const s = await sellerStats(db.sql, m.stall1, { from: "2026-11-21", to: "2026-11-21" });
    expect(s.byProduct).toContainEqual({ productId: m.bread, name: "Bánh mì", qty: 1, revenue: 20000, stock: null });
  });
});

describe("ordersCsv", () => {
  it("BOM, escape dấu phẩy/ngoặc kép, chống chèn công thức", () => {
    const o: OrderView = {
      id: 1, code: "M3DAAAAAA", status: "paid",
      stall: { id: 1, code: "A01", name: "SẠP, MỘT" },
      buyer: { id: "x", name: '=HYPERLINK("x")', email: "a@x.vn" },
      items: [{ productId: 1, name: "Trà", price: 30000, qty: 2 }],
      total: 60000, note: "", payment: { bank: "970436", account: "1", name: "A" },
      createdAt: "2026-11-20T17:30:00.000Z", expiresAt: "2026-11-20T17:45:00.000Z",
      claimedAt: null, paidAt: "2026-11-20T17:35:00.000Z", completedAt: null, cancelledAt: null, cancelReason: null,
    };
    const csv = ordersCsv([o]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [head, row] = csv.slice(1).split("\r\n");
    expect(head.startsWith("Mã đơn,Sạp,Tên sạp")).toBe(true);
    expect(row).toBe(`M3DAAAAAA,A01,"SẠP, MỘT","'=HYPERLINK(""x"")",a@x.vn,Trà x2,60000,Đã thanh toán,2026-11-21 00:30:00,2026-11-21 00:35:00,,`);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run server/orders/reports.test.ts`
Expected: FAIL. Không tìm thấy module `./reports.ts`.

- [ ] **Step 3: Tạo `server/orders/reports.ts`**

```ts
import type { Sql } from "../db/index.ts";
import { slotPosition } from "../../shared/catalog.ts";
import {
  addDays, ORDER_STATUS_LABEL,
  type AdminStats, type DayStat, type OrderView, type ProductStat, type SellerStats, type StatsRange, type StatsTotals,
} from "../../shared/orders.ts";
import { orderSelect, toView, type OrderRow } from "./orders.ts";
import type { OrderFilter } from "./validate.ts";

const TZ = "Asia/Ho_Chi_Minh";
/** 00:00 giờ VN của ngày `day` */
const dayStart = (day: string) => new Date(`${day}T00:00:00+07:00`);
const like = (s: string) => "%" + s.replace(/[\\%_]/g, "\\$&") + "%";

export async function listOrders(sql: Sql, f: OrderFilter): Promise<OrderView[]> {
  const rows = await sql<OrderRow[]>`${orderSelect(sql)} where true
    ${f.stallId ? sql`and o.stall_id = ${f.stallId}` : sql``}
    ${f.statuses ? sql`and o.status = any(${[...f.statuses]})` : sql``}
    ${f.range ? sql`and o.created_at >= ${dayStart(f.range.from)} and o.created_at < ${dayStart(addDays(f.range.to, 1))}` : sql``}
    ${f.q ? sql`and (o.code ilike ${like(f.q)} or u.email ilike ${like(f.q)} or u.display_name ilike ${like(f.q)})` : sql``}
    order by (o.status in ('pending', 'claimed')) desc, o.id desc
    limit ${f.limit ?? 200}`;
  return rows.map(toView);
}

/** Điều kiện "đơn đã trả tiền trong khoảng" (theo paid_at). Tạo mới mỗi lần dùng. */
function paidIn(sql: Sql, r: StatsRange, stallId?: number) {
  return sql`o.status in ('paid', 'completed') and o.paid_at >= ${dayStart(r.from)} and o.paid_at < ${dayStart(addDays(r.to, 1))}
    ${stallId ? sql`and o.stall_id = ${stallId}` : sql``}`;
}

async function totals(sql: Sql, r: StatsRange, stallId?: number): Promise<StatsTotals> {
  const [t] = await sql<{ revenue: number; orders: number; items_sold: number }[]>`
    select coalesce(sum(o.total), 0)::float8 as revenue, count(*)::int as orders, coalesce(sum(it.qty), 0)::int as items_sold
    from orders o cross join lateral (select sum(qty) as qty from order_items i where i.order_id = o.id) it
    where ${paidIn(sql, r, stallId)}`;
  const [w] = await sql<{ n: number; amount: number }[]>`
    select count(*)::int as n, coalesce(sum(o.total), 0)::float8 as amount from orders o
    where o.status in ('pending', 'claimed') ${stallId ? sql`and o.stall_id = ${stallId}` : sql``}`;
  return { revenue: t.revenue, orders: t.orders, itemsSold: t.items_sold, openOrders: w.n, openAmount: w.amount };
}

async function byDay(sql: Sql, r: StatsRange, stallId?: number): Promise<DayStat[]> {
  const rows = await sql<DayStat[]>`
    select to_char(o.paid_at at time zone ${TZ}, 'YYYY-MM-DD') as day,
      sum(o.total)::float8 as revenue, count(*)::int as orders
    from orders o where ${paidIn(sql, r, stallId)}
    group by 1 order by 1`;
  return [...rows];
}

export async function sellerStats(sql: Sql, stallId: number, range: StatsRange): Promise<SellerStats> {
  const sold = await sql<{ product_id: number; name: string; qty: number; revenue: number }[]>`
    select i.product_id, max(i.name) as name, sum(i.qty)::int as qty, sum(i.qty * i.price)::float8 as revenue
    from order_items i join orders o on o.id = i.order_id
    where ${paidIn(sql, range, stallId)}
    group by i.product_id`;
  const products = await sql<{ id: number; name: string; stock: number }[]>`
    select id, name, stock from products where stall_id = ${stallId} and deleted_at is null order by sort_order, id`;
  const soldBy = new Map(sold.map((s) => [s.product_id, s]));
  const byProduct: ProductStat[] = products.map((p) => ({
    productId: p.id, name: p.name, qty: soldBy.get(p.id)?.qty ?? 0, revenue: soldBy.get(p.id)?.revenue ?? 0, stock: p.stock,
  }));
  const live = new Set(products.map((p) => p.id));
  for (const s of sold) {
    if (!live.has(s.product_id)) byProduct.push({ productId: s.product_id, name: s.name, qty: s.qty, revenue: s.revenue, stock: null });
  }
  byProduct.sort((a, b) => b.revenue - a.revenue); // sort ổn định: món chưa bán giữ thứ tự của sạp
  return { range, totals: await totals(sql, range, stallId), byDay: await byDay(sql, range, stallId), byProduct };
}

export async function adminStats(sql: Sql, range: StatsRange): Promise<AdminStats> {
  const rows = await sql<{ id: number; slot: number; name: string; revenue: number; orders: number; items_sold: number; open_orders: number }[]>`
    with paid as (
      select o.stall_id, sum(o.total) as revenue, count(*) as orders, coalesce(sum(it.qty), 0) as items_sold
      from orders o cross join lateral (select sum(qty) as qty from order_items i where i.order_id = o.id) it
      where ${paidIn(sql, range)}
      group by o.stall_id
    ), waiting as (
      select stall_id, count(*) as n from orders where status in ('pending', 'claimed') group by stall_id
    )
    select s.id, s.slot, s.name,
      coalesce(p.revenue, 0)::float8 as revenue, coalesce(p.orders, 0)::int as orders,
      coalesce(p.items_sold, 0)::int as items_sold, coalesce(w.n, 0)::int as open_orders
    from stalls s left join paid p on p.stall_id = s.id left join waiting w on w.stall_id = s.id
    where s.deleted_at is null or p.stall_id is not null or w.stall_id is not null
    order by revenue desc, s.slot`;
  return {
    range,
    totals: await totals(sql, range),
    byDay: await byDay(sql, range),
    byStall: rows.map((r) => ({
      stallId: r.id, code: slotPosition(r.slot).code, name: r.name,
      revenue: r.revenue, orders: r.orders, itemsSold: r.items_sold, openOrders: r.open_orders,
    })),
  };
}

// ---- CSV ----
function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // chống chèn công thức khi mở bằng Excel/Sheets
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const vnTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: TZ }) : "");

/** CSV UTF-8 có BOM (để Excel đọc đúng tiếng Việt), xuống dòng CRLF. */
export function ordersCsv(orders: OrderView[]): string {
  const head = ["Mã đơn", "Sạp", "Tên sạp", "Người mua", "Email", "Món", "Tổng (VND)", "Trạng thái",
    "Đặt lúc", "Thanh toán lúc", "Ghi chú", "Lý do huỷ"];
  const lines = orders.map((o) => [
    o.code, o.stall.code, o.stall.name, o.buyer.name, o.buyer.email,
    o.items.map((i) => `${i.name} x${i.qty}`).join("; "), o.total, ORDER_STATUS_LABEL[o.status],
    vnTime(o.createdAt), vnTime(o.paidAt), o.note, o.cancelReason ?? "",
  ].map(csvCell).join(","));
  return "﻿" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}
```

- [ ] **Step 4: Chạy test**

Run: `npx vitest run server/orders/reports.test.ts`
Expected: PASS (5 test)

- [ ] **Step 5: Commit**

```bash
git add server/orders/reports.ts server/orders/reports.test.ts
git commit -m "Đơn hàng: lọc danh sách, doanh thu theo ngày giờ VN/sản phẩm/sạp, xuất CSV"
```

---

### Task 7: API và gắn vào server

**Files:** Tạo `server/api/handle.ts`, `server/api/orders.ts`, `server/api/orders.test.ts`. Sửa `server/auth.ts`, `server/api/admin.ts`, `server/index.ts`.

- [ ] **Step 1: Tạo `server/api/handle.ts` (chuyển từ `api/admin.ts`)**

```ts
import type { NextFunction, Request, Response } from "express";
import { ValidationError } from "../validate.ts";
import { ConflictError, NotFoundError } from "../admin/errors.ts";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Bọc handler: lỗi nghiệp vụ → 400/404/409, còn lại → apiFallbacks (500). */
export const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof ValidationError) res.status(400).json({ error: e.message });
    else if (e instanceof NotFoundError) res.status(404).json({ error: e.message });
    else if (e instanceof ConflictError) res.status(409).json({ error: e.message });
    else next(e);
  }
};
```

Trong `server/api/admin.ts`:
- Xoá `type Handler = …` và cả khối `const handle = …`.
- Đổi import đầu file thành:

```ts
import express, { type Application } from "express";
import type { AoiStatus } from "../../shared/admin.ts";
import { requireRole, type Auth, type AuthedRequest } from "../auth.ts";
import type { CatalogStore } from "../catalog.ts";
import type { Sql } from "../db/index.ts";
import { AOI_LIMITS, aoiSettings, updateAoiSettings } from "../aoiSettings.ts";
import { createStall, deleteStall, listStalls, updateStall } from "../admin/stalls.ts";
import { listUsers, updateUser } from "../admin/users.ts";
import { parseId, parseStallInput, parseUserPatch, parseUuid, ValidationError } from "../validate.ts";
import { handle } from "./handle.ts";
import { adminOrderRoutes } from "./orders.ts";
```

- Ngay trước dòng `app.use("/api/admin", r);`, thêm:

```ts
  adminOrderRoutes(r, d.sql);
```

- [ ] **Step 2: Thêm `requireStall` vào `server/auth.ts` (cuối file)**

```ts
/** Sau `auth.required`: chỉ cho qua khi người dùng đang là chủ một sạp. */
export function requireStall(req: Request, res: Response, next: NextFunction) {
  const u = (req as Partial<AuthedRequest>).user;
  if (!u?.stallId) { res.status(403).json({ error: "Bạn chưa có sạp" }); return; }
  next();
}
```

- [ ] **Step 3: Viết test API `server/api/orders.test.ts`**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { orderApiRoutes } from "./orders.ts";
import { adminApiRoutes } from "./admin.ts";
import { apiFallbacks } from "./public.ts";
import { Auth } from "../auth.ts";
import { CatalogStore, loadCatalog } from "../catalog.ts";
import { createTestDb, type TestDb } from "../test/db.ts";
import { createTestSigner, TEST_ISSUER } from "../test/jwt.ts";
import { ADMIN, BUYER, SELLER, SELLER2, seedMarket, type Market } from "../test/orders.ts";

type Who = "buyer" | "seller" | "seller2" | "admin";
let db: TestDb, server: Server, base = "", catalog: CatalogStore, m: Market;
const H = {} as Record<Who, Record<string, string>>;

beforeAll(async () => {
  db = await createTestDb();
  const signer = await createTestSigner();
  const auth = new Auth({ sql: db.sql, jwks: signer.jwks, issuer: TEST_ISSUER, adminEmails: new Set(["boss@x.vn"]) });
  catalog = new CatalogStore(() => loadCatalog(db.sql, ""));
  const app = express();
  adminApiRoutes(app, { auth, sql: db.sql, catalog, stats: async () => ({ online: 0, visibleAvg: 0 }) });
  orderApiRoutes(app, { auth, sql: db.sql });
  apiFallbacks(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const users: [Who, string, string][] = [
    ["buyer", BUYER, "mua@x.vn"], ["seller", SELLER, "ban@x.vn"], ["seller2", SELLER2, "ban2@x.vn"], ["admin", ADMIN, "boss@x.vn"],
  ];
  for (const [who, id, email] of users) {
    H[who] = { "Content-Type": "application/json", Authorization: "Bearer " + await signer.token(id, email) };
  }
});
afterAll(async () => { server.close(); catalog.stop(); await db.drop(); });
beforeEach(async () => { m = await seedMarket(db.sql); });

const call = (method: string, path: string, who?: Who, body?: unknown) =>
  fetch(base + path, { method, headers: who ? H[who] : {}, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (method: string, path: string, who?: Who, body?: unknown) => (await call(method, path, who, body)).json();
const buyTea = (qty = 1) => json("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty }] });

describe("quyền", () => {
  it("khách 401; user thường gọi /api/seller và /api/admin → 403", async () => {
    expect((await call("GET", "/api/orders")).status).toBe(401);
    expect((await call("GET", "/api/seller/orders", "buyer")).status).toBe(403);
    expect((await call("GET", "/api/admin/orders", "buyer")).status).toBe(403);
  });

  it("tồn kho công khai, không cache", async () => {
    const r = await call("GET", `/api/stalls/${m.stall1}/stock`);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect((await r.json()).stock).toEqual({ [m.tea]: 5, [m.bread]: 1 });
  });
});

describe("luồng mua hàng", () => {
  it("đặt → báo đã chuyển → người bán xác nhận → giao; số liệu và CSV", async () => {
    const r = await call("POST", "/api/orders", "buyer", { stallId: m.stall1, items: [{ productId: m.tea, qty: 2 }], note: "  ít đá " });
    expect(r.status).toBe(201);
    const o = await r.json();
    expect(o).toMatchObject({ status: "pending", total: 60000, note: "ít đá" });
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(3);
    expect((await json("GET", `/api/orders/${o.id}`, "buyer")).code).toBe(o.code);
    expect((await json("GET", "/api/orders", "buyer")).orders).toHaveLength(1);

    expect((await json("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe("claimed");
    expect((await json("GET", "/api/seller/orders", "seller")).orders.map((x: { id: number }) => x.id)).toEqual([o.id]);
    expect((await json("GET", "/api/seller/orders", "seller2")).orders).toEqual([]);
    expect((await call("POST", `/api/seller/orders/${o.id}/confirm`, "seller2")).status).toBe(404);
    expect((await json("POST", `/api/seller/orders/${o.id}/confirm`, "seller")).status).toBe("paid");
    expect((await json("POST", `/api/seller/orders/${o.id}/complete`, "seller")).status).toBe("completed");

    const s = await json("GET", "/api/seller/stats", "seller");
    expect(s.totals).toMatchObject({ revenue: 60000, orders: 1, itemsSold: 2, openOrders: 0 });
    const a = await json("GET", "/api/admin/stats", "admin");
    expect(a.byStall.find((x: { stallId: number }) => x.stallId === m.stall1)).toMatchObject({ revenue: 60000, itemsSold: 2 });

    const csv = await call("GET", "/api/admin/orders.csv?status=all", "admin");
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
    const bytes = new Uint8Array(await csv.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM (Response.text() sẽ bỏ BOM nên đọc byte)
    expect(new TextDecoder().decode(bytes)).toContain(o.code);
  });

  it("người mua huỷ được đơn của mình; người khác thì 404", async () => {
    const o = await buyTea();
    expect((await call("POST", `/api/orders/${o.id}/cancel`, "seller")).status).toBe(404);
    expect((await json("POST", `/api/orders/${o.id}/cancel`, "buyer")).status).toBe("cancelled");
    expect((await call("POST", `/api/orders/${o.id}/claim`, "buyer")).status).toBe(409);
  });

  it("huỷ phía người bán cần lý do; huỷ trả kho", async () => {
    const o = await buyTea(2);
    expect((await call("POST", `/api/seller/orders/${o.id}/reject`, "seller", {})).status).toBe(400);
    const r = await json("POST", `/api/seller/orders/${o.id}/reject`, "seller", { reason: "Không thấy tiền" });
    expect(r).toMatchObject({ status: "cancelled", cancelReason: "Không thấy tiền" });
    expect((await json("GET", `/api/stalls/${m.stall1}/stock`)).stock[m.tea]).toBe(5);
  });

  it("chủ sạp tự mua → 400; sạp chưa có tài khoản → 409; khai tài khoản xong thì mua được", async () => {
    expect((await call("POST", "/api/orders", "seller", { stallId: m.stall1, items: [{ productId: m.tea, qty: 1 }] })).status).toBe(400);
    const coffee = { stallId: m.stall2, items: [{ productId: m.coffee, qty: 1 }] };
    expect((await call("POST", "/api/orders", "buyer", coffee)).status).toBe(409);
    expect((await json("GET", "/api/seller/payment", "seller2")).payment).toBeNull();
    const p = await json("PUT", "/api/seller/payment", "seller2", { bank: "970422", account: "123456789", name: "trần thị hai" });
    expect(p.payment).toEqual({ bank: "970422", account: "123456789", name: "TRAN THI HAI" });
    expect((await call("POST", "/api/orders", "buyer", coffee)).status).toBe(201);
  });

  it("người bán sửa tồn kho sản phẩm của mình; sạp khác → 404; số âm → 400", async () => {
    expect(await json("PUT", `/api/seller/products/${m.tea}/stock`, "seller", { stock: 42 })).toEqual({ productId: m.tea, stock: 42 });
    expect((await call("PUT", `/api/seller/products/${m.tea}/stock`, "seller2", { stock: 1 })).status).toBe(404);
    expect((await call("PUT", `/api/seller/products/${m.tea}/stock`, "seller", { stock: -1 })).status).toBe(400);
  });

  it("admin lọc theo sạp, xác nhận thay người bán", async () => {
    const o = await buyTea();
    expect((await json("GET", `/api/admin/orders?stallId=${m.stall2}`, "admin")).orders).toEqual([]);
    expect((await json("GET", `/api/admin/orders?stallId=${m.stall1}`, "admin")).orders).toHaveLength(1);
    expect((await json("POST", `/api/admin/orders/${o.id}/confirm`, "admin")).status).toBe("paid");
    expect((await call("GET", "/api/admin/orders?status=xyz", "admin")).status).toBe(400);
  });
});
```

- [ ] **Step 4: Chạy test, xác nhận fail**

Run: `npx vitest run server/api/orders.test.ts`
Expected: FAIL. Không tìm thấy module `./orders.ts`.

- [ ] **Step 5: Tạo `server/api/orders.ts`**

```ts
import express, { type Application, type Request, type Router } from "express";
import { requireStall, type Auth, type AuthedRequest } from "../auth.ts";
import type { Sql } from "../db/index.ts";
import { parseId } from "../validate.ts";
import { vnToday } from "../../shared/orders.ts";
import { createOrder, getOrder, listBuyerOrders, transition, type Action, type Scope } from "../orders/orders.ts";
import { getPayment, setPayment, setStock, stallStock } from "../orders/payment.ts";
import { adminStats, listOrders, ordersCsv, sellerStats } from "../orders/reports.ts";
import {
  parseListQuery, parseOrderInput, parsePaymentInput, parseRange, parseReason, parseStock,
} from "../orders/validate.ts";
import { handle } from "./handle.ts";

export interface OrderDeps { auth: Auth; sql: Sql }

const userOf = (req: Request) => (req as AuthedRequest).user;
const idOf = (req: Request) => parseId(String(req.params.id));
const queryOf = (req: Request) => req.query as Record<string, unknown>;

/** confirm / reject / complete — dùng chung cho người bán (scope = sạp) và admin. */
function staffActions(r: Router, sql: Sql, scopeOf: (req: Request) => Scope) {
  const act = (action: Action) => handle(async (req, res) => {
    const reason = action === "reject" ? parseReason(req.body) : undefined;
    res.json(await transition(sql, scopeOf(req), idOf(req), action, { actorId: userOf(req).id, reason }));
  });
  r.post("/orders/:id/confirm", act("confirm"));
  r.post("/orders/:id/reject", act("reject"));
  r.post("/orders/:id/complete", act("complete"));
}

export function orderApiRoutes(app: Application, d: OrderDeps) {
  // Công khai: tồn kho để popup hiện "Còn N". Không cache vì đổi liên tục.
  app.get("/api/stalls/:id/stock", handle(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ stock: await stallStock(d.sql, idOf(req)) });
  }));

  // ---- Người mua ----
  const buyer = express.Router();
  buyer.use(d.auth.required, express.json({ limit: "16kb" }));
  const mine = (req: Request): Scope => ({ buyerId: userOf(req).id });
  buyer.post("/", handle(async (req, res) => {
    res.status(201).json(await createOrder(d.sql, userOf(req).id, parseOrderInput(req.body)));
  }));
  buyer.get("/", handle(async (req, res) => { res.json({ orders: await listBuyerOrders(d.sql, userOf(req).id) }); }));
  buyer.get("/:id", handle(async (req, res) => { res.json(await getOrder(d.sql, mine(req), idOf(req))); }));
  buyer.post("/:id/claim", handle(async (req, res) => {
    res.json(await transition(d.sql, mine(req), idOf(req), "claim", { actorId: userOf(req).id }));
  }));
  buyer.post("/:id/cancel", handle(async (req, res) => {
    res.json(await transition(d.sql, mine(req), idOf(req), "cancel", { actorId: userOf(req).id, reason: "Người mua huỷ" }));
  }));
  app.use("/api/orders", buyer);

  // ---- Người bán ----
  const seller = express.Router();
  seller.use(d.auth.required, requireStall, express.json({ limit: "16kb" }));
  const stallOf = (req: Request) => userOf(req).stallId!;
  seller.get("/orders", handle(async (req, res) => {
    res.json({ orders: await listOrders(d.sql, { ...parseListQuery(queryOf(req), false), stallId: stallOf(req) }) });
  }));
  staffActions(seller, d.sql, (req) => ({ stallId: stallOf(req) }));
  seller.get("/payment", handle(async (req, res) => { res.json({ payment: await getPayment(d.sql, stallOf(req)) }); }));
  seller.put("/payment", handle(async (req, res) => {
    res.json({ payment: await setPayment(d.sql, stallOf(req), parsePaymentInput(req.body)) });
  }));
  seller.put("/products/:id/stock", handle(async (req, res) => {
    res.json(await setStock(d.sql, stallOf(req), idOf(req), parseStock(req.body)));
  }));
  seller.get("/stats", handle(async (req, res) => { res.json(await sellerStats(d.sql, stallOf(req), parseRange(queryOf(req)))); }));
  app.use("/api/seller", seller);
}

/** Gắn vào router /api/admin (router đó đã có auth.required + requireRole("admin") + express.json). */
export function adminOrderRoutes(r: Router, sql: Sql) {
  r.get("/orders", handle(async (req, res) => { res.json({ orders: await listOrders(sql, parseListQuery(queryOf(req), true)) }); }));
  r.get("/orders.csv", handle(async (req, res) => {
    const orders = await listOrders(sql, { ...parseListQuery(queryOf(req), true), limit: 5000 });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="don-hang-${vnToday()}.csv"`);
    res.send(ordersCsv(orders));
  }));
  staffActions(r, sql, () => ({ admin: true }));
  r.get("/stats", handle(async (req, res) => { res.json(await adminStats(sql, parseRange(queryOf(req)))); }));
}
```

- [ ] **Step 6: Chạy test API (cả test admin cũ)**

Run: `npx vitest run server/api`
Expected: PASS. Gồm `orders.test.ts` (8 test), cùng `admin.test.ts` và `public.test.ts` vẫn xanh.

- [ ] **Step 7: Gắn vào `server/index.ts`**

Thêm import:

```ts
import { orderApiRoutes } from "./api/orders.ts";
import { expireOrders } from "./orders/orders.ts";
```

Thay khối `if (auth && sql) { adminApiRoutes(…) } else { … }` bằng:

```ts
    if (auth && sql) {
      adminApiRoutes(app, {
        auth, sql, catalog,
        stats: async () => ({ online: await ccu(), visibleAvg: roomStats.aoiVisibleAvg }),
      });
      orderApiRoutes(app, { auth, sql });
    } else {
      app.use(["/api/admin", "/api/orders", "/api/seller"], (_req, res) => {
        res.status(503).json({ error: "Cần DATABASE_URL và SUPABASE_URL" });
      });
    }
```

Thêm ngay sau dòng `console.log(\`[server] Chợ 3D đang chạy…\`)`:

```ts
// Đơn quá 15 phút chưa thanh toán → expired, trả kho. Chỉ chạy sau khi migration xong.
if (sql) {
  setInterval(() => {
    if (!migrated) return;
    expireOrders(sql)
      .then((n) => { if (n) console.log(`[orders] ${n} đơn quá hạn → expired, đã trả kho`); })
      .catch((e) => console.warn("[orders] Lỗi xử lý đơn hết hạn:", (e as Error).message));
  }, 60_000).unref();
}
```

- [ ] **Step 8: Chạy toàn bộ test, typecheck, rồi thử server thật**

Run: `npm test && npm run typecheck`
Expected: tất cả PASS, typecheck không lỗi

Run (nếu có `.env` với `DATABASE_URL`): `npm run server`, rồi ở terminal khác chạy `curl -s localhost:2567/api/orders`
Expected: `{"error":"Chưa đăng nhập"}`. Log server có dòng `Đã chạy migration: 005_orders.sql` ở lần chạy đầu.

- [ ] **Step 9: Commit**

```bash
git add server/api/handle.ts server/api/orders.ts server/api/orders.test.ts server/api/admin.ts server/auth.ts server/index.ts
git commit -m "API đơn hàng: người mua, người bán (đơn, tài khoản, kho, số liệu), admin (đơn, CSV, số liệu); job hết hạn"
```

---

### Task 8: Trang Admin — tab Đơn hàng và Doanh thu

**Files:** Tạo `client/src/orders/api.ts`, `client/src/orders/table.ts`, `client/src/orders/stats.ts`, `client/src/admin/orders.ts`, `client/src/admin/revenue.ts`. Sửa `client/src/admin/app.ts`, `client/src/admin/admin.css`.

- [ ] **Step 1: Tạo `client/src/orders/api.ts`**

```ts
import { api, ApiError } from "../api.ts";
import { accessToken } from "../auth.ts";
import {
  vnToday,
  type AdminStats, type OrderView, type PaymentInfo, type SellerStats, type StatsRange, type StatusFilter,
} from "../../../shared/orders.ts";

const post = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

function qs(o: object): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
}

// ---- Người mua ----
export const buyerApi = {
  create: (stallId: number, items: { productId: number; qty: number }[], note: string) =>
    post<OrderView>("/api/orders", { stallId, items, note }),
  list: async () => (await api<{ orders: OrderView[] }>("/api/orders")).orders,
  get: (id: number) => api<OrderView>(`/api/orders/${id}`),
  claim: (id: number) => post<OrderView>(`/api/orders/${id}/claim`),
  cancel: (id: number) => post<OrderView>(`/api/orders/${id}/cancel`),
};

export async function stallStock(stallId: number): Promise<Record<number, number>> {
  return (await api<{ stock: Record<number, number> }>(`/api/stalls/${stallId}/stock`, { auth: false })).stock;
}

// ---- Người bán / admin ----
export interface OrderQuery { status: StatusFilter; from?: string; to?: string; q?: string; stallId?: number }

export const staffApi = (base: "/api/seller" | "/api/admin") => ({
  orders: async (q: OrderQuery) => (await api<{ orders: OrderView[] }>(`${base}/orders?${qs(q)}`)).orders,
  confirm: (id: number) => post<OrderView>(`${base}/orders/${id}/confirm`),
  complete: (id: number) => post<OrderView>(`${base}/orders/${id}/complete`),
  reject: (id: number, reason: string) => post<OrderView>(`${base}/orders/${id}/reject`, { reason }),
});
export type StaffApi = ReturnType<typeof staffApi>;

export const sellerApi = {
  stats: (r: StatsRange) => api<SellerStats>(`/api/seller/stats?${qs(r)}`),
  payment: async () => (await api<{ payment: PaymentInfo | null }>("/api/seller/payment")).payment,
  setPayment: async (p: PaymentInfo | null) =>
    (await api<{ payment: PaymentInfo | null }>("/api/seller/payment", { method: "PUT", body: JSON.stringify(p ?? { bank: null }) })).payment,
  setStock: (productId: number, stock: number) =>
    api<{ productId: number; stock: number }>(`/api/seller/products/${productId}/stock`, { method: "PUT", body: JSON.stringify({ stock }) }),
};

export const adminStatsApi = (r: StatsRange) => api<AdminStats>(`/api/admin/stats?${qs(r)}`);

/** Tải CSV (cần header Authorization nên không dùng được thẻ <a href> trực tiếp). */
export async function downloadOrdersCsv(q: OrderQuery): Promise<void> {
  const token = await accessToken();
  const res = await fetch(`/api/admin/orders.csv?${qs(q)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `don-hang-${vnToday()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
```

- [ ] **Step 2: Tạo bảng đơn dùng chung `client/src/orders/table.ts`**

```ts
import { useState } from "preact/hooks";
import { errMsg, html } from "../admin/html.ts";
import { ORDER_STATUS_LABEL, formatVnd, formatVnTime, type OrderView } from "../../../shared/orders.ts";
import type { StaffApi } from "./api.ts";

const STALE_CLAIM_MS = 24 * 3600_000;
const isOpen = (o: OrderView) => o.status === "pending" || o.status === "claimed";

/** Bảng đơn cho người bán và admin, có nút Đã nhận tiền / Đã giao / Huỷ. */
export function OrderTable(p: { orders: OrderView[]; staff: StaffApi; showStall: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const run = async (o: OrderView, fn: () => Promise<unknown>) => {
    setBusy(o.id);
    setErr("");
    try { await fn(); p.onChanged(); } catch (e) { setErr(`${o.code}: ${errMsg(e)}`); } finally { setBusy(null); }
  };
  const confirmPaid = (o: OrderView) => {
    if (confirm(`Bạn đã thấy ${formatVnd(o.total)} với nội dung ${o.code} trong app ngân hàng?`)) void run(o, () => p.staff.confirm(o.id));
  };
  const reject = (o: OrderView) => {
    const ask = o.status === "paid"
      ? `Đơn ${o.code} ĐÃ THANH TOÁN. Chỉ huỷ khi bạn đã hoàn ${formatVnd(o.total)} cho người mua. Lý do:`
      : `Lý do huỷ đơn ${o.code}:`;
    const reason = prompt(ask)?.trim();
    if (reason) void run(o, () => p.staff.reject(o.id, reason));
  };

  if (!p.orders.length) return html`<p class="muted">Không có đơn nào.</p>`;
  return html`
    ${err && html`<p class="err">${err}</p>`}
    <table class="orders">
      <thead><tr>
        <th>Đơn</th>${p.showStall && html`<th>Sạp</th>`}<th>Người mua</th><th>Món</th><th>Tổng</th><th>Trạng thái</th><th></th>
      </tr></thead>
      <tbody>${p.orders.map((o) => {
        const stale = o.status === "claimed" && !!o.claimedAt && Date.now() - Date.parse(o.claimedAt) > STALE_CLAIM_MS;
        return html`<tr key=${o.id} class=${o.status === "claimed" ? (stale ? "claimed stale" : "claimed") : ""}>
          <td><b>${o.code}</b><br /><small class="muted">${formatVnTime(o.createdAt)}</small></td>
          ${p.showStall && html`<td>${o.stall.code}<br /><small class="muted">${o.stall.name}</small></td>`}
          <td>${o.buyer.name}<br /><small class="muted">${o.buyer.email}</small></td>
          <td>${o.items.map((i) => html`<div>${i.name} × ${i.qty}</div>`)}${o.note && html`<small class="muted">“${o.note}”</small>`}</td>
          <td>${formatVnd(o.total)}</td>
          <td>${ORDER_STATUS_LABEL[o.status]}${o.cancelReason && html`<br /><small class="muted">${o.cancelReason}</small>`}</td>
          <td class="act">
            ${isOpen(o) && html`<button class="primary" disabled=${busy === o.id} onClick=${() => confirmPaid(o)}>Đã nhận tiền</button>`}
            ${o.status === "paid" && html`<button class="primary" disabled=${busy === o.id} onClick=${() => { void run(o, () => p.staff.complete(o.id)); }}>Đã giao</button>`}
            ${(isOpen(o) || o.status === "paid") && html`<button class="danger" disabled=${busy === o.id} onClick=${() => reject(o)}>Huỷ</button>`}
          </td>
        </tr>`;
      })}</tbody>
    </table>`;
}
```

- [ ] **Step 3: Tạo các khối số liệu dùng chung `client/src/orders/stats.ts`**

```ts
import { html, val } from "../admin/html.ts";
import { addDays, formatVnd, vnToday, type DayStat, type StatsRange, type StatsTotals } from "../../../shared/orders.ts";

export const defaultRange = (): StatsRange => { const to = vnToday(); return { from: addDays(to, -29), to }; };

const PRESETS: [string, number][] = [["Hôm nay", 0], ["7 ngày", 6], ["30 ngày", 29]];

export function RangePicker(p: { range: StatsRange; onChange: (r: StatsRange) => void }) {
  const set = (patch: Partial<StatsRange>) => {
    const r = { ...p.range, ...patch };
    if (r.from && r.to && r.from <= r.to) p.onChange(r);
  };
  return html`<div class="bar wrap">
    ${PRESETS.map(([label, back]) => html`<button type="button" onClick=${() => { const to = vnToday(); p.onChange({ from: addDays(to, -back), to }); }}>${label}</button>`)}
    <input type="date" aria-label="Từ ngày" value=${p.range.from} max=${p.range.to} onChange=${(e: Event) => set({ from: val(e) })} />
    <span>→</span>
    <input type="date" aria-label="Đến ngày" value=${p.range.to} min=${p.range.from} onChange=${(e: Event) => set({ to: val(e) })} />
  </div>`;
}

export function TotalsCards(p: { t: StatsTotals }) {
  return html`<div class="cards">
    <div><small class="muted">Doanh thu</small><b>${formatVnd(p.t.revenue)}</b></div>
    <div><small class="muted">Đơn đã thanh toán</small><b>${p.t.orders}</b></div>
    <div><small class="muted">Sản phẩm đã bán</small><b>${p.t.itemsSold}</b></div>
    <div><small class="muted">Đang chờ (hiện tại)</small><b>${p.t.openOrders} đơn</b><small class="muted">${formatVnd(p.t.openAmount)}</small></div>
  </div>`;
}

/** Biểu đồ cột doanh thu theo ngày; ngày không có đơn vẫn có cột xám. */
export function DayBars(p: { days: DayStat[]; range: StatsRange }) {
  const by = new Map(p.days.map((d) => [d.day, d]));
  const all: DayStat[] = [];
  for (let d = p.range.from; d <= p.range.to; d = addDays(d, 1)) all.push(by.get(d) ?? { day: d, revenue: 0, orders: 0 });
  const max = Math.max(1, ...all.map((d) => d.revenue));
  return html`<div class="bars" role="img" aria-label="Doanh thu theo ngày">
    ${all.map((d) => html`<span
      class=${d.revenue ? "" : "zero"}
      style=${`height:${Math.max(2, (d.revenue / max) * 100)}%`}
      title=${`${d.day}: ${formatVnd(d.revenue)} · ${d.orders} đơn`}></span>`)}
  </div>`;
}
```

- [ ] **Step 4: Tạo tab Đơn hàng của admin `client/src/admin/orders.ts`**

```ts
import { useEffect, useMemo, useState } from "preact/hooks";
import { errMsg, html, val } from "./html.ts";
import { api } from "../api.ts";
import { downloadOrdersCsv, staffApi, type OrderQuery } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { AdminStall } from "../../../shared/admin.ts";
import type { OrderView, StatusFilter } from "../../../shared/orders.ts";

export const ORDER_FILTERS: [StatusFilter, string][] = [
  ["open", "Đang mở"], ["paid", "Đã thanh toán"], ["completed", "Đã giao"], ["closed", "Đã huỷ / hết hạn"], ["all", "Tất cả"],
];

export function OrdersTab() {
  const staff = useMemo(() => staffApi("/api/admin"), []);
  const [q, setQ] = useState<OrderQuery>({ status: "open" });
  const [text, setText] = useState("");
  const [stalls, setStalls] = useState<AdminStall[]>([]);
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [err, setErr] = useState("");

  const load = async () => {
    try { setOrders(await staff.orders(q)); setErr(""); } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { void load(); }, [q]);
  useEffect(() => {
    api<{ stalls: AdminStall[] }>("/api/admin/stalls").then((r) => setStalls(r.stalls), () => {});
  }, []);
  const set = (patch: Partial<OrderQuery>) => setQ({ ...q, ...patch });

  return html`
    <form class="bar wrap" onSubmit=${(e: Event) => { e.preventDefault(); set({ q: text.trim() || undefined }); }}>
      <select aria-label="Trạng thái" value=${q.status} onChange=${(e: Event) => set({ status: val(e) as StatusFilter })}>
        ${ORDER_FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      <select aria-label="Sạp" value=${q.stallId ?? ""} onChange=${(e: Event) => set({ stallId: val(e) ? Number(val(e)) : undefined })}>
        <option value="">Mọi sạp</option>
        ${stalls.map((s) => html`<option value=${s.id}>${s.code} · ${s.name}</option>`)}
      </select>
      <input type="date" aria-label="Đặt từ ngày" value=${q.from ?? ""} onChange=${(e: Event) => set({ from: val(e) || undefined })} />
      <input type="date" aria-label="Đặt đến ngày" value=${q.to ?? ""} onChange=${(e: Event) => set({ to: val(e) || undefined })} />
      <input placeholder="Mã đơn, email, tên" value=${text} onInput=${(e: Event) => setText(val(e))} />
      <button>Tìm</button>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
      <button type="button" onClick=${() => { downloadOrdersCsv(q).catch((e) => setErr(errMsg(e))); }}>Xuất CSV</button>
    </form>
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${true} onChanged=${() => { void load(); }} />`}
    ${orders?.length === 200 && html`<p class="muted"><small>Hiện 200 đơn — lọc hẹp hơn hoặc xuất CSV để xem hết.</small></p>`}
    <p class="muted"><small>Đơn "Chờ người bán xác nhận" quá 24 giờ được tô đỏ.</small></p>`;
}
```

- [ ] **Step 5: Tạo tab Doanh thu của admin `client/src/admin/revenue.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html } from "./html.ts";
import { adminStatsApi } from "../orders/api.ts";
import { DayBars, RangePicker, TotalsCards, defaultRange } from "../orders/stats.ts";
import { formatVnd, type AdminStats } from "../../../shared/orders.ts";

export function RevenueTab() {
  const [range, setRange] = useState(defaultRange);
  const [s, setS] = useState<AdminStats | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true; // bỏ kết quả về muộn của khoảng ngày cũ
    setS(null);
    adminStatsApi(range).then((r) => { if (live) { setS(r); setErr(""); } }, (e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [range.from, range.to]);

  return html`
    <${RangePicker} range=${range} onChange=${setRange} />
    ${err && html`<p class="err">${err}</p>`}
    ${!s ? html`<p class="muted">Đang tải…</p>` : html`
      <${TotalsCards} t=${s.totals} />
      <${DayBars} days=${s.byDay} range=${s.range} />
      <table>
        <thead><tr><th>Sạp</th><th>Doanh thu</th><th>Đơn</th><th>Đã bán</th><th>Đang chờ</th></tr></thead>
        <tbody>${s.byStall.map((r) => html`<tr key=${r.stallId}>
          <td>${r.code} · ${r.name}</td><td>${formatVnd(r.revenue)}</td><td>${r.orders}</td><td>${r.itemsSold}</td><td>${r.openOrders}</td>
        </tr>`)}</tbody>
      </table>`}`;
}
```

- [ ] **Step 6: Thêm tab vào `client/src/admin/app.ts`**

Thêm import:

```ts
import { OrdersTab } from "./orders.ts";
import { RevenueTab } from "./revenue.ts";
```

Đổi `Tab` và `TABS`:

```ts
type Tab = "stalls" | "orders" | "revenue" | "users" | "settings";
const TABS: [Tab, string][] = [
  ["stalls", "Sạp"], ["orders", "Đơn hàng"], ["revenue", "Doanh thu"], ["users", "Người dùng"], ["settings", "Cài đặt"],
];
```

Thay khối `<main>…</main>` cuối hàm `App` bằng `<main>${view(tab, me.id)}</main>`, rồi thêm hàm sau cuối file:

```ts
function view(tab: Tab, meId: string) {
  switch (tab) {
    case "stalls": return html`<${StallsTab} />`;
    case "orders": return html`<${OrdersTab} />`;
    case "revenue": return html`<${RevenueTab} />`;
    case "users": return html`<${UsersTab} meId=${meId} />`;
    case "settings": return html`<${SettingsTab} />`;
  }
}
```

- [ ] **Step 7: Thêm CSS vào cuối `client/src/admin/admin.css`**

```css
.bar.wrap { flex-wrap: wrap; }
.bar select, .bar input[type=date] { width: auto; }
tr.claimed td { background: #fff7e0; }
tr.claimed.stale td { background: #fde8e6; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin: 12px 0; }
.cards > div { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; }
.cards b { display: block; font-size: 20px; }
.bars { display: flex; align-items: flex-end; gap: 2px; height: 120px; padding: 8px; margin-bottom: 16px;
  background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
.bars span { flex: 1; min-width: 2px; background: var(--accent); border-radius: 2px 2px 0 0; }
.bars span.zero { background: var(--line); }
input.stock { width: 90px; }
```

- [ ] **Step 8: Typecheck, build, kiểm tra trên trình duyệt**

Run: `npm run typecheck && npm run build`
Expected: không lỗi

Chạy thủ công: `npm run dev`, đăng nhập bằng email admin, mở `http://localhost:5173/admin/`.
- Tab **Đơn hàng**: chưa có đơn thì hiện "Không có đơn nào"; các bộ lọc không gây lỗi console.
- Tab **Doanh thu**: các ô tổng đều 0, biểu đồ toàn cột xám, bảng liệt kê các sạp.

- [ ] **Step 9: Commit**

```bash
git add client/src/orders client/src/admin/orders.ts client/src/admin/revenue.ts client/src/admin/app.ts client/src/admin/admin.css
git commit -m "Admin: tab Đơn hàng (lọc, xác nhận, huỷ, CSV) và Doanh thu (theo ngày, theo sạp)"
```

---

### Task 9: Mua hàng trong chợ — giỏ hàng, màn hình QR, đơn của tôi

**Files:** Tạo `client/src/uiLock.ts`, `client/src/modal.ts`, `client/src/cart.ts`, `client/src/cart.test.ts`, `client/src/checkout.ts`, `client/src/payment.ts`, `client/src/myOrders.ts`, `client/src/buyButton.ts`. Sửa `client/index.html`, `client/src/main.ts`, `client/src/style.css`, `package.json`.

- [ ] **Step 1: Cài `qrcode`**

Run: `npm install qrcode && npm install -D @types/qrcode`
Expected: `package.json` có `qrcode` trong `dependencies` và `@types/qrcode` trong `devDependencies`.

- [ ] **Step 2: Viết test giỏ hàng `client/src/cart.test.ts`**

```ts
import { beforeEach, expect, it } from "vitest";
import { addToCart, cartCount, clearCart, getCart, onCartChange, replaceCart, setQty } from "./cart.ts";

const A = { id: 1, name: "Sạp A" };
const B = { id: 2, name: "Sạp B" };
const tea = { id: 10, name: "Trà", price: 30000 };
const cake = { id: 11, name: "Bánh", price: 20000 };

beforeEach(() => clearCart());

it("gộp số lượng cùng món, đếm tổng", () => {
  addToCart(A, tea); addToCart(A, tea); addToCart(A, cake);
  expect(cartCount()).toBe(3);
  expect(getCart()).toMatchObject({ stallId: 1, stallName: "Sạp A", items: [{ productId: 10, qty: 2 }, { productId: 11, qty: 1 }] });
});

it("món của sạp khác → other-stall; replaceCart đổi sang sạp mới", () => {
  addToCart(A, tea);
  expect(addToCart(B, cake)).toBe("other-stall");
  expect(getCart()!.stallId).toBe(1);
  replaceCart(B, cake);
  expect(getCart()).toMatchObject({ stallId: 2, items: [{ productId: 11, qty: 1 }] });
});

it("setQty 0 xoá món; hết món thì giỏ rỗng; báo thay đổi", () => {
  let n = 0;
  const off = onCartChange(() => n++);
  addToCart(A, tea);
  setQty(10, 5);
  expect(getCart()!.items[0].qty).toBe(5);
  setQty(10, 0);
  expect(getCart()).toBeNull();
  expect(n).toBe(3);
  off();
});

it("không quá 99 mỗi món", () => {
  addToCart(A, tea);
  setQty(10, 500);
  expect(getCart()!.items[0].qty).toBe(99);
});
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `npx vitest run client/src/cart.test.ts`
Expected: FAIL. Không tìm thấy module `./cart.ts`.

- [ ] **Step 4: Tạo `client/src/cart.ts`**

```ts
import { MAX_QTY } from "../../shared/orders.ts";

export interface CartItem { productId: number; name: string; price: number; qty: number }
/** Giỏ chỉ chứa hàng của một sạp (mỗi sạp một tài khoản nhận tiền). */
export interface Cart { stallId: number; stallName: string; items: CartItem[] }
type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

// sessionStorage: giữ giỏ qua lần chuyển hướng đăng nhập Google, mất khi đóng tab.
const KEY = "cho3d.cart";
const listeners = new Set<() => void>();

function load(): Cart | null {
  try { const s = sessionStorage.getItem(KEY); return s ? (JSON.parse(s) as Cart) : null; } catch { return null; }
}
let cart: Cart | null = load();

function changed() {
  try {
    if (cart) sessionStorage.setItem(KEY, JSON.stringify(cart));
    else sessionStorage.removeItem(KEY);
  } catch { /* bỏ qua: chế độ riêng tư hoặc môi trường test */ }
  for (const fn of listeners) fn();
}

export const getCart = (): Cart | null => cart;
export const cartCount = (): number => cart?.items.reduce((s, i) => s + i.qty, 0) ?? 0;

export function addToCart(stall: StallRef, p: ProductRef): "added" | "other-stall" {
  if (cart && cart.stallId !== stall.id) return "other-stall";
  if (!cart) cart = { stallId: stall.id, stallName: stall.name, items: [] };
  const it = cart.items.find((i) => i.productId === p.id);
  if (it) it.qty = Math.min(MAX_QTY, it.qty + 1);
  else cart.items.push({ productId: p.id, name: p.name, price: p.price, qty: 1 });
  changed();
  return "added";
}

/** Bỏ giỏ cũ (của sạp khác) rồi thêm món này. */
export function replaceCart(stall: StallRef, p: ProductRef) {
  cart = null;
  addToCart(stall, p);
}

export function setQty(productId: number, qty: number) {
  if (!cart) return;
  cart.items = qty <= 0
    ? cart.items.filter((i) => i.productId !== productId)
    : cart.items.map((i) => (i.productId === productId ? { ...i, qty: Math.min(MAX_QTY, qty) } : i));
  if (!cart.items.length) cart = null;
  changed();
}

export function clearCart() {
  cart = null;
  changed();
}

export function onCartChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
```

- [ ] **Step 5: Chạy test giỏ hàng**

Run: `npx vitest run client/src/cart.test.ts`
Expected: PASS (4 test)

- [ ] **Step 6: Tạo `client/src/uiLock.ts`**

```ts
/** Đếm số lớp UI đang mở (modal, popup). Còn ít nhất một lớp thì chợ không nhận phím di chuyển. */
let count = 0;
const listeners = new Set<(locked: boolean) => void>();

/** Khóa; trả về hàm mở khóa (gọi nhiều lần cũng chỉ mở một lần). */
export function lockUi(): () => void {
  if (++count === 1) for (const fn of listeners) fn(true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--count === 0) for (const fn of listeners) fn(false);
  };
}

export const uiLocked = () => count > 0;

export function onUiLockChange(fn: (locked: boolean) => void) { listeners.add(fn); }
```

- [ ] **Step 7: Tạo `client/src/modal.ts`**

```ts
import { lockUi } from "./uiLock.ts";

type Child = Node | string | null | undefined | false;

/** Tạo phần tử DOM. Chữ được thêm bằng text node, không có innerHTML nên an toàn với dữ liệu người dùng. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Record<string, unknown> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface Modal {
  body: HTMLElement;
  close: () => void;
  /** Đăng ký việc dọn dẹp khi modal đóng (dừng timer, bỏ listener…) */
  onClose: (fn: () => void) => void;
}

let current: Modal | null = null;

/** Mở modal (đóng modal đang mở nếu có). Đóng bằng Esc, click nền hoặc nút ×. Khóa phím di chuyển khi đang mở. */
export function openModal(title: string): Modal {
  current?.close();
  const unlock = lockUi();
  const closers: (() => void)[] = [];
  const body = h("div", { class: "modal-body" });
  const x = h("button", { type: "button", class: "modal-x", "aria-label": "Đóng" }, "×");
  const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "modal-head" }, h("h2", {}, title), x), body);
  const back = h("div", { class: "modal-back" }, box);
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") m.close(); };
  const m: Modal = {
    body,
    close: () => {
      if (current !== m) return;
      current = null;
      back.remove();
      removeEventListener("keydown", onKey);
      unlock();
      for (const fn of closers) fn();
    },
    onClose: (fn) => { closers.push(fn); },
  };
  x.addEventListener("click", () => m.close());
  back.addEventListener("click", (e) => { if (e.target === back) m.close(); });
  addEventListener("keydown", onKey);
  document.body.append(back);
  current = m;
  x.focus();
  return m;
}
```

- [ ] **Step 8: Tạo màn hình QR `client/src/payment.ts`**

```ts
import { toCanvas } from "qrcode";
import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { vietQrPayload } from "../../shared/vietqr.ts";
import { bankName, formatVnd, type OrderStatus, type OrderView } from "../../shared/orders.ts";

const POLL_MS = 5000;
const OPEN: OrderStatus[] = ["pending", "claimed"];

const statusText = (o: OrderView): string => ({
  pending: "Quét mã bằng app ngân hàng để chuyển khoản. Chuyển xong nhớ bấm “Tôi đã chuyển khoản”.",
  claimed: "Đang chờ người bán xác nhận đã nhận tiền…",
  paid: "Đã thanh toán ✓ Người bán sẽ giao hàng cho bạn.",
  completed: "Đã giao ✓ Cảm ơn bạn!",
  cancelled: `Đơn đã huỷ${o.cancelReason ? `: ${o.cancelReason}` : ""}.`,
  expired: "Đơn đã hết hạn giữ hàng. Nếu bạn đã lỡ chuyển tiền, hãy liên hệ người bán để được hoàn tiền.",
})[o.status];

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function copyBtn(value: string) {
  const b = h("button", { type: "button", class: "copy" }, "Sao chép");
  b.addEventListener("click", () => {
    navigator.clipboard.writeText(value).then(() => {
      b.textContent = "Đã chép";
      setTimeout(() => { b.textContent = "Sao chép"; }, 1500);
    }, () => {});
  });
  return b;
}

/** Màn hình thanh toán / trạng thái của một đơn. Hỏi lại server mỗi 5 giây khi đơn còn mở. */
export function openPayment(initial: OrderView) {
  let order = initial;
  const m = openModal(`Đơn ${order.code} · ${order.stall.name}`);

  const status = h("p", { class: "pay-status" });
  const countdown = h("p", { class: "pay-countdown" });
  const net = h("p", { class: "err" });
  const actions = h("div", { class: "pay-actions" });
  const canvas = h("canvas", { class: "qr", "aria-label": "Mã VietQR chuyển khoản" });
  const p = order.payment;
  const qrBox = h("div", { class: "pay-qr" },
    canvas,
    h("div", { class: "pay-rows" },
      h("div", { class: "pay-row" }, h("span", {}, "Ngân hàng"), h("b", {}, bankName(p.bank))),
      h("div", { class: "pay-row" }, h("span", {}, "Số tài khoản"), h("b", {}, p.account), copyBtn(p.account)),
      h("div", { class: "pay-row" }, h("span", {}, "Chủ tài khoản"), h("b", {}, p.name)),
      h("div", { class: "pay-row" }, h("span", {}, "Số tiền"), h("b", {}, formatVnd(order.total)), copyBtn(String(order.total))),
      h("div", { class: "pay-row" }, h("span", {}, "Nội dung"), h("b", {}, order.code), copyBtn(order.code)),
    ));
  const items = h("div", { class: "pay-items" },
    ...order.items.map((i) => h("div", {}, `${i.name} × ${i.qty}`, h("span", {}, formatVnd(i.price * i.qty)))),
    h("div", { class: "pay-total" }, "Tổng", h("b", {}, formatVnd(order.total))));
  m.body.append(status, qrBox, countdown, items, net, actions);

  void toCanvas(canvas, vietQrPayload({ bin: p.bank, account: p.account, amount: order.total, content: order.code }),
    { width: 240, margin: 2, errorCorrectionLevel: "M" });

  let tick: ReturnType<typeof setInterval> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  const stop = () => { clearInterval(tick); clearInterval(poll); };
  m.onClose(stop);

  const act = async (fn: () => Promise<OrderView>) => {
    for (const b of actions.querySelectorAll("button")) b.disabled = true;
    try { order = await fn(); net.textContent = ""; } catch (e) { net.textContent = errMsg(e); }
    update();
  };

  function update() {
    const expired = order.status === "pending" && Date.parse(order.expiresAt) <= Date.now();
    status.textContent = expired ? statusText({ ...order, status: "expired" }) : statusText(order);
    status.className = "pay-status " + (expired ? "expired" : order.status);
    qrBox.hidden = order.status !== "pending" || expired;
    countdown.textContent = order.status === "pending" && !expired
      ? `Giữ hàng còn ${mmss(Date.parse(order.expiresAt) - Date.now())}` : "";
    const close = h("button", { type: "button", onclick: () => m.close() }, "Đóng");
    if (order.status === "pending" && !expired) {
      actions.replaceChildren(
        h("button", { type: "button", class: "primary", onclick: () => act(() => buyerApi.claim(order.id)) }, "Tôi đã chuyển khoản"),
        h("button", { type: "button", class: "danger", onclick: () => { if (confirm("Huỷ đơn này?")) void act(() => buyerApi.cancel(order.id)); } }, "Huỷ đơn"),
      );
    } else {
      actions.replaceChildren(close);
    }
    if (!OPEN.includes(order.status)) stop();
  }

  update();
  if (OPEN.includes(order.status)) {
    tick = setInterval(update, 1000);
    poll = setInterval(async () => {
      try { order = await buyerApi.get(order.id); net.textContent = ""; }
      catch { net.textContent = "Mất kết nối, đang thử lại…"; }
      update();
    }, POLL_MS);
  }
}
```

- [ ] **Step 9: Tạo giỏ hàng / đặt hàng `client/src/checkout.ts`**

```ts
import { errMsg, h, openModal } from "./modal.ts";
import { clearCart, getCart, onCartChange, setQty } from "./cart.ts";
import { buyerApi, stallStock } from "./orders/api.ts";
import { accessToken, signInWithGoogle } from "./auth.ts";
import { openPayment } from "./payment.ts";
import { formatVnd, MAX_QTY, NOTE_MAX } from "../../shared/orders.ts";

/** Modal giỏ hàng: sửa số lượng, ghi chú, đặt hàng → màn hình QR. */
export function openCheckout() {
  const first = getCart();
  if (!first) return;
  const m = openModal(`Giỏ hàng · ${first.stallName}`);
  let stock: Record<number, number> = {};

  const list = h("div", { class: "co-list" });
  const note = h("textarea", { maxLength: NOTE_MAX, rows: 2, placeholder: "Ghi chú cho người bán (không bắt buộc)" });
  const total = h("b");
  const err = h("p", { class: "err" });
  const submit = h("button", { type: "button", class: "primary" });
  m.body.append(list, h("label", { class: "co-note" }, "Ghi chú", note), h("div", { class: "co-total" }, "Tổng tạm tính: ", total),
    err, h("div", { class: "pay-actions" }, submit));

  const render = () => {
    const c = getCart();
    if (!c) { m.close(); return; }
    list.replaceChildren(...c.items.map((it) => {
      const left = stock[it.productId];
      const hint = left === undefined ? "" : left === 0 ? " · Hết hàng" : ` · Còn ${left}`;
      return h("div", { class: "co-row" + (left !== undefined && it.qty > left ? " over" : "") },
        h("span", { class: "co-name" }, it.name, h("small", {}, formatVnd(it.price) + hint)),
        h("button", { type: "button", "aria-label": `Bớt ${it.name}`, onclick: () => setQty(it.productId, it.qty - 1) }, "−"),
        h("span", { class: "co-qty" }, String(it.qty)),
        h("button", {
          type: "button", "aria-label": `Thêm ${it.name}`,
          disabled: it.qty >= Math.min(MAX_QTY, left ?? MAX_QTY),
          onclick: () => setQty(it.productId, it.qty + 1),
        }, "+"));
    }));
    total.textContent = formatVnd(c.items.reduce((s, i) => s + i.price * i.qty, 0));
  };

  const place = async () => {
    const c = getCart();
    if (!c) return;
    submit.disabled = true;
    err.textContent = "";
    try {
      const order = await buyerApi.create(c.stallId, c.items.map((i) => ({ productId: i.productId, qty: i.qty })), note.value);
      clearCart();      // giỏ rỗng → modal giỏ tự đóng
      openPayment(order);
    } catch (e) {
      err.textContent = errMsg(e);
      stock = await stallStock(c.stallId).catch(() => stock);
      render();
    } finally {
      submit.disabled = false;
    }
  };

  void accessToken().then((t) => {
    submit.textContent = t ? "Đặt hàng & lấy mã QR" : "Đăng nhập Google để mua";
    submit.onclick = t ? () => { void place(); } : () => { void signInWithGoogle(); };
  });
  m.onClose(onCartChange(render));
  render();
  void stallStock(first.stallId).then((s) => { stock = s; render(); }, () => {});
}
```

- [ ] **Step 10: Tạo `client/src/myOrders.ts`**

```ts
import { errMsg, h, openModal } from "./modal.ts";
import { buyerApi } from "./orders/api.ts";
import { openPayment } from "./payment.ts";
import { ORDER_STATUS_LABEL, formatVnd, formatVnTime } from "../../shared/orders.ts";

export async function openMyOrders() {
  const m = openModal("Đơn của tôi");
  const box = h("div", { class: "my-orders" }, h("p", { class: "muted" }, "Đang tải…"));
  m.body.append(box);
  try {
    const orders = await buyerApi.list();
    if (!orders.length) { box.replaceChildren(h("p", { class: "muted" }, "Bạn chưa có đơn nào.")); return; }
    box.replaceChildren(...orders.map((o) => h("button", { type: "button", class: "my-order " + o.status, onclick: () => openPayment(o) },
      h("b", {}, o.code),
      h("span", {}, `${o.stall.code} · ${o.stall.name}`),
      h("span", {}, formatVnd(o.total)),
      h("small", {}, `${ORDER_STATUS_LABEL[o.status]} · ${formatVnTime(o.createdAt)}`))));
  } catch (e) {
    box.replaceChildren(h("p", { class: "err" }, errMsg(e)));
  }
}
```

- [ ] **Step 11: Tạo nút mua cho popup sản phẩm `client/src/buyButton.ts`**

```ts
import { h } from "./modal.ts";
import { addToCart, getCart, replaceCart } from "./cart.ts";
import { openCheckout } from "./checkout.ts";
import { stallStock } from "./orders/api.ts";

// Cache tồn kho 10 giây mỗi sạp: lật qua lại các sản phẩm không gọi API liên tục.
const cache = new Map<number, { at: number; stock: Promise<Record<number, number>> }>();
function stockOf(stallId: number) {
  const c = cache.get(stallId);
  if (c && Date.now() - c.at < 10_000) return c.stock;
  const stock = stallStock(stallId).catch(() => ({} as Record<number, number>));
  cache.set(stallId, { at: Date.now(), stock });
  return stock;
}

type StallRef = { id: number; name: string };
type ProductRef = { id: number; name: string; price: number };

/** "Còn N" + Thêm vào giỏ + Mua ngay. Popup sản phẩm (bước 4) gắn phần tử này thay cho nút "Sắp có". */
export function buyButton(stall: StallRef, product: ProductRef): HTMLElement {
  const info = h("small", { class: "buy-stock" }, "…");
  const add = h("button", { type: "button", disabled: true }, "Thêm vào giỏ");
  const now = h("button", { type: "button", class: "primary", disabled: true }, "Mua ngay");

  const put = (): boolean => {
    if (addToCart(stall, product) === "added") return true;
    const c = getCart();
    if (!confirm(`Giỏ đang có hàng của sạp "${c?.stallName}". Bỏ giỏ cũ để mua ở sạp này?`)) return false;
    replaceCart(stall, product);
    return true;
  };
  add.addEventListener("click", () => {
    if (!put()) return;
    add.textContent = "Đã thêm ✓";
    setTimeout(() => { add.textContent = "Thêm vào giỏ"; }, 1200);
  });
  now.addEventListener("click", () => { if (put()) openCheckout(); });

  void stockOf(stall.id).then((s) => {
    const left = s[product.id];
    if (left === undefined) { info.textContent = ""; add.disabled = now.disabled = false; return; } // lỗi mạng: server vẫn kiểm tra
    info.textContent = left > 0 ? `Còn ${left}` : "Hết hàng";
    add.disabled = now.disabled = left <= 0;
  });
  return h("div", { class: "buy" }, info, add, now);
}
```

- [ ] **Step 12: Thêm nút vào HUD `client/index.html`**

Trong `<div class="top-right">`, thêm nút giỏ **trước** `loginBtn`:

```html
      <button type="button" class="outfit-btn hidden" id="cartBtn">Giỏ (0)</button>
```

Trong `<span class="user-box hidden" id="userBox">`, thêm nút này ngay sau `<button type="button" class="user-name" id="userName" …></button>`:

```html
        <button type="button" class="outfit-btn" id="ordersBtn">Đơn của tôi</button>
```

- [ ] **Step 13: Nối vào `client/src/main.ts`**

Thêm import cạnh các import hiện có:

```ts
import { onUiLockChange, uiLocked } from "./uiLock.ts";
import { addToCart, cartCount, onCartChange } from "./cart.ts";
import { openCheckout } from "./checkout.ts";
import { openMyOrders } from "./myOrders.ts";
```

Ở cuối khối `// ---------- Đăng nhập ----------` — ngay sau listener `$("userName").addEventListener("click", …)` và trước dòng `// ---------- Thẻ "Vào chợ" ----------` — thêm:

```ts
// ---------- Mua hàng ----------
const renderCartBtn = () => {
  const n = cartCount();
  $("cartBtn").textContent = `Giỏ (${n})`;
  $("cartBtn").classList.toggle("hidden", n === 0);
};
onCartChange(renderCartBtn);
renderCartBtn();
$("cartBtn").addEventListener("click", () => openCheckout());
$("ordersBtn").addEventListener("click", () => { void openMyOrders(); });
// Thử mua trước khi có popup sản phẩm (bước 4): cho3d.addToCart({id, name}, {id, name, price}) trong console.
if (import.meta.env.DEV) (window as unknown as { cho3d: unknown }).cho3d = { addToCart, openCheckout };
```

Trong khối `// ---------- Điều khiển ----------`, đổi điều kiện đầu của listener `keydown`:

```ts
  if (isTyping() || customizing || uiLocked()) return;
```

và thêm ngay sau `addEventListener("blur", () => keys.clear());`:

```ts
onUiLockChange((locked) => { if (locked) keys.clear(); }); // mở modal giữa lúc đang giữ phím → dừng đi
```

- [ ] **Step 14: Thêm CSS vào cuối `client/src/style.css`**

```css
/* ---- Modal mua hàng ---- */
.modal-back { position: fixed; inset: 0; z-index: 20; background: rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: center; padding: 16px; }
.modal { width: min(440px, 100%); max-height: calc(100% - 32px); display: flex; flex-direction: column; background: #1b1d22; border: 1px solid var(--panel-line); border-radius: 14px; overflow: hidden; }
.modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 16px 8px; }
.modal-head h2 { margin: 0; font-size: 16px; }
.modal-x { background: none; border: 0; color: var(--muted); font-size: 24px; line-height: 1; cursor: pointer; }
.modal-body { overflow-y: auto; padding: 4px 16px 16px; font-size: 14px; }
.modal-body button { font: inherit; padding: 8px 12px; border-radius: 9px; border: 1px solid var(--panel-line); background: rgba(255, 255, 255, 0.08); color: var(--text); cursor: pointer; }
.modal-body button:disabled { opacity: 0.45; cursor: default; }
.modal-body button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
.modal-body button.danger { color: var(--bad); }
.modal-body .err { color: var(--bad); min-height: 1em; margin: 6px 0; }
.modal-body .muted { color: var(--muted); }
.modal-body textarea { width: 100%; margin-top: 4px; padding: 8px; border-radius: 9px; border: 1px solid var(--panel-line); background: rgba(255, 255, 255, 0.06); color: var(--text); font: inherit; resize: vertical; }
.co-row { display: grid; grid-template-columns: 1fr auto 2.2em auto; align-items: center; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--panel-line); }
.co-row.over .co-name small { color: var(--bad); }
.co-name small { display: block; color: var(--muted); }
.co-qty { text-align: center; font-weight: 600; }
.co-note { display: block; margin: 12px 0 4px; color: var(--muted); }
.co-total { margin: 8px 0; text-align: right; }
.pay-actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; margin-top: 8px; }
.pay-status { margin: 4px 0 10px; }
.pay-status.paid, .pay-status.completed { color: var(--ok); font-weight: 600; }
.pay-status.cancelled, .pay-status.expired { color: var(--bad); }
.pay-status.claimed { color: var(--warn); }
.pay-qr { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.pay-qr[hidden] { display: none; }
.pay-qr canvas { border-radius: 10px; background: #fff; }
.pay-rows { width: 100%; }
.pay-row { display: grid; grid-template-columns: 7.5em 1fr auto; align-items: center; gap: 8px; padding: 5px 0; }
.pay-row span { color: var(--muted); }
.pay-row b { word-break: break-all; }
.pay-row .copy { padding: 4px 8px; font-size: 12px; }
.pay-countdown { text-align: center; color: var(--warn); margin: 8px 0; }
.pay-items { margin-top: 8px; border-top: 1px solid var(--panel-line); padding-top: 8px; }
.pay-items > div { display: flex; justify-content: space-between; padding: 2px 0; }
.pay-total { margin-top: 4px; font-weight: 600; }
.my-orders { display: flex; flex-direction: column; gap: 6px; }
.my-order { display: grid !important; grid-template-columns: 1fr auto; gap: 2px 10px; text-align: left; }
.my-order small { grid-column: 1 / -1; color: var(--muted); }
.my-order.claimed small { color: var(--warn); }
.my-order.paid small, .my-order.completed small { color: var(--ok); }
.buy { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.buy-stock { color: var(--muted); margin-right: auto; }
```

- [ ] **Step 15: Typecheck, test, build**

Run: `npm run typecheck && npm test && npm run build`
Expected: tất cả không lỗi

- [ ] **Step 16: Thử trên trình duyệt (cần một sạp có tài khoản nhận tiền và có hàng)**

Chuẩn bị dữ liệu dev trong SQL editor của Supabase hoặc `psql`. Thay `<id sạp>` bằng id thật. Chỉ dùng **tài khoản của chính bạn**, không dùng số tài khoản bịa:

```sql
update stalls set pay_bank = '<BIN ngân hàng của bạn>', pay_account = '<STK của bạn>', pay_name = '<TEN KHONG DAU>' where id = <id sạp>;
insert into products (stall_id, name, price, category, stock) values (<id sạp>, 'Hàng thử', 1000, 'other', 3) returning id;
```

Rồi chạy `npm run dev`, đăng nhập bằng một tài khoản **không phải** chủ sạp đó, vào chợ và mở DevTools console:

```js
cho3d.addToCart({ id: <id sạp>, name: "Sạp thử" }, { id: <id sản phẩm>, name: "Hàng thử", price: 1000 })
```

Kiểm tra:
- Nút **Giỏ (1)** hiện trên HUD. Bấm vào thì modal hiện "Còn 3"; nút + bị khóa khi số lượng đạt 3.
- Bấm **Đặt hàng & lấy mã QR**: modal QR hiện ra với đồng hồ đếm ngược 15:00. Phím WASD không làm nhân vật đi.
- **Quét QR bằng app ngân hàng thật**: app hiện đúng tên chủ tài khoản, số tiền 1.000 đ, nội dung `M3D…`. Chuyển thử 1.000 đ.
- Bấm **Tôi đã chuyển khoản**: trạng thái đổi thành "Đang chờ người bán xác nhận".
- Ở `/admin/` → tab Đơn hàng: đơn có nền vàng. Bấm **Đã nhận tiền** → trong ≤ 5 giây, modal của người mua hiện "Đã thanh toán ✓".
- **Đơn của tôi** liệt kê đơn này với trạng thái đúng.
- Đặt thêm một đơn rồi để quá 15 phút (hoặc chạy `update orders set expires_at = now() where code = '…'`). Trong ≤ 60 giây, đơn sang "Hết hạn" và kho được cộng lại.

- [ ] **Step 17: Commit**

```bash
git add package.json package-lock.json client/index.html client/src/main.ts client/src/style.css \
  client/src/uiLock.ts client/src/modal.ts client/src/cart.ts client/src/cart.test.ts \
  client/src/checkout.ts client/src/payment.ts client/src/myOrders.ts client/src/buyButton.ts
git commit -m "Chợ: giỏ hàng một sạp, đặt hàng, màn hình VietQR có đếm ngược, đơn của tôi; khóa phím khi mở modal"
```

---

## Phần B (sau bước 3 và bước 4)

### Task 10: Ba tab của người bán

**Prerequisite:** bước 3 đã tạo trang `/seller` với `client/src/seller/app.ts`, có `TABS` và `view(tab)` cùng khuôn với `client/src/admin/app.ts`, và trang dùng `admin.css`. Nếu bước 3 đặt tên khác, sửa các đoạn gắn tab ở Step 4 cho khớp.

**Files:** Tạo `client/src/seller/orders.ts`, `client/src/seller/revenue.ts`, `client/src/seller/payment.ts`. Sửa `client/src/seller/app.ts`.

- [ ] **Step 1: Tạo tab Đơn hàng `client/src/seller/orders.ts`**

```ts
import { useEffect, useMemo, useState } from "preact/hooks";
import { html, val } from "../admin/html.ts";
import { ORDER_FILTERS } from "../admin/orders.ts";
import { staffApi } from "../orders/api.ts";
import { OrderTable } from "../orders/table.ts";
import type { OrderView, StatusFilter } from "../../../shared/orders.ts";

const POLL_MS = 15_000;

/** Đơn của sạp mình. Hỏi lại mỗi 15 giây khi tab trình duyệt đang hiện; tiêu đề trang có số đơn đang mở. */
export function SellerOrdersTab(p: { baseTitle: string }) {
  const staff = useMemo(() => staffApi("/api/seller"), []);
  const [status, setStatus] = useState<StatusFilter>("open");
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [err, setErr] = useState("");

  const load = async () => {
    try { setOrders(await staff.orders({ status })); setErr(""); }
    catch { setErr("Mất kết nối, đang thử lại…"); }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [status]);
  useEffect(() => {
    const n = status === "open" && orders ? orders.length : 0;
    document.title = n ? `(${n}) ${p.baseTitle}` : p.baseTitle;
    return () => { document.title = p.baseTitle; };
  }, [orders, status]);

  return html`
    <div class="bar">
      <select aria-label="Trạng thái" value=${status} onChange=${(e: Event) => setStatus(val(e) as StatusFilter)}>
        ${ORDER_FILTERS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
      </select>
      <button type="button" onClick=${() => { void load(); }}>Tải lại</button>
    </div>
    ${err && html`<p class="err">${err}</p>`}
    ${!orders ? html`<p class="muted">Đang tải…</p>` : html`<${OrderTable} orders=${orders} staff=${staff} showStall=${false} onChanged=${() => { void load(); }} />`}
    <p class="muted"><small>
      Mở app ngân hàng, tìm giao dịch có nội dung là <b>mã đơn</b> và đúng số tiền, rồi bấm "Đã nhận tiền".
      Đơn có nền vàng là người mua đã báo chuyển khoản.
    </small></p>`;
}
```

- [ ] **Step 2: Tạo tab Doanh thu (kèm sửa kho) `client/src/seller/revenue.ts`**

```ts
import { useEffect, useState } from "preact/hooks";
import { errMsg, html, val } from "../admin/html.ts";
import { sellerApi } from "../orders/api.ts";
import { DayBars, RangePicker, TotalsCards, defaultRange } from "../orders/stats.ts";
import { MAX_STOCK, formatVnd, type SellerStats } from "../../../shared/orders.ts";

export function SellerRevenueTab() {
  const [range, setRange] = useState(defaultRange);
  const [s, setS] = useState<SellerStats | null>(null);
  const [err, setErr] = useState("");
  const [edits, setEdits] = useState<Record<number, string>>({});

  const load = async () => {
    try { setS(await sellerApi.stats(range)); setErr(""); } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { setS(null); void load(); }, [range.from, range.to]);

  const saveStock = async (productId: number) => {
    const v = Number(edits[productId]);
    if (!Number.isInteger(v) || v < 0 || v > MAX_STOCK) { setErr(`Tồn kho phải là số nguyên 0–${MAX_STOCK}`); return; }
    try {
      await sellerApi.setStock(productId, v);
      setEdits(({ [productId]: _, ...rest }) => rest);
      await load();
    } catch (e) { setErr(errMsg(e)); }
  };

  return html`
    <${RangePicker} range=${range} onChange=${setRange} />
    ${err && html`<p class="err">${err}</p>`}
    ${!s ? html`<p class="muted">Đang tải…</p>` : html`
      <${TotalsCards} t=${s.totals} />
      <${DayBars} days=${s.byDay} range=${s.range} />
      <table>
        <thead><tr><th>Sản phẩm</th><th>Đã bán</th><th>Doanh thu</th><th>Còn bán được</th></tr></thead>
        <tbody>${s.byProduct.map((p) => html`<tr key=${p.productId}>
          <td>${p.name}${p.stock === null && html` <small class="muted">(đã xoá)</small>`}</td>
          <td>${p.qty}</td>
          <td>${formatVnd(p.revenue)}</td>
          <td>${p.stock === null ? "—" : html`
            <form class="row" onSubmit=${(e: Event) => { e.preventDefault(); void saveStock(p.productId); }}>
              <input class="stock" type="number" min="0" max=${MAX_STOCK} aria-label=${`Tồn kho ${p.name}`}
                value=${edits[p.productId] ?? String(p.stock)}
                onInput=${(e: Event) => setEdits({ ...edits, [p.productId]: val(e) })} />
              ${edits[p.productId] !== undefined && html`<button class="primary">Lưu</button>`}
            </form>`}</td>
        </tr>`)}</tbody>
      </table>
      <p class="muted"><small>
        "Còn bán được" đã trừ hàng đang giữ cho đơn chưa thanh toán. Đơn bị huỷ hoặc hết hạn sẽ tự cộng lại.
      </small></p>`}`;
}
```

- [ ] **Step 3: Tạo tab Thanh toán `client/src/seller/payment.ts`**

```ts
import { useEffect, useRef, useState } from "preact/hooks";
import { toCanvas } from "qrcode";
import { errMsg, html, val } from "../admin/html.ts";
import { sellerApi } from "../orders/api.ts";
import { vietQrPayload } from "../../../shared/vietqr.ts";
import { BANKS, bankName, type PaymentInfo } from "../../../shared/orders.ts";

export function SellerPaymentTab() {
  const [form, setForm] = useState<PaymentInfo>({ bank: BANKS[0].bin, account: "", name: "" });
  const [saved, setSaved] = useState<PaymentInfo | null | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    sellerApi.payment().then((p) => { setSaved(p); if (p) setForm(p); }, (e) => setErr(errMsg(e)));
  }, []);
  useEffect(() => {
    if (canvas.current && saved) void toCanvas(canvas.current, vietQrPayload({ bin: saved.bank, account: saved.account }), { width: 200, margin: 2 });
  }, [saved]);

  const save = async (e: Event) => {
    e.preventDefault();
    try {
      const p = await sellerApi.setPayment(form);
      setSaved(p);
      if (p) setForm(p);
      setMsg("Đã lưu");
      setErr("");
    } catch (ex) { setErr(errMsg(ex)); setMsg(""); }
  };
  const clear = async () => {
    if (!confirm("Xoá thông tin nhận tiền? Người mua sẽ không đặt được hàng của sạp cho tới khi bạn nhập lại.")) return;
    try { await sellerApi.setPayment(null); setSaved(null); setMsg("Đã xoá"); } catch (ex) { setErr(errMsg(ex)); }
  };

  if (saved === undefined && !err) return html`<p class="muted">Đang tải…</p>`;
  return html`
    <form class="card" onSubmit=${save}>
      <h3>Tài khoản nhận tiền</h3>
      ${saved === null && html`<p class="err">Chưa có tài khoản: người mua chưa đặt được hàng của sạp bạn.</p>`}
      <label>Ngân hàng
        <select value=${form.bank} onChange=${(e: Event) => setForm({ ...form, bank: val(e) })}>
          ${BANKS.map((b) => html`<option value=${b.bin}>${b.name}</option>`)}
        </select>
      </label>
      <label>Số tài khoản
        <input inputmode="numeric" value=${form.account} onInput=${(e: Event) => setForm({ ...form, account: val(e) })} />
      </label>
      <label>Tên chủ tài khoản <small class="muted">(tự viết hoa, bỏ dấu)</small>
        <input value=${form.name} onInput=${(e: Event) => setForm({ ...form, name: val(e) })} />
      </label>
      <div class="row">
        <button class="primary">Lưu</button>
        ${saved && html`<button type="button" class="danger" onClick=${clear}>Xoá</button>`}
        ${msg && html`<span class="ok">${msg}</span>`}
      </div>
      ${err && html`<p class="err">${err}</p>`}
    </form>
    ${saved && html`<div class="card">
      <h3>Xem trước mã QR</h3>
      <canvas ref=${canvas}></canvas>
      <p>${bankName(saved.bank)} · <b>${saved.account}</b> · ${saved.name}</p>
      <p class="muted"><small>
        Quét thử bằng app ngân hàng để chắc chắn đúng tài khoản và tên. Mỗi đơn sẽ có mã QR riêng,
        kèm số tiền và nội dung là mã đơn.
      </small></p>
    </div>`}`;
}
```

- [ ] **Step 4: Gắn ba tab vào `client/src/seller/app.ts`**

Thêm import:

```ts
import { SellerOrdersTab } from "./orders.ts";
import { SellerRevenueTab } from "./revenue.ts";
import { SellerPaymentTab } from "./payment.ts";
```

Thêm ba giá trị vào kiểu `Tab` và mảng `TABS` hiện có của trang người bán (đặt "Đơn hàng" lên đầu):

```ts
// trong union Tab:      | "orders" | "revenue" | "payment"
// đầu mảng TABS:        ["orders", "Đơn hàng"],
// cuối mảng TABS:       ["revenue", "Doanh thu"], ["payment", "Thanh toán"],
```

Trong hàm chọn view của trang người bán, thêm ba case:

```ts
    case "orders": return html`<${SellerOrdersTab} baseTitle="Quản lý sạp" />`;
    case "revenue": return html`<${SellerRevenueTab} />`;
    case "payment": return html`<${SellerPaymentTab} />`;
```

Đặt tab mặc định là `"orders"`, để người bán mở trang là thấy ngay đơn cần xử lý.

- [ ] **Step 5: Typecheck, build, thử trên trình duyệt**

Run: `npm run typecheck && npm run build`
Expected: không lỗi

Thử thủ công bằng tài khoản người bán:
- **Thanh toán**: nhập tài khoản thật của bạn rồi Lưu. Tên tự đổi thành IN HOA không dấu. Quét QR xem trước bằng app ngân hàng: tên chủ tài khoản phải đúng.
- **Doanh thu**: sửa "Còn bán được" của một món rồi Lưu. Mở popup hoặc gọi `/api/stalls/<id>/stock` để thấy số mới.
- **Đơn hàng**: dùng tài khoản khác đặt hàng. Trong ≤ 15 giây, đơn hiện ra và tiêu đề tab đổi thành `(1) Quản lý sạp`.

- [ ] **Step 6: Commit**

```bash
git add client/src/seller
git commit -m "Người bán: tab Đơn hàng (tự làm mới), Doanh thu + sửa kho, Thanh toán (xem trước VietQR)"
```

---

### Task 11: Gắn nút Mua vào popup sản phẩm

**Prerequisite:** bước 4 đã tạo `client/src/stallPopup.ts`, với nút "Mua" ở trạng thái "Sắp có".

**Files:** Sửa `client/src/stallPopup.ts`

- [ ] **Step 1: Thay nút "Sắp có" bằng `buyButton`**

Thêm import:

```ts
import { buyButton } from "./buyButton.ts";
```

Ở chỗ popup sản phẩm đang dựng nút "Mua" bị mờ (đoạn tạo nút có chữ "Sắp có"), xoá nút đó và thay bằng:

```ts
const buy = buyButton({ id: stall.id, name: stall.name }, { id: product.id, name: product.name, price: product.price });
```

Gắn `buy` vào đúng chỗ nút cũ nằm, ví dụ `footer.append(buy)`. `stall` là `StallDetail` và `product` là `ProductView` mà popup đang hiển thị. Khi bấm ‹ › sang sản phẩm khác, gọi lại `buyButton` cho sản phẩm mới.

- [ ] **Step 2: Popup dùng chung khóa phím**

Nếu popup chưa dùng `lockUi`: lúc mở popup gọi `const unlock = lockUi();` (import từ `./uiLock.ts`), lúc đóng gọi `unlock()`. Nhờ đó chợ không nhận phím di chuyển trong cả popup lẫn modal giỏ hàng.

- [ ] **Step 3: Thử trên trình duyệt**

- Click một món trên quầy → popup hiện "Còn N" và hai nút. Món có kho 0 hiện "Hết hàng", hai nút bị khóa.
- Bấm **Mua ngay** → modal giỏ hàng mở (popup sản phẩm tự đóng vì chỉ có một modal mở tại một thời điểm, hoặc nằm dưới modal nếu popup dùng hệ riêng).
- Thêm món của sạp B khi giỏ đang có món của sạp A → hộp xác nhận "Giỏ đang có hàng của sạp…".

- [ ] **Step 4: Commit**

```bash
git add client/src/stallPopup.ts
git commit -m "Popup sản phẩm: nút Mua thật (tồn kho, thêm vào giỏ, mua ngay)"
```

---

### Task 12: Kiểm tra tổng thể và tài liệu

**Files:** Sửa `README.md`, `docs/superpowers/specs/2026-11-27-stall-system-design.md`

- [ ] **Step 1: Cập nhật spec chính**

Trong `docs/superpowers/specs/2026-11-27-stall-system-design.md`:
- Mục 1, ý 4: thay câu `Nút "Mua" có sẵn nhưng ở trạng thái "Sắp có".` bằng `Nút "Mua" đặt hàng và thanh toán bằng VietQR (xem 2026-11-28-orders-payment-design.md).`
- Dòng **Ngoài phạm vi**: bỏ `giỏ hàng, đặt hàng, thanh toán; `.
- Mục 7, ý **Sản phẩm**: thay `nút **Mua** ở trạng thái mờ "Sắp có"` bằng `"Còn N" cùng nút **Thêm vào giỏ** / **Mua ngay** (bước 7)`.
- Mục 12, thêm dòng cuối danh sách: `7. **Mua hàng:** giữ kho, VietQR, người bán xác nhận, doanh thu. Spec riêng: 2026-11-28-orders-payment-design.md. Chỉ cần bước 3 và 4.`

- [ ] **Step 2: Thêm mục vào `README.md` (trước `## Cấu trúc`)**

```markdown
### Mua hàng và thanh toán (VietQR)

- Người mua thêm món vào giỏ (mỗi giỏ một sạp), đặt hàng rồi nhận **mã VietQR** có sẵn số tiền và nội dung là mã đơn (`M3D…`). Hàng được giữ **15 phút**; quá hạn mà chưa báo chuyển khoản thì đơn hết hạn và hàng về kho.
- Người bán khai **tài khoản nhận tiền** ở `/seller` → tab Thanh toán (quét thử QR xem trước để chắc đúng tên). Khi thấy tiền có đúng mã đơn trong app ngân hàng thì bấm **Đã nhận tiền** ở tab Đơn hàng.
- Tiền vào thẳng tài khoản người bán; server không giữ tiền. Admin xem và xử lý mọi đơn ở `/admin` → Đơn hàng (xuất CSV), và xem doanh thu ở tab Doanh thu.
- Tồn kho mặc định là 0: người bán nhập "Còn bán được" ở tab Doanh thu.
```

- [ ] **Step 3: Chạy toàn bộ**

Run: `npm test && npm run typecheck && npm run build`
Expected: tất cả PASS, không lỗi

- [ ] **Step 4: Kiểm tra theo spec mục 9 (thủ công)**

- Quét QR bằng **ít nhất hai app ngân hàng khác nhau**: số tiền, nội dung và tên chủ tài khoản đều đúng.
- Hai tài khoản cùng bấm "Mua ngay" món có kho 1, gần như cùng lúc: chỉ một người nhận được QR, người kia thấy "đã hết hàng".
- Người bán sạp A không thấy đơn của sạp B. User thường mở `/admin/` thấy "không có quyền".
- Xuất CSV từ tab Đơn hàng của admin, mở bằng Excel hoặc Google Sheets: tiếng Việt hiển thị đúng.

- [ ] **Step 5: Commit**

```bash
git add README.md docs/superpowers/specs/2026-11-27-stall-system-design.md
git commit -m "Tài liệu: mua hàng và thanh toán VietQR (bước 7)"
```

---

## Tự rà soát (đã làm khi viết)

- **Đối chiếu spec:**
  - §2 quyết định: Task 1 (stock mặc định 0, chép tài khoản), Task 2 (QR tạo tại chỗ), Task 4 (mã đơn, giữ kho 15 phút).
  - §3 vòng đời: `RULES` trong Task 4, có test cho từng chuyển trạng thái và cho đơn `claimed` không hết hạn.
  - §4 dữ liệu, giới hạn và quy trình đặt hàng: Task 1, 3, 4.
  - §5 VietQR: Task 2.
  - §6 API: Task 7. Số liệu: Task 6.
  - §7 giao diện: người mua ở Task 9 và 11; người bán ở Task 10; admin ở Task 8 (tô đỏ đơn `claimed` > 24 giờ nằm trong `OrderTable`).
  - §8 xử lý lỗi: polling báo "Mất kết nối", job hết hạn chờ migration (Task 7), giá lấy từ DB, điều kiện `stall_id` trong `UPDATE`.
  - §9 kiểm thử: unit, DB, API, thủ công (Task 9 Step 16, Task 12 Step 4).
- **Rà placeholder:** không có TBD. Hai chỗ phụ thuộc file chưa tồn tại (`seller/app.ts`, `stallPopup.ts`) nằm ở Phần B, ghi rõ prerequisite và đoạn code cần chèn.
- **Thống nhất tên:**
  - `Scope`, `Action`, `transition`, `getOrder`, `orderSelect`, `toView`, `OrderRow`: định nghĩa ở Task 4, dùng lại ở Task 6 và 7.
  - `OrderFilter` ở `orders/validate.ts` (Task 3), dùng trong `reports.ts` (Task 6).
  - `staffApi` / `StaffApi`: Task 8, dùng ở Task 10.
  - `ORDER_FILTERS` export từ `admin/orders.ts`, dùng lại ở Task 10.
  - `buyButton`: Task 9, gắn vào popup ở Task 11.
