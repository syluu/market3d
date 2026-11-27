import { EMPTY_CATALOG, type AppConfig, type Catalog, type MeView } from "../../shared/catalog.ts";
import { accessToken } from "./auth.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const { auth = true, ...rest } = init;
  init = rest;
  const headers = new Headers(init.headers);
  const token = auth ? await accessToken() : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? `HTTP ${res.status}`);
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

/** Catalog từ server; lỗi thì dùng bản lưu lần trước; không có nữa thì chợ rỗng. */
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = await api<Catalog>("/api/stalls", { auth: false });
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
