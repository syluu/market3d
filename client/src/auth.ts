import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../../shared/catalog.ts";
import { chromeIntentUrl, detectInAppBrowser, type InAppBrowser } from "./inAppBrowser.ts";
import type { GoogleSession } from "./googleAuth.ts";
import type { KeycloakSession } from "./keycloakAuth.ts";
import { copyText, h, openModal } from "./modal.ts";

/**
 * Ba cách đăng nhập, server chọn (AppConfig): SSO công ty (Keycloak, có `keycloak`), Google trực tiếp qua server
 * (`googleLogin`, server/googleAuth.ts) hoặc Google qua Supabase Auth.
 * Phần còn lại của client chỉ dùng các hàm ở đây, không cần biết đang là cách nào.
 */
let sb: SupabaseClient | null = null;
let kc: KeycloakSession | null = null;
let gs: GoogleSession | null = null;
/** Đặt ngay khi initAuth bắt đầu (trước lần tải keycloak-js) để chữ trên nút đúng từ đầu. */
let ssoMode = false;
/** Tên miền Google Workspace gợi ý khi đăng nhập (AppConfig.googleHd), "" = không gợi ý. */
let googleHd = "";

/** Tên cách đăng nhập để ghép vào chữ trên nút: "Đăng nhập Google" / "Đăng nhập SSO". */
export const loginName = (): string => (ssoMode ? "SSO" : "Google");

/**
 * Khởi tạo đăng nhập. Keycloak: check-sso (đã đăng nhập SSO thì có phiên luôn). Supabase: nếu URL có ?code=…
 * (vừa đăng nhập Google xong) thì tự đổi lấy phiên.
 */
export async function initAuth(cfg: AppConfig): Promise<void> {
  if (cfg.keycloak) {
    ssoMode = true;
    const { createKeycloakSession } = await import("./keycloakAuth.ts");
    kc = createKeycloakSession(cfg.keycloak);
    await kc.init(); // lỗi (Keycloak không trả lời…) → vẫn bật đăng nhập, coi như chưa đăng nhập
    return;
  }
  if (cfg.googleLogin) {
    const { createGoogleSession } = await import("./googleAuth.ts");
    gs = createGoogleSession();
    await gs.init(); // lỗi mạng → vẫn bật đăng nhập, coi như chưa đăng nhập
    return;
  }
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

/** Xóa tham số OAuth (code/error…) khỏi URL, giữ các tham số khác. */
function cleanAuthParams(): void {
  try {
    const url = new URL(location.href);
    for (const k of ["code", "error", "error_code", "error_description"]) url.searchParams.delete(k);
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  } catch { /* bỏ qua */ }
}

export const authEnabled = () => sb !== null || kc !== null || gs !== null;

export async function accessToken(): Promise<string | null> {
  if (kc) return kc.token();
  if (gs) return gs.token();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Webview trong app (Zalo, Facebook…) đang mở trang này, null = trình duyệt thật. Chỉ quan trọng với Google (chặn đăng nhập
 * trong webview); SSO công ty thì người dùng đã qua được cửa đăng nhập của proxy ngay trong webview này nên coi như trình duyệt thật.
 */
export const inAppBrowser = (): InAppBrowser | null => (ssoMode ? null : detectInAppBrowser(navigator.userAgent));

export async function signIn(): Promise<void> {
  if (kc) { await kc.signIn(); return; }
  if (!sb && !gs) return;
  // Google chặn đăng nhập trong webview của app (403 disallowed_useragent): không chuyển hướng, mời mở bằng Chrome / Safari.
  const iab = inAppBrowser();
  if (iab) { openBrowserCard(iab); return; }
  if (gs) { await gs.signIn(); return; }
  if (!sb) return;
  await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname, ...(googleHd ? { queryParams: { hd: googleHd } } : {}) },
  });
}

/** Keycloak: chuyển sang trang đăng xuất SSO rồi về trang chủ (promise không xong vì trang đã rời đi). */
export async function signOut(): Promise<void> {
  if (kc) return kc.signOut();
  if (gs) return gs.signOut();
  await sb?.auth.signOut();
}

export function onAuthChange(fn: (event: "SIGNED_IN" | "SIGNED_OUT") => void): void {
  kc?.onSignedOut(() => fn("SIGNED_OUT"));
  gs?.onSignedOut(() => fn("SIGNED_OUT"));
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
