import { api, ApiError } from "../api.ts";
import { accessToken } from "../auth.ts";
import { manageHeaders } from "../manageStall.ts";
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
  /** Chỉ admin (/api/admin): xóa hẳn đơn. */
  remove: (id: number) => api<void>(`${base}/orders/${id}`, { method: "DELETE" }),
});
export type StaffApi = ReturnType<typeof staffApi>;

export const sellerApi = {
  stats: (r: StatsRange) => api<SellerStats>(`/api/seller/stats?${qs(r)}`),
  payment: async () => (await api<{ payment: PaymentInfo | null }>("/api/seller/payment")).payment,
  setPayment: async (p: PaymentInfo | null) =>
    (await api<{ payment: PaymentInfo | null }>("/api/seller/payment", { method: "PUT", body: JSON.stringify(p ?? { bank: null }) })).payment,
  /**
   * Webhook Google Chat của sạp (null = chưa khai). allowed = admin cho người bán tự khai; false → admin dùng webhook chung
   * (shared = admin đã khai webhook chung).
   */
  notify: () => api<{ webhook: string | null; allowed: boolean; shared: boolean }>("/api/seller/notify"),
  setNotify: async (webhook: string | null) =>
    (await api<{ webhook: string | null }>("/api/seller/notify", { method: "PUT", body: JSON.stringify({ webhook }) })).webhook,
  /** Gửi tin thử tới link đang nhập (rỗng = link đã lưu). */
  testNotify: (webhook: string) => post<void>("/api/seller/notify/test", { webhook }),
  setStock: (productId: number, stock: number) =>
    api<{ productId: number; stock: number }>(`/api/seller/products/${productId}/stock`, { method: "PUT", body: JSON.stringify({ stock }) }),
};

export const adminStatsApi = (r: StatsRange) => api<AdminStats>(`/api/admin/stats?${qs(r)}`);

/** Tải CSV (cần header Authorization nên không dùng được thẻ <a href> trực tiếp). Người bán: chỉ đơn của sạp mình. */
export async function downloadOrdersCsv(q: OrderQuery, base: "/api/admin" | "/api/seller" = "/api/admin"): Promise<void> {
  const token = await accessToken();
  const path = `${base}/orders.csv?${qs(q)}`;
  const res = await fetch(path, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...manageHeaders(path) } });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `don-hang-${vnToday()}.csv`;
  document.body.append(a); // Firefox cũ chỉ tải khi thẻ <a> nằm trong DOM
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
