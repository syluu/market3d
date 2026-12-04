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
  /** Trang người bán: chỉ đơn từ lúc người bán hiện tại nhận sạp (stalls.seller_since). */
  currentSeller?: boolean;
}

const posInt = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;

function cleanText(v: unknown, max: number, label: string): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new ValidationError(`${label} không hợp lệ`);
  if (v.includes("\u0000")) throw new ValidationError(`${label} không hợp lệ`);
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

/** `{ bank: null }` = xóa thông tin nhận tiền. */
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

/** Query của danh sách đơn. allowStall = admin được lọc theo sạp; false = trang người bán (chỉ đơn của người bán hiện tại). */
export function parseListQuery(q: Record<string, unknown>, allowStall: boolean): OrderFilter {
  const status = q.status === undefined || q.status === "" ? "open" : q.status;
  if (typeof status !== "string" || !Object.hasOwn(STATUS_FILTERS, status)) throw new ValidationError("status không hợp lệ");
  const f: OrderFilter = { statuses: STATUS_FILTERS[status as StatusFilter] };
  if (!allowStall) f.currentSeller = true; // người bán: không thấy đơn của người bán trước
  if (allowStall && q.stallId !== undefined && q.stallId !== "") f.stallId = parseId(String(q.stallId));
  if ((q.from !== undefined && q.from !== "") || (q.to !== undefined && q.to !== "")) f.range = parseRange(q);
  if (typeof q.q === "string" && q.q.includes("\u0000")) throw new ValidationError("Từ khóa không hợp lệ");
  const text = typeof q.q === "string" ? q.q.trim().slice(0, 100) : "";
  if (text) f.q = text;
  return f;
}
