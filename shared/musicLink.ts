/**
 * Link nhạc sân khấu: link YouTube (phát bằng trình phát nhúng chính thức — YouTube IFrame Player API) hoặc link trỏ
 * thẳng tới file âm thanh (…/bai-hat.mp3, phát bằng thẻ <audio>). Link trang nghe nhạc khác (Zing MP3, NhacCuaTui,
 * Spotify…) là trang HTML, trình duyệt không phát được → báo lỗi rõ ràng từ trang admin và server cũng không nhận.
 * Ngoài link, cài đặt còn có thể trỏ tới một bài trong thư viện nhạc đã upload (`stage-audio/{uuid}.mp3`, shared/stageAudio.ts).
 * Hàm thuần, dùng chung cho server (kiểm tra cài đặt), trang admin và client trong chợ.
 */

import { isStageAudioPath } from "./stageAudio.ts";

/** Mã video YouTube: đúng 11 ký tự [A-Za-z0-9_-]. */
export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** youtube.com và các tên miền con (www, m, music), youtube-nocookie.com, youtu.be. */
export function isYouTubeHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return /(^|\.)youtube\.com$/.test(h) || /(^|\.)youtube-nocookie\.com$/.test(h) || h === "youtu.be" || h === "www.youtu.be";
}

/**
 * Mã video từ link YouTube, null nếu không phải link YouTube có mã video hợp lệ. Nhận:
 * youtube.com/watch?v=ID (kể cả music.youtube.com, m.youtube.com), youtu.be/ID, youtube.com/shorts/ID, /embed/ID,
 * /live/ID, /v/ID, youtube-nocookie.com/embed/ID; tham số thêm (&t=, &list=, ?si=…) bị bỏ qua.
 */
export function parseYouTubeId(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!isYouTubeHost(u.hostname)) return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (host === "youtu.be" || host === "www.youtu.be") id = parts[0];
  else if (parts[0] === "watch" && parts.length === 1) id = u.searchParams.get("v");
  else if (["shorts", "embed", "live", "v", "e"].includes(parts[0] ?? "") && parts.length >= 2) id = parts[1];
  return id && YOUTUBE_ID_RE.test(id) ? id : null;
}

/** Dạng chuẩn để lưu: https://www.youtube.com/watch?v=ID (bỏ si=, list=, t=… — đổi cách viết cùng một video không phát lại). */
export const youTubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** `track`: bài trong thư viện nhạc của chợ (file đã upload lên bucket của mình, có CORS). */
export type MusicSource = { kind: "youtube"; id: string } | { kind: "audio"; url: string; track?: boolean };

/**
 * Phát bằng gì: bài trong thư viện (`stage-audio/…`) → <audio> với URL = imageBase + đường dẫn; link YouTube có mã video
 * → trình phát YouTube; còn lại → <audio>.
 */
export function musicSource(url: string, imageBase = ""): MusicSource {
  if (isStageAudioPath(url)) return { kind: "audio", url: imageBase + url, track: true };
  const id = parseYouTubeId(url);
  return id ? { kind: "youtube", id } : { kind: "audio", url };
}

/** Trang nghe nhạc / mạng xã hội không phát được (không có file âm thanh trực tiếp, không có trình phát nhúng được hỗ trợ). */
const PAGE_HOSTS: [RegExp, string][] = [
  [/(^|\.)zingmp3\.vn$/, "Zing MP3"],
  [/(^|\.)nhaccuatui\.com$/, "NhacCuaTui"],
  [/(^|\.)spotify\.com$/, "Spotify"],
  [/(^|\.)soundcloud\.com$/, "SoundCloud"],
  [/(^|\.)music\.apple\.com$/, "Apple Music"],
  [/(^|\.)(facebook\.com|fb\.watch|tiktok\.com)$/, "mạng xã hội"],
  [/^drive\.google\.com$/, "Google Drive"],
];

export const MUSIC_LINK_HELP = "Hãy dùng link video YouTube (youtube.com/watch?v=… hoặc youtu.be/…) hoặc link trỏ thẳng tới file âm thanh (thường kết thúc bằng .mp3).";
const NOT_AUDIO = `Đây là link trang web, không phải file nhạc nên trình duyệt không phát được. ${MUSIC_LINK_HELP}`;

/**
 * Lỗi nhìn thấy ngay từ link (không cần tải); null = chưa thấy vấn đề (link YouTube có mã video, hoặc link có thể là
 * file âm thanh — trang admin vẫn thử phát trước khi bật).
 */
export function musicLinkProblem(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return "Link không hợp lệ."; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Link phải bắt đầu bằng http:// hoặc https://";
  const host = u.hostname.toLowerCase();
  if (isYouTubeHost(host)) {
    return parseYouTubeId(raw) ? null
      : "Link YouTube này không có mã video (cần link một video: youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…; link kênh / danh sách phát không dùng được).";
  }
  for (const [re, name] of PAGE_HOSTS) if (re.test(host)) return `Link trang ${name}: ${NOT_AUDIO}`;
  if (/\.html?$/i.test(u.pathname)) return NOT_AUDIO;
  return null;
}

/** Lý do trình phát YouTube báo lỗi (sự kiện onError), tiếng Việt cho admin và người trong chợ. */
export function youTubeErrorText(code: number): string {
  switch (code) {
    case 2: return "Mã video YouTube không hợp lệ";
    case 5: return "Trình duyệt không phát được video YouTube này (lỗi HTML5)";
    case 100: return "Video YouTube không tồn tại, đã bị xóa hoặc để riêng tư";
    // YouTube trả 150 cả cho video không tồn tại (đã thử với mã bịa) nên không phân biệt được hai trường hợp.
    case 101: case 150: return "Video không tồn tại hoặc chủ kênh không cho phát nhúng trên trang web khác";
    case 153: return "Trình phát YouTube không nhận được địa chỉ trang (Referer) nên chặn phát";
    default: return `Trình phát YouTube báo lỗi ${code}`;
  }
}
