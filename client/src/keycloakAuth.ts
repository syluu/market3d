import Keycloak from "keycloak-js";
import type { KeycloakClientConfig } from "../../shared/catalog.ts";

/**
 * Đăng nhập SSO công ty (Keycloak) cho trình duyệt — theo "Hướng dẫn tích hợp Keycloak 26.7.2":
 * client public + PKCE S256, token chỉ nằm trong bộ nhớ (không localStorage / sessionStorage),
 * check-sso im lặng qua /silent-check-sso.html (đã đăng nhập SSO ở proxy thì vào thẳng, không hỏi lại),
 * tự làm mới token, đăng xuất RP-Initiated (id_token_hint + post_logout_redirect_uri — keycloak-js tự gửi).
 */

/** Lưu tạm phần ?… của địa chỉ (vd. ?sap=A03) qua lần chuyển sang Keycloak: redirect URI phải khớp từng ký tự, không kèm tham số. */
const RETURN_KEY = "cho3d.loginReturn";

/** Redirect URI đã khai với Keycloak cho trang đang mở: "/", "/seller/" hoặc "/admin/". */
export function loginPath(pathname: string): string {
  if (/^\/seller(\/|$)/.test(pathname)) return "/seller/";
  if (/^\/admin(\/|$)/.test(pathname)) return "/admin/";
  return "/";
}

/** Địa chỉ quay về sau khi Keycloak trả lời (vừa đăng nhập xong): có callback OAuth trong # (responseMode fragment). */
export function isLoginCallback(hash: string): boolean {
  return /[#&]state=/.test(hash) && /[#&](code|error)=/.test(hash);
}

function stashQuery(): void {
  try {
    if (location.search) sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path: loginPath(location.pathname), search: location.search }));
  } catch { /* bỏ qua */ }
}

/** Vừa từ Keycloak về (địa chỉ không còn ?…): gắn lại phần ?… đã lưu, trước khi keycloak-js đọc callback và trước khi chợ đọc ?sap=. */
function restoreQuery(): void {
  let saved: { path?: string; search?: string } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? "null");
    sessionStorage.removeItem(RETURN_KEY);
  } catch { /* bỏ qua */ }
  if (!saved?.search || location.search || !isLoginCallback(location.hash) || saved.path !== loginPath(location.pathname)) return;
  try { history.replaceState(history.state, "", location.pathname + saved.search + location.hash); } catch { /* bỏ qua */ }
}

export interface KeycloakSession {
  /** check-sso; ném lỗi nếu Keycloak không trả lời / trả lỗi (khi đó coi như chưa đăng nhập). */
  init(): Promise<void>;
  /** Access token còn hạn (tự làm mới khi còn dưới 30 giây), null = chưa đăng nhập / phiên SSO đã hết. */
  token(): Promise<string | null>;
  signIn(): Promise<void>;
  /** Chuyển sang Keycloak để đăng xuất rồi quay về trang chủ; promise không bao giờ xong (trang đã rời đi). */
  signOut(): Promise<void>;
  /** Phiên SSO hết (làm mới token bị Keycloak từ chối). */
  onSignedOut(fn: () => void): void;
}

export function createKeycloakSession(cfg: KeycloakClientConfig): KeycloakSession {
  const kc = new Keycloak({ url: cfg.url, realm: cfg.realm, clientId: cfg.clientId });
  const listeners = new Set<() => void>();
  kc.onAuthLogout = () => { for (const fn of listeners) fn(); };
  const home = (path: string) => location.origin + path;

  return {
    async init() {
      restoreQuery();
      stashQuery(); // check-sso có thể phải chuyển cả trang sang Keycloak (trình duyệt chặn iframe) → vẫn giữ được ?sap=
      await kc.init({
        onLoad: "check-sso",
        pkceMethod: "S256",
        silentCheckSsoRedirectUri: home("/silent-check-sso.html"),
        checkLoginIframe: false,
        redirectUri: home(loginPath(location.pathname)),
      });
      try { sessionStorage.removeItem(RETURN_KEY); } catch { /* bỏ qua */ }
      // Giữ phiên khi tab còn mở: token còn dưới 60 giây thì xin mới. Lỗi mạng thì thử lại lần sau;
      // Keycloak từ chối (phiên SSO đã hết) → keycloak-js gọi onAuthLogout.
      setInterval(() => { if (kc.authenticated) kc.updateToken(60).catch(() => { /* thử lại lần sau */ }); }, 30_000);
    },
    async token() {
      if (!kc.authenticated) return null;
      try {
        await kc.updateToken(30);
      } catch {
        if (!kc.authenticated || kc.isTokenExpired()) return null; // lỗi mạng mà token cũ còn hạn thì dùng tiếp
      }
      return kc.token ?? null;
    },
    async signIn() {
      stashQuery();
      await kc.login({ redirectUri: home(loginPath(location.pathname)) });
    },
    signOut() {
      void kc.logout({ redirectUri: home("/") });
      return new Promise<void>(() => { /* trang đang chuyển sang Keycloak */ });
    },
    onSignedOut(fn) { listeners.add(fn); },
  };
}
