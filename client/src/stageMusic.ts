import type { StageMusic } from "../../shared/settings.ts";
import { musicSource } from "../../shared/musicLink.ts";
import { musicPosition, musicVolume, resyncTarget } from "./stageSync.ts";
import { YouTubeBackend } from "./stageYouTube.ts";

/**
 * Nhạc sân khấu phía client. StageAudio chọn một trong hai cách phát theo link admin dán, cùng một giao diện
 * (MusicBackend), cùng vị trí với mọi người ((giờ server − startedAt) mod độ dài bài, tua lại nếu lệch > 1.5 s),
 * âm lượng giảm theo khoảng cách tới sân khấu:
 *  - link file âm thanh, hoặc bài trong thư viện nhạc đã upload (`stage-audio/…`, URL = imageBaseUrl + đường dẫn) →
 *    HtmlAudioBackend (HTMLAudioElement, lặp lại; không có bảng video);
 *  - link YouTube → YouTubeBackend (stageYouTube.ts: trình phát nhúng chính thức, hiện trong bảng nhỏ ở góc màn hình).
 *
 *  - Chỉ tải/phát khi người chơi cách sân khấu ≤ AUDIO_NEAR m (giữ tới AUDIO_FAR m); xa hơn, tắt nhạc hoặc bấm 🔇 thì
 *    dừng và giải phóng hẳn (không tốn băng thông cho người ở đầu chợ; trình phát YouTube bị gỡ khỏi trang).
 *  - Trình duyệt chặn tự phát khi chưa có thao tác của người dùng → báo `onBlocked(true)` (hiện gợi ý
 *    "Bấm để nghe nhạc sân khấu"), lần chạm/bấm phím đầu tiên sẽ thử phát lại ngay trong sự kiện đó.
 *  - Link lỗi (không phải file nhạc, video YouTube tắt nhúng / không tồn tại…) → `onFailed(url, lý do)`, không thử lại
 *    cho tới khi admin đổi link.
 *  - CORS (chỉ <audio>): link MP3 bất kỳ thường không có CORS nên hiệu ứng KHÔNG dựa vào phân tích âm thanh mà dùng nhịp
 *    tổng hợp (stageSync.beatAt). Thử tải với crossOrigin="anonymous"; được thì nối qua WebAudio (AnalyserNode) để
 *    `level()` có mức bass thật; lỗi thì tải lại không crossOrigin (vẫn nghe được, level() = null). YouTube: luôn null.
 *    Bài trong thư viện nằm ở bucket public của Supabase Storage — trả `Access-Control-Allow-Origin: *` nên đi được đường
 *    WebAudio (bass thật cho đèn); vẫn giữ đường dự phòng nếu CDN đổi.
 */

/** Trong bán kính này (m) mới tải nhạc… */
export const AUDIO_NEAR = 70;
/** …và giữ tới chừng này mới giải phóng. */
export const AUDIO_FAR = 82;
const RESYNC_EVERY_MS = 2000;

export interface StageAudioOptions {
  /** Phát bị chặn (cần một lần bấm) / đã phát được. */
  onBlocked(blocked: boolean): void;
  /** Giờ server (ms). */
  now(): number;
  /** URL gốc bucket public (appConfig.imageBaseUrl) để phát bài trong thư viện (`stage-audio/…`). */
  imageBase?: string;
  /** Link không phát được: lý do tiếng Việt (vd. không phải file nhạc, video tắt nhúng). */
  onFailed?(url: string, reason: string): void;
  /**
   * Chỗ đặt trình phát YouTube (trong bảng "Nhạc sân khấu") và hàm hiện / ẩn bảng đó. Không có → link YouTube báo lỗi.
   * onChip: hiện / ẩn nút "🎵 Mở nhạc sân khấu" — khi người xem đã thu gọn bảng (= tắt tiếng) mà nhạc YouTube đang bật
   * và họ đang trong tầm nghe (reopenChipVisible).
   */
  youtube?: { mount: HTMLElement; onPanel(visible: boolean): void; onChip?(visible: boolean): void };
}

export interface AudioStats {
  active: boolean;
  /** Cách phát đang dùng. */
  kind: "" | "audio" | "youtube";
  cors: boolean;
  /** Đang phát bài trong thư viện nhạc đã upload. */
  track: boolean;
  blocked: boolean;
  /** Link <audio> / mã video YouTube. */
  src: string;
  resyncs: number;
  /** Lệch so với vị trí chung (giây, lần so gần nhất). */
  drift: number;
  /** Vị trí phát (giây) và độ dài bài lần so gần nhất. */
  position: number;
  duration: number;
  /** Âm lượng đang đặt 0–100. */
  volume: number;
  /** YouTube: YT.PlayerState gần nhất (-1 chưa phát, 1 đang phát, 2 tạm dừng, 3 đang tải, 5 đã cue). */
  state: number;
}

/** Thứ StageAudio đưa cho mỗi cách phát. */
export interface BackendHost {
  now(): number;
  music(): StageMusic;
  setBlocked(blocked: boolean): void;
  failed(reason: string): void;
  /** Hiện / ẩn bảng trình phát YouTube. */
  panel(visible: boolean): void;
  readonly stats: AudioStats;
}

/** Một cách phát nhạc (HTML audio / YouTube). Tạo ra là bắt đầu tải; dispose() dừng và giải phóng hẳn. */
export interface MusicBackend {
  /** Mỗi khung hình: dist = khoảng cách tới sân khấu. */
  update(dist: number): void;
  /** Thử phát lại — gọi trong sự kiện bấm / chạm của người dùng. */
  resume(): void;
  /** Mức bass 0–1 nếu đọc được âm thanh, null = dùng nhịp tổng hợp. */
  level(): number | null;
  readonly playing: boolean;
  dispose(): void;
}

/** Cách phát cho một link: "youtube" | "audio". */
export const backendKind = (url: string) => musicSource(url).kind;

/**
 * Có hiện nút "🎵 Mở nhạc sân khấu" không: chỉ khi nhạc YouTube đang bật, người xem đã thu gọn trình phát (thu gọn = tắt
 * tiếng), link không lỗi và đang trong tầm nghe (vào ≤ AUDIO_NEAR, giữ tới AUDIO_FAR — cùng tầm với trình phát).
 */
export function reopenChipVisible(shown: boolean, s: { youtube: boolean; muted: boolean; failed: boolean; dist: number }): boolean {
  if (!s.youtube || !s.muted || s.failed) return false;
  return s.dist <= (shown ? AUDIO_FAR : AUDIO_NEAR);
}

const emptyStats = (): AudioStats => ({
  active: false, kind: "", cors: false, track: false, blocked: false, src: "", resyncs: 0, drift: 0, position: 0, duration: 0, volume: 0, state: -1,
});

export class StageAudio {
  private music: StageMusic | null = null;
  private muted = false;
  private backend: MusicBackend | null = null;
  private blocked = false;
  private gestureBound = false;
  /** Link vừa lỗi: không tải lại liên tục mỗi lần tới gần (admin đổi link thì thử lại). */
  private failedUrl: string | null = null;
  /** Nút "Mở nhạc sân khấu" đang hiện. */
  private chip = false;
  /** Cho test / bảng đo. */
  readonly stats: AudioStats = emptyStats();
  private readonly host: BackendHost;

  constructor(private readonly opts: StageAudioOptions) {
    this.host = {
      now: () => this.opts.now(),
      music: () => this.music!,
      setBlocked: (b) => this.setBlocked(b),
      failed: (reason) => this.fail(reason),
      panel: (v) => this.opts.youtube?.onPanel(v),
      stats: this.stats,
    };
  }

  /** Cài đặt nhạc mới (từ catalog). Đổi link / thời điểm bật → phát lại từ vị trí chung. */
  setMusic(m: StageMusic | null) {
    const prev = this.music;
    this.music = m && m.playing && m.url && m.startedAt ? m : null;
    if (!this.music) { this.release(); this.setChip(false); return; }
    if (prev && (prev.url !== this.music.url || prev.startedAt !== this.music.startedAt)) this.release();
  }

  /** Tắt tiếng = với link YouTube cũng là "thu gọn": gỡ trình phát, ẩn bảng (không bao giờ phát ẩn). */
  setMuted(v: boolean) {
    this.muted = v;
    if (v) this.release();
    else this.setChip(false);
  }

  get playing(): boolean { return !!this.backend?.playing; }

  /** Đang có trình phát YouTube (đã tạo, trong tầm nghe, không tắt tiếng): lớp phủ có thể đưa nó lên màn hình sân khấu. */
  get youtubeOn(): boolean { return this.backend instanceof YouTubeBackend; }

  /** Mức bass 0–1 khi có WebAudio (link <audio> có CORS); null = không có (dùng nhịp tổng hợp). */
  level(): number | null { return this.backend?.level() ?? null; }

  /** Mỗi khung hình: dist = khoảng cách người chơi tới sân khấu. */
  update(dist: number) {
    const m = this.music;
    this.setChip(!!m && reopenChipVisible(this.chip, {
      youtube: backendKind(m.url!) === "youtube", muted: this.muted, failed: m.url === this.failedUrl, dist,
    }));
    if (!m || this.muted) return;
    if (!this.backend) {
      if (dist > AUDIO_NEAR || m.url === this.failedUrl) return;
      this.create(m);
      if (!this.backend) return;
    } else if (dist > AUDIO_FAR) {
      this.release();
      return;
    }
    this.backend!.update(dist);
  }

  /** Bấm vào gợi ý "Bấm để nghe nhạc": chính là một thao tác người dùng. */
  resume() { this.backend?.resume(); }

  dispose() {
    this.release();
    HtmlAudioBackend.closeContext();
  }

  private create(m: StageMusic) {
    const src = musicSource(m.url!, this.opts.imageBase ?? "");
    Object.assign(this.stats, emptyStats(), {
      active: true, kind: src.kind, src: src.kind === "youtube" ? src.id : src.url, track: src.kind === "audio" && !!src.track,
    });
    const startedAtMs = Date.parse(m.startedAt!);
    if (src.kind === "youtube") {
      if (!this.opts.youtube) { this.fail("Trang này không có chỗ hiện trình phát YouTube"); return; }
      this.backend = new YouTubeBackend(src.id, startedAtMs, this.host, this.opts.youtube.mount);
    } else {
      this.backend = new HtmlAudioBackend(src.url, startedAtMs, this.host);
    }
  }

  private setChip(v: boolean) {
    if (v === this.chip) return;
    this.chip = v;
    this.opts.youtube?.onChip?.(v);
  }

  private fail(reason: string) {
    const url = this.music?.url;
    if (!url) return;
    console.warn("[stage] Không phát được nhạc sân khấu:", url, reason);
    this.failedUrl = url;
    this.release();
    this.opts.onFailed?.(url, reason);
  }

  private setBlocked(v: boolean) {
    if (v === this.blocked) return;
    this.blocked = v;
    this.stats.blocked = v;
    this.opts.onBlocked(v);
    if (v) this.waitGesture();
  }

  /** Lần chạm / bấm phím đầu tiên (bất kỳ đâu trong trang) → thử phát lại, ngay trong sự kiện đó. */
  private waitGesture() {
    if (this.gestureBound) return;
    this.gestureBound = true;
    const go = () => {
      this.gestureBound = false;
      for (const ev of ["pointerdown", "keydown", "touchend"]) removeEventListener(ev, go, true);
      if (this.blocked) this.backend?.resume();
    };
    for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, go, true);
  }

  private release() {
    const b = this.backend;
    this.backend = null;
    b?.dispose();
    this.stats.active = false;
    this.stats.src = "";
    this.stats.kind = "";
    this.setBlocked(false);
  }
}

/** Link file âm thanh: một HTMLAudioElement lặp lại; có CORS thì nối WebAudio để đọc mức bass. */
class HtmlAudioBackend implements MusicBackend {
  /** Một AudioContext cho cả trang (tạo lần đầu cần, đóng khi StageAudio.dispose). */
  private static ctx: AudioContext | null = null;
  private el: HTMLAudioElement | null = null;
  private lastSync = 0;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private corsOk = false;

  static closeContext() {
    void HtmlAudioBackend.ctx?.close();
    HtmlAudioBackend.ctx = null;
  }

  constructor(private readonly url: string, private readonly startedAtMs: number, private readonly host: BackendHost) {
    this.create(true);
  }

  get playing(): boolean { return !!this.el && !this.el.paused; }

  level(): number | null {
    if (!this.analyser || !this.bins || !this.el || this.el.paused) return null;
    this.analyser.getByteFrequencyData(this.bins);
    let s = 0;
    for (let i = 1; i < 7; i++) s += this.bins[i];
    return s / (6 * 255);
  }

  update(dist: number) {
    const el = this.el;
    if (!el) return;
    const vol = musicVolume(dist, this.host.music().volume);
    if (this.gain) this.gain.gain.value = vol;
    else if (Math.abs(el.volume - vol) > 0.005) el.volume = vol;
    const st = this.host.stats;
    st.volume = Math.round(vol * 100);
    const now = this.host.now();
    if (now - this.lastSync > RESYNC_EVERY_MS && el.readyState >= 1 && !el.seeking && !el.paused) {
      this.lastSync = now;
      const expected = musicPosition(now, this.startedAtMs, el.duration);
      st.position = Math.round(el.currentTime * 100) / 100;
      st.duration = Math.round(el.duration * 10) / 10;
      if (expected !== null) st.drift = Math.round((el.currentTime - expected) * 100) / 100;
      const target = resyncTarget(el.currentTime, expected, el.duration);
      if (target !== null) { el.currentTime = target; st.resyncs++; }
    }
  }

  resume() {
    const ctx = HtmlAudioBackend.ctx;
    if (ctx?.state === "suspended") void ctx.resume();
    this.tryPlay();
  }

  dispose() {
    if (this.el) this.drop(this.el);
    this.el = null;
    // Nút nguồn WebAudio gắn chặt với element cũ: bỏ đồ thị.
    this.gain?.disconnect();
    this.analyser?.disconnect();
    this.gain = this.analyser = null;
    this.bins = null;
  }

  private create(cors: boolean) {
    const el = new Audio();
    this.el = el;
    this.corsOk = false;
    el.loop = true;
    el.preload = "auto";
    el.volume = 0;
    if (cors) el.crossOrigin = "anonymous";
    el.addEventListener("loadedmetadata", () => {
      if (this.el !== el) return;
      if (cors) this.corsOk = true;
      const pos = musicPosition(this.host.now(), this.startedAtMs, el.duration);
      if (pos !== null) el.currentTime = pos;
      this.tryPlay();
    });
    el.addEventListener("error", () => {
      if (this.el !== el) return;
      // Có crossOrigin mà lỗi (thường do link không có CORS): thử lại không crossOrigin. Lỗi nữa thì thôi.
      this.drop(el);
      if (cors) this.create(false);
      else this.host.failed("link admin đặt không phải file nhạc");
    });
    el.src = this.url;
    this.host.stats.cors = cors;
  }

  private tryPlay() {
    const el = this.el;
    if (!el) return;
    el.play().then(() => {
      if (this.el !== el) return;
      this.host.setBlocked(false);
      // Có thể đã chờ một lúc (bị chặn tự phát): nhảy ngay tới vị trí chung.
      const pos = musicPosition(this.host.now(), this.startedAtMs, el.duration);
      if (pos !== null && resyncTarget(el.currentTime, pos, el.duration) !== null) el.currentTime = pos;
      if (this.corsOk && !this.analyser) this.connectAnalyser(el);
    }).catch((e: DOMException) => {
      if (this.el !== el) return;
      if (e?.name === "NotAllowedError") this.host.setBlocked(true);
    });
  }

  /**
   * Link có CORS và đã phát được (đã có thao tác người dùng): nối qua WebAudio để đọc mức bass.
   * Chỉ nối khi AudioContext chạy được, nếu không âm thanh đi qua context bị treo sẽ câm.
   */
  private connectAnalyser(el: HTMLAudioElement) {
    try {
      HtmlAudioBackend.ctx ??= new AudioContext();
      const ctx = HtmlAudioBackend.ctx;
      const connect = () => {
        if (this.el !== el || ctx.state !== "running" || this.analyser) return;
        const src = ctx.createMediaElementSource(el);
        this.gain = ctx.createGain();
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.bins = new Uint8Array(this.analyser.frequencyBinCount);
        src.connect(this.analyser);
        this.analyser.connect(this.gain);
        this.gain.connect(ctx.destination);
        this.gain.gain.value = el.volume;
        el.volume = 1;
      };
      if (ctx.state === "running") connect();
      else void ctx.resume().then(connect, () => {});
    } catch (e) {
      console.warn("[stage] Không dùng được WebAudio, dùng nhịp tổng hợp:", e);
    }
  }

  private drop(el: HTMLAudioElement) {
    el.pause();
    el.removeAttribute("src");
    el.load();
    if (this.el === el) this.el = null;
  }
}
