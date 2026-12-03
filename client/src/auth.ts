import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../../shared/catalog.ts";
import { chromeIntentUrl, detectInAppBrowser, type InAppBrowser } from "./inAppBrowser.ts";
import { copyText, h, openModal } from "./modal.ts";

let sb: SupabaseClient | null = null;
/** Tên miền Google Workspace gợi ý khi đăng nhập (AppConfig.googleHd), "" = không gợi ý. */
let googleHd = "";

/** Khởi tạo supabase-js. Nếu URL có ?code=… (vừa đăng nhập Google xong) thì tự đổi lấy phiên. */
export async function initAuth(cfg: AppConfig): Promise<void> {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  googleHd = cfg.googleHd ?? "";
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

/** Webview trong app (Zalo, Facebook…) đang mở trang này, null = trình duyệt thật. */
export const inAppBrowser = (): InAppBrowser | null => detectInAppBrowser(navigator.userAgent);

export async function signInWithGoogle(): Promise<void> {
  if (!sb) return;
  // Google chặn đăng nhập trong webview của app (403 disallowed_useragent): không chuyển hướng, mời mở bằng Chrome / Safari.
  const iab = inAppBrowser();
  if (iab) { openBrowserCard(iab); return; }
  await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname, ...(googleHd ? { queryParams: { hd: googleHd } } : {}) },
  });
}

export async function signOut(): Promise<void> {
  await sb?.auth.signOut();
}

export function onAuthChange(fn: (event: "SIGNED_IN" | "SIGNED_OUT") => void): void {
  sb?.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") fn(event);
  });
}

/** Thẻ "Mở bằng Chrome/Safari để đăng nhập": chép link, Android thêm nút mở thẳng bằng Chrome (intent://). */
export function openBrowserCard(iab: InAppBrowser): void {
  const m = openModal("Mở bằng Chrome/Safari để đăng nhập");
  const link = location.href;
  const browser = iab.ios ? "Safari" : iab.android ? "Chrome" : "Chrome hoặc Safari";
  const msg = h("p", { class: "muted", role: "status" });
  const copy = h("button", { type: "button", class: iab.android ? "" : "primary" }, "Sao chép link");
  copy.addEventListener("click", async () => {
    msg.textContent = (await copyText(link))
      ? `Đã chép link. Mở ${browser}, dán vào thanh địa chỉ rồi đăng nhập.`
      : "Không sao chép được, hãy chọn và sao chép tay link ở trên.";
  });
  const steps = iab.ios
    ? `Bấm nút ⋯ hoặc biểu tượng chia sẻ của ${iab.app} → “Mở bằng Safari” (hoặc “Mở trong trình duyệt”).`
    : `Bấm nút ⋮ của ${iab.app} → “Mở bằng trình duyệt”, hoặc bấm nút bên dưới.`;
  m.body.append(
    h("p", {}, `Google không cho đăng nhập trong trình duyệt của ${iab.app}. Hãy mở chợ bằng ${browser} để đăng nhập và mua hàng.`),
    h("p", { class: "muted" }, steps),
    h("p", { class: "iab-link" }, link),
    msg,
    h("div", { class: "pay-actions" },
      iab.android ? h("a", { class: "iab-open", href: chromeIntentUrl(link) }, "Mở bằng Chrome") : null,
      copy));
}
