import { EMPTY_CATALOG, type AppConfig, type Catalog, type MeView } from "../../shared/catalog.ts";
import { accessToken } from "./auth.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await accessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

const NO_CONFIG: AppConfig = { supabaseUrl: "", supabaseAnonKey: "", imageBaseUrl: "" };

export async function getConfig(): Promise<AppConfig> {
  try { return await api<AppConfig>("/api/config"); } catch { return NO_CONFIG; }
}

export async function getMe(): Promise<MeView | null> {
  if (!(await accessToken())) return null;
  try { return await api<MeView>("/api/me"); } catch { return null; }
}

const CATALOG_KEY = "cho3d.catalog";

/** Catalog từ server; lỗi thì dùng bản lưu lần trước; không có nữa thì chợ rỗng. */
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = await api<Catalog>("/api/stalls");
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(c)); } catch { /* bỏ qua */ }
    return c;
  } catch {
    try {
      const saved = localStorage.getItem(CATALOG_KEY);
      if (saved) return JSON.parse(saved) as Catalog;
    } catch { /* bỏ qua */ }
    return EMPTY_CATALOG;
  }
}
