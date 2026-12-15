/**
 * Đăng nhập Google trực tiếp qua server (server/googleAuth.ts) — không cần Supabase.
 * Phiên nằm trong cookie httpOnly của server; trình duyệt chỉ giữ access token (JWT 15 phút) trong bộ nhớ,
 * gần hết hạn thì xin mới qua POST /auth/refresh.
 */

export interface GoogleSession {
  /** Hỏi server có phiên không (đã đăng nhập từ trước / vừa từ Google về). Lỗi mạng → coi như chưa đăng nhập. */
  init(): Promise<void>;
  /** Access token còn hạn, null = chưa đăng nhập / phiên đã hết. */
  token(): Promise<string | null>;
  /** Chuyển cả trang sang Google; promise không bao giờ xong. */
  signIn(): Promise<void>;
  /** Hủy phiên ở server (mọi tab cùng trình duyệt đều bị đăng xuất). */
  signOut(): Promise<void>;
  /** Phiên hết hoặc đăng xuất ở tab khác. */
  onSignedOut(fn: () => void): void;
}

/** Header bắt buộc của /auth/refresh và /auth/logout (= CSRF_HEADER ở server). */
const CSRF = { "X-Cho3d-Auth": "1" };
/** Còn dưới chừng này thì xin token mới. */
const RENEW_BEFORE_MS = 60_000;
const CHANNEL = "cho3d-auth";

export function loginUrl(path: string, search: string): string {
  return `/auth/google/login?return=${encodeURIComponent(path + search)}`;
}

export function createGoogleSession(fetchFn: typeof fetch = (...a) => fetch(...a)): GoogleSession {
  let current: { value: string; exp: number } | null = null;
  let signedIn = false;
  let inflight: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;

  const lost = () => {
    current = null;
    if (!signedIn) return;
    signedIn = false;
    for (const fn of listeners) fn();
  };
  channel?.addEventListener("message", (e) => { if (e.data === "signed-out") lost(); });

  /** Xin access token mới. 401 → hết phiên. Lỗi mạng / 5xx → ném lỗi (giữ token cũ nếu còn hạn). */
  function refresh(): Promise<void> {
    inflight ??= (async () => {
      try {
        const r = await fetchFn("/auth/refresh", { method: "POST", credentials: "same-origin", headers: CSRF, cache: "no-store" });
        if (r.status === 401) { lost(); return; }
        if (!r.ok) throw new Error(`/auth/refresh ${r.status}`);
        const b = (await r.json()) as { token: string; expiresIn: number };
        current = { value: b.token, exp: Date.now() + b.expiresIn * 1000 };
        signedIn = true;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  return {
    async init() {
      try { await refresh(); } catch (e) { console.warn("[auth] Không hỏi được phiên đăng nhập:", e); }
    },
    async token() {
      if (current && current.exp - Date.now() > RENEW_BEFORE_MS) return current.value;
      if (!signedIn) return null;
      try { await refresh(); } catch { /* lỗi mạng: dùng token cũ nếu còn hạn */ }
      return current && current.exp > Date.now() ? current.value : null;
    },
    signIn() {
      location.assign(loginUrl(location.pathname, location.search));
      return new Promise<void>(() => { /* trang đang chuyển sang Google */ });
    },
    async signOut() {
      try {
        await fetchFn("/auth/logout", { method: "POST", credentials: "same-origin", headers: CSRF });
      } finally {
        current = null;
        signedIn = false;
        channel?.postMessage("signed-out");
      }
    },
    onSignedOut(fn) { listeners.add(fn); },
  };
}
