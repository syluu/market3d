/**
 * Kiểm tra link nhạc sân khấu trước khi bật. Trình duyệt chỉ phát được link trỏ thẳng tới file âm thanh
 * (…/bai-hat.mp3); link trang nghe nhạc (Zing MP3, YouTube, Spotify…) là trang HTML nên mọi người sẽ không nghe thấy gì
 * trong khi đèn vẫn nháy theo nhịp giả lập.
 */

const PAGE_HOSTS: [RegExp, string][] = [
  [/(^|\.)zingmp3\.vn$/, "Zing MP3"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)nhaccuatui\.com$/, "NhacCuaTui"],
  [/(^|\.)spotify\.com$/, "Spotify"],
  [/(^|\.)soundcloud\.com$/, "SoundCloud"],
  [/(^|\.)music\.apple\.com$/, "Apple Music"],
  [/(^|\.)(facebook\.com|fb\.watch|tiktok\.com)$/, "mạng xã hội"],
  [/^drive\.google\.com$/, "Google Drive"],
];

const NOT_AUDIO = "Đây là link trang web, không phải file nhạc nên trình duyệt không phát được. Hãy dùng link trỏ thẳng tới file âm thanh (thường kết thúc bằng .mp3).";

/** Lỗi nhìn thấy ngay từ link (không cần tải); null = chưa thấy vấn đề, vẫn cần thử phát (probeAudio). */
export function musicLinkProblem(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return "Link không hợp lệ."; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Link phải bắt đầu bằng http:// hoặc https://";
  const host = u.hostname.toLowerCase();
  for (const [re, name] of PAGE_HOSTS) if (re.test(host)) return `Link trang ${name}: ${NOT_AUDIO}`;
  if (/\.html?$/i.test(u.pathname)) return NOT_AUDIO;
  return null;
}

/** Thử tải thông tin bài (không phát) trong trình duyệt của admin. null = phát được; chuỗi = lý do lỗi. */
export function probeAudio(url: string, timeoutMs = 12_000): Promise<string | null> {
  return new Promise((resolve) => {
    const el = new Audio();
    let done = false;
    const finish = (r: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      el.removeAttribute("src");
      el.load();
      resolve(r);
    };
    const t = setTimeout(() => finish("Tải link quá lâu, không chắc phát được. Kiểm tra lại link (phải là file âm thanh) hoặc mạng."), timeoutMs);
    el.preload = "metadata";
    el.addEventListener("loadedmetadata", () => finish(null), { once: true });
    el.addEventListener("error", () => finish(`Trình duyệt không phát được link này. ${NOT_AUDIO}`), { once: true });
    el.src = url;
  });
}
