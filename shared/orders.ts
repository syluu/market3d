/** Đơn hàng: kiểu dữ liệu API, giới hạn, ngân hàng, ngày giờ VN. Dùng chung server và client. */

export const MAX_ORDER_ITEMS = 20;
export const MAX_QTY = 99;
/**
 * Số đơn chưa xong ("pending" + "claimed") tối đa một người mua được giữ cùng lúc. Đơn không tự hết hạn (người mua có thể
 * thanh toán sau: chuyển khoản lúc khác, giao dịch ngoài, trả khi nhận hàng) nên đây là giới hạn duy nhất số hàng một người
 * giữ được; đơn treo lâu thì người bán / admin từ chối để trả kho.
 */
export const MAX_OPEN_ORDERS = 10;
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
  cancelled: "Đã hủy",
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

/** Tên chủ tài khoản như app ngân hàng hiển thị: IN HOA, không dấu (giống tài khoản sạp). */
function accountName(v: string): string {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toUpperCase().replace(/\s+/g, " ").trim();
}

/** Kiểm tra tài khoản nhận tiền gửi lên (what = tên hiển thị trong lỗi): đúng ba khóa bank / account / name, cùng luật với tài khoản sạp. */
export function parsePaymentInfo(v: unknown, what: string): { ok: true; value: PaymentInfo } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: `${what} không hợp lệ` };
  const o = v as Record<string, unknown>;
  const bad = Object.keys(o).find((k) => k !== "bank" && k !== "account" && k !== "name");
  if (bad !== undefined) return { ok: false, error: `${what}: không có trường "${bad.slice(0, 40)}"` };
  if (typeof o.bank !== "string" || !BANKS.some((b) => b.bin === o.bank)) return { ok: false, error: "Ngân hàng không hợp lệ" };
  const account = typeof o.account === "string" ? o.account.trim() : "";
  if (!/^[0-9]{2,19}$/.test(account)) return { ok: false, error: "Số tài khoản gồm 2–19 chữ số" };
  const name = typeof o.name === "string" ? accountName(o.name) : "";
  if (!/^[A-Z ]{2,50}$/.test(name)) return { ok: false, error: "Tên chủ tài khoản cần 2–50 chữ cái" };
  return { ok: true, value: { bank: o.bank, account, name } };
}

/**
 * Sạp nhận đặt hàng online: đã có người bán và người bán đã khai đủ tài khoản nhận tiền (ngân hàng, số TK, tên).
 * Server dùng khi đặt đơn (server/orders/orders.ts) và khi dựng catalog công khai (cờ CatalogStall.acceptsOrders).
 */
export function acceptsOrders(s: { sellerId: string | null; payBank: string | null; payAccount: string | null; payName: string | null }): boolean {
  return !!(s.sellerId && s.payBank && s.payAccount && s.payName);
}

export interface OrderItemView { productId: number; name: string; price: number; qty: number }

export interface OrderView {
  id: number;
  code: string;
  status: OrderStatus;
  stall: { id: number; code: string; name: string };
  buyer: { id: string; name: string; email: string };
  /** Người bán hiện tại của sạp (để người mua liên hệ qua Google Chat / email); sạp chưa có người bán → null. */
  seller: { name: string; email: string } | null;
  items: OrderItemView[];
  total: number;
  note: string;
  payment: PaymentInfo;
  createdAt: string;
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
/** stock = null: sản phẩm đã xóa nhưng từng bán */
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
export { formatVnd } from "./money.ts";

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
