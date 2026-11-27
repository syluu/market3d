import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../../shared/catalog.ts";

let sb: SupabaseClient | null = null;

/** Khởi tạo supabase-js. Nếu URL có ?code=… (vừa đăng nhập Google xong) thì tự đổi lấy phiên. */
export async function initAuth(cfg: AppConfig): Promise<void> {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const params = new URLSearchParams(location.search);
  const hadError = params.has("error") || params.has("error_description");
  let failed = hadError;
  try {
    const { error } = await sb.auth.getSession();
    if (error) failed = true;
  } catch (e) {
    failed = true;
    console.warn("[auth] getSession lỗi:", e);
  }
  if (failed) cleanAuthParams();
}

/** Xoá tham số OAuth (code/error…) khỏi URL, giữ các tham số khác. */
function cleanAuthParams(): void {
  try {
    const url = new URL(location.href);
    for (const k of ["code", "error", "error_code", "error_description"]) url.searchParams.delete(k);
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  } catch { /* bỏ qua */ }
}

export const authEnabled = () => sb !== null;

export async function accessToken(): Promise<string | null> {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInWithGoogle(): Promise<void> {
  if (!sb) return;
  await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
}

export async function signOut(): Promise<void> {
  await sb?.auth.signOut();
}

export function onAuthChange(fn: (event: "SIGNED_IN" | "SIGNED_OUT") => void): void {
  sb?.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") fn(event);
  });
}
