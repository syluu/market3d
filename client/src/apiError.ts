/**
 * Câu báo lỗi API cho người dùng (api.ts). Không để lộ "Failed to fetch" / "HTTP 502": mất mạng, máy chủ bận và hết phiên
 * đăng nhập có câu tiếng Việt riêng; lỗi server tự ghi (tiếng Việt, vd. "Hết hàng") thì giữ nguyên.
 */
export const MSG_OFFLINE = "Mất kết nối mạng, thử lại nhé.";
export const MSG_BUSY = "Máy chủ đang bận, thử lại sau ít phút.";
export const MSG_SESSION = "Phiên đăng nhập đã hết hạn — hãy đăng nhập lại.";

/** Câu báo cho phản hồi lỗi `status` kèm phần thân JSON đã đọc (đọc lỗi → {}). */
export function apiErrorMessage(status: number, body: unknown): string {
  if (status === 401) return MSG_SESSION;
  const msg = (body as { error?: unknown } | null)?.error;
  if (typeof msg === "string" && msg.trim()) return msg;
  if (status >= 500 || status === 0) return MSG_BUSY;
  if (status === 429) return "Bạn thao tác hơi nhanh, đợi vài giây rồi thử lại nhé.";
  if (status === 404) return "Không tìm thấy dữ liệu (có thể đã bị xoá).";
  return `Yêu cầu không thành công (mã ${status}).`;
}
