/** Thông báo tức thì cho cả chợ (admin/cộng tác viên phát, mọi người đang mở chợ/đấu giá nhận). */

export const SHOUT_TITLE_MAX = 60;
export const SHOUT_BODY_MAX = 200;
export const SHOUT_URL_MAX = 500;
/** Giãn cách tối thiểu giữa hai lần phát (chống bấm liên tục). */
export const SHOUT_GAP_MS = 10_000;

export interface ShoutInput {
  title: string;
  body: string;
  /** Rỗng, http(s)://…, hoặc đường dẫn nội bộ bắt đầu bằng "/". */
  url: string;
}

export interface ShoutMsg extends ShoutInput {
  id: string;
  at: number;
}

/** Link hợp lệ → chuỗi đã cắt khoảng trắng ("" = không có link); sai → null. */
export function shoutUrl(raw: string): string | null {
  const u = raw.trim();
  if (u === "") return "";
  if (u.length > SHOUT_URL_MAX) return null;
  // Dấu "\" bị trình duyệt đổi thành "/" (vd "/\evil.com" thành "//evil.com"); ký tự điều khiển không có chỗ trong link.
  if (/[\\\u0000-\u001f\u007f]/.test(u)) return null;
  if (/^https?:\/\/\S+$/i.test(u)) return u;
  if (u.startsWith("/") && !u.startsWith("//") && !/\s/.test(u)) return u;
  return null;
}
