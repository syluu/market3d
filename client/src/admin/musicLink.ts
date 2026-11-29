/**
 * Kiểm tra link nhạc sân khấu trước khi bật, trong trình duyệt của admin. Phần nhìn link là đủ (YouTube có mã video?
 * trang Zing MP3 / NhacCuaTui…?) nằm ở shared/musicLink.ts (server cũng dùng); ở đây thử phát thật: link file âm thanh
 * thì tải metadata bằng <audio> (probeAudio), link YouTube thì dùng chính trình phát xem trước (youtubeApi.probeYouTube).
 */
import { MUSIC_LINK_HELP } from "../../../shared/musicLink.ts";

export { musicLinkProblem } from "../../../shared/musicLink.ts";

const NOT_AUDIO = `Đây có thể là link trang web, không phải file nhạc. ${MUSIC_LINK_HELP}`;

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
