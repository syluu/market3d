/**
 * Nhận ra trình duyệt nhúng trong app (Zalo, Facebook, Messenger, Instagram, LINE, TikTok, WebView Android). Google chặn
 * đăng nhập OAuth trong các webview này (lỗi 403 disallowed_useragent) → phải mời người dùng mở bằng Chrome / Safari.
 * Hàm thuần (chỉ đọc chuỗi user agent) để test được.
 */
export interface InAppBrowser {
  /** Tên app hiện cho người dùng, vd. "Zalo". */
  app: string;
  android: boolean;
  ios: boolean;
}

const APPS: [RegExp, string][] = [
  [/MicroMessenger/i, "WeChat"], // trước Messenger: chuỗi "MicroMessenger" chứa chữ "Messenger"
  [/Zalo/i, "Zalo"],
  [/MessengerForiOS|Orca-Android|FB_IAB\/MESSENGER/i, "Messenger"],
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|FB4A/, "Facebook"],
  [/\bLine\//, "LINE"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
];

export function detectInAppBrowser(ua: string): InAppBrowser | null {
  const android = /Android/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua);
  for (const [re, app] of APPS) if (re.test(ua)) return { app, android, ios };
  // WebView Android chung (app khác tự nhúng trang): có "; wv)" trong user agent. Không đoán WebView iOS chung theo
  // "thiếu Safari/": web app thêm vào màn hình chính cũng vậy mà vẫn đăng nhập được.
  if (android && /;\s*wv\)/.test(ua)) return { app: "ứng dụng này", android, ios };
  return null;
}

/** Link intent:// mở đúng trang này bằng Chrome trên Android (không có Chrome thì Android hỏi chọn trình duyệt). */
export function chromeIntentUrl(href: string): string {
  const u = new URL(href);
  const scheme = u.protocol.replace(":", "");
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}
