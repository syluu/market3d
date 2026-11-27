import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../../shared/catalog.ts";

let sb: SupabaseClient | null = null;

/** Khởi tạo supabase-js. Nếu URL có ?code=… (vừa đăng nhập Google xong) thì tự đổi lấy phiên. */
export async function initAuth(cfg: AppConfig): Promise<void> {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  await sb.auth.getSession();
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

export function onAuthChange(fn: () => void): void {
  sb?.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") fn();
  });
}
