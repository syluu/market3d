/**
 * YouTube IFrame Player API (https://developers.google.com/youtube/iframe_api_reference): tải script
 * https://www.youtube.com/iframe_api một lần, chỉ khi thật sự cần (trong chợ: nhạc đang bật bằng link YouTube và người chơi
 * ở gần sân khấu; trang admin: đang xem trước một link YouTube). Dùng chung cho chợ (stageYouTube.ts) và admin.
 *
 * Trình phát luôn hiện rõ (≥ 200×200 px) theo điều khoản của YouTube — không giấu iframe, không để opacity 0.
 * Dùng host youtube-nocookie.com (chế độ bảo mật nâng cao: không đặt cookie theo dõi cho tới khi người xem bấm vào video).
 */
import { youTubeErrorText } from "../../shared/musicLink.ts";

export const YT_HOST = "https://www.youtube-nocookie.com";
export const YT_API_URL = "https://www.youtube.com/iframe_api";

/** YT.PlayerState */
export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

/** Phần API của YT.Player mà ta dùng (không kéo @types/youtube). */
export interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setVolume(v: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  destroy(): void;
  getIframe(): HTMLIFrameElement;
  /** Không có trong tài liệu chính thức nhưng có từ lâu; dùng để biết video có phải luồng trực tiếp không. */
  getVideoData?(): { video_id?: string; isLive?: boolean };
}

export interface YTEvent<T = unknown> { target: YTPlayer; data: T }

export interface YTPlayerOptions {
  host?: string;
  videoId: string;
  width?: number | string;
  height?: number | string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?(e: YTEvent): void;
    onStateChange?(e: YTEvent<number>): void;
    onError?(e: YTEvent<number>): void;
    onAutoplayBlocked?(e: YTEvent): void;
  };
}

export interface YTNamespace { Player: new (el: HTMLElement, opts: YTPlayerOptions) => YTPlayer }

declare global {
  interface Window { YT?: YTNamespace & { loaded?: number }; onYouTubeIframeAPIReady?: () => void }
}

let loading: Promise<YTNamespace> | null = null;

/** Tải IFrame API (một lần cho cả trang). Lỗi / quá lâu → reject, lần sau gọi lại sẽ thử tải lại. */
export function loadYouTubeApi(timeoutMs = 15_000): Promise<YTNamespace> {
  if (window.YT?.Player && window.YT.loaded !== 0) return Promise.resolve(window.YT);
  if (loading) return loading;
  loading = new Promise<YTNamespace>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    let script: HTMLScriptElement | null = null;
    const fail = (why: string) => { clearTimeout(t); loading = null; script?.remove(); reject(new Error(why)); };
    const t = setTimeout(() => fail("Tải trình phát YouTube quá lâu"), timeoutMs);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(t);
      prev?.();
      if (window.YT?.Player) resolve(window.YT);
      else fail("Trình phát YouTube không có YT.Player");
    };
    script = document.createElement("script");
    script.src = YT_API_URL;
    script.async = true;
    script.onerror = () => fail("Không tải được trình phát YouTube (mạng chặn youtube.com?)");
    document.head.append(script);
  });
  return loading;
}

/**
 * Tham số trình phát: không điều khiển bằng bàn phím (phím WASD là để đi trong chợ), phát ngay trong trang trên iPhone,
 * gợi ý cuối video chỉ từ cùng kênh, không chú thích nổi.
 */
export function playerVars(controls: 0 | 1): Record<string, string | number> {
  return { controls, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, modestbranding: 1, fs: 0, origin: location.origin };
}

/**
 * Trang admin: thử link YouTube bằng chính trình phát xem trước (gắn vào `el`, video chỉ "cue", không phát).
 * null = nhúng được (trình phát báo CUED, hoặc sẵn sàng mà 2.5 s không lỗi); chuỗi = lý do (tắt nhúng, không tồn tại…).
 */
export function probeYouTube(el: HTMLElement, id: string, timeoutMs = 15_000): { result: Promise<string | null>; destroy(): void } {
  let player: YTPlayer | null = null;
  let destroyed = false;
  let settle: (r: string | null) => void = () => {};
  const result = new Promise<string | null>((resolve) => {
    let done = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    settle = (r) => { if (done) return; done = true; timers.forEach(clearTimeout); resolve(r); };
    timers.push(setTimeout(() => settle("Tải trình phát YouTube quá lâu, không chắc phát được. Kiểm tra lại link hoặc mạng."), timeoutMs));
    loadYouTubeApi(timeoutMs).then((YT) => {
      if (destroyed) return;
      const div = document.createElement("div");
      el.replaceChildren(div);
      player = new YT.Player(div, {
        host: YT_HOST, videoId: id, width: "100%", height: "100%", playerVars: playerVars(1),
        events: {
          onReady: () => { timers.push(setTimeout(() => settle(null), 2500)); },
          onStateChange: (e) => { if (e.data === YT_STATE.CUED) settle(null); },
          onError: (e) => settle(`${youTubeErrorText(e.data)} . Kiểm tra link, hoặc chọn video khác (nhiều video ca nhạc của hãng đĩa tắt nhúng).`),
        },
      });
    }, (e: Error) => settle(e.message));
  });
  return {
    result,
    destroy() {
      destroyed = true;
      settle("Đã hủy");
      try { player?.destroy(); } catch { /* iframe đã bị gỡ */ }
      player = null;
      el.replaceChildren();
    },
  };
}
