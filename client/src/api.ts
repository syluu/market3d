import { EMPTY_CATALOG, type AppConfig, type Catalog, type MeView } from "../../shared/catalog.ts";
import { normalizeSettings } from "../../shared/settings.ts";
import { accessToken } from "./auth.ts";
import { MSG_OFFLINE, apiErrorMessage } from "./apiError.ts";
import { manageHeaders } from "./manageStall.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Lệch đồng hồ: giờ server (header Date) trừ giờ máy. Mốc giờ do server tính (lịch sự kiện, đấu giá…) nên so theo giờ server.
let clockOffset = 0;

/** Giờ hiện tại theo server (ms), bù lệch đồng hồ máy người dùng. */
export function serverNow(): number {
  return Date.now() + clockOffset;
}

function syncClock(res: Response) {
  const d = res.headers.get("Date");
  const ms = d ? Date.parse(d) : NaN;
  if (Number.isFinite(ms)) clockOffset = ms - Date.now();
}

export async function api<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const { auth = true, ...rest } = init;
  init = rest;
  const headers = new Headers(init.headers);
  const token = auth ? await accessToken() : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  for (const [k, v] of Object.entries(manageHeaders(path))) headers.set(k, v);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError(0, MSG_OFFLINE); // "Failed to fetch": mất mạng / server không trả lời
  }
  syncClock(res);
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => ({}));
    throw new ApiError(res.status, apiErrorMessage(res.status, body));
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const NO_CONFIG: AppConfig = { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" };

export async function getConfig(): Promise<AppConfig> {
  try { return await api<AppConfig>("/api/config", { auth: false }); } catch { return NO_CONFIG; }
}

export async function getMe(): Promise<MeView | null> {
  if (!(await accessToken())) return null;
  try { return await api<MeView>("/api/me"); } catch { return null; }
}

const CATALOG_KEY = "cho3d.catalog";

/** Bản lưu cũ (trước khi có cài đặt) hoặc server cũ không có `settings`: điền mặc định cho trường thiếu/hỏng. */
const withSettings = (c: Catalog): Catalog => ({ ...c, settings: normalizeSettings(c.settings) });

/** Catalog từ server; lỗi thì dùng bản lưu lần trước; không có nữa thì chợ rỗng. */
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = withSettings(await api<Catalog>("/api/stalls", { auth: false }));
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(c)); } catch { /* bỏ qua */ }
    return c;
  } catch {
    try {
      const saved = localStorage.getItem(CATALOG_KEY);
      if (saved) return withSettings(JSON.parse(saved) as Catalog);
    } catch { /* bỏ qua */ }
    return EMPTY_CATALOG;
  }
}
