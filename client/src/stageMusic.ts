import type { StageMusic } from "../../shared/settings.ts";
import { musicPosition, musicVolume, resyncTarget } from "./stageSync.ts";

/**
 * Nhạc sân khấu phía client: một HTMLAudioElement phát link admin dán, lặp lại, cùng vị trí với mọi người
 * ((giờ server − startedAt) mod độ dài bài, tua lại nếu lệch > 1.5 s), âm lượng giảm theo khoảng cách tới sân khấu.
 *
 *  - Chỉ tải/phát khi người chơi cách sân khấu ≤ AUDIO_NEAR m (giữ tới AUDIO_FAR m); xa hơn, tắt nhạc hoặc bấm 🔇 thì
 *    dừng và giải phóng hẳn (không tốn băng thông cho người ở đầu chợ).
 *  - Trình duyệt chặn tự phát khi chưa có thao tác của người dùng: play() bị từ chối → báo `onBlocked(true)` (hiện gợi ý
 *    "Bấm để nghe nhạc sân khấu"), lần chạm/bấm phím đầu tiên sẽ thử phát lại.
 *  - CORS: link MP3 bất kỳ thường không có CORS nên hiệu ứng KHÔNG dựa vào phân tích âm thanh mà dùng nhịp tổng hợp
 *    (stageSync.beatAt). Thử tải với crossOrigin="anonymous"; được thì nối qua WebAudio (AnalyserNode) để `level()` có mức
 *    bass thật; lỗi thì tải lại không crossOrigin (vẫn nghe được, level() = null).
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
  /** Link không phát được (cả có lẫn không crossOrigin), thường do admin dán link trang web thay vì file nhạc. */
  onFailed?(url: string): void;
}

export class StageAudio {
  private music: StageMusic | null = null;
  private muted = false;
  private el: HTMLAudioElement | null = null;
  private blocked = false;
  private lastSync = 0;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private corsOk = false;
  private gestureBound = false;
  /** Link vừa lỗi: không tải lại liên tục mỗi lần tới gần (admin đổi link thì thử lại). */
  private failedUrl: string | null = null;
  /** Cho test / bảng đo. */
  readonly stats = { active: false, cors: false, blocked: false, src: "", resyncs: 0, drift: 0 };

  constructor(private readonly opts: StageAudioOptions) {}

  /** Cài đặt nhạc mới (từ catalog). Đổi link / thời điểm bật → phát lại từ vị trí chung. */
  setMusic(m: StageMusic | null) {
    const prev = this.music;
    this.music = m && m.playing && m.url && m.startedAt ? m : null;
    if (!this.music) { this.release(); return; }
    if (prev && (prev.url !== this.music.url || prev.startedAt !== this.music.startedAt)) this.release();
  }

  setMuted(v: boolean) {
    this.muted = v;
    if (v) this.release();
  }

  get playing(): boolean { return !!this.el && !this.el.paused; }

  /** Mức bass 0–1 khi có WebAudio (link có CORS); null = không có (dùng nhịp tổng hợp). */
  level(): number | null {
    if (!this.analyser || !this.bins || !this.el || this.el.paused) return null;
    this.analyser.getByteFrequencyData(this.bins);
    let s = 0;
    for (let i = 1; i < 7; i++) s += this.bins[i];
    return s / (6 * 255);
  }

  /** Mỗi khung hình: dist = khoảng cách người chơi tới sân khấu. */
  update(dist: number) {
    const m = this.music;
    if (!m || this.muted) return;
    if (!this.el) {
      if (dist > AUDIO_NEAR || m.url === this.failedUrl) return;
      this.create(true);
    } else if (dist > AUDIO_FAR) {
      this.release();
      return;
    }
    const el = this.el!;
    const vol = musicVolume(dist, m.volume);
    if (this.gain) this.gain.gain.value = vol;
    else if (Math.abs(el.volume - vol) > 0.005) el.volume = vol;
    const now = this.opts.now();
    if (now - this.lastSync > RESYNC_EVERY_MS && el.readyState >= 1 && !el.seeking && !el.paused) {
      this.lastSync = now;
      const expected = musicPosition(now, Date.parse(m.startedAt!), el.duration);
      if (expected !== null) this.stats.drift = Math.round((el.currentTime - expected) * 100) / 100;
      const target = resyncTarget(el.currentTime, expected, el.duration);
      if (target !== null) { el.currentTime = target; this.stats.resyncs++; }
    }
  }

  dispose() {
    this.release();
    void this.ctx?.close();
    this.ctx = null;
  }

  private create(cors: boolean) {
    const m = this.music!;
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
      const pos = musicPosition(this.opts.now(), Date.parse(m.startedAt!), el.duration);
      if (pos !== null) el.currentTime = pos;
      this.tryPlay();
    });
    el.addEventListener("error", () => {
      if (this.el !== el) return;
      // Có crossOrigin mà lỗi (thường do link không có CORS): thử lại không crossOrigin. Lỗi nữa thì thôi.
      this.drop(el);
      if (cors) this.create(false);
      else { console.warn("[stage] Không phát được nhạc sân khấu:", m.url); this.failedUrl = m.url; this.opts.onFailed?.(m.url!); }
    });
    el.src = m.url!;
    this.stats.active = true;
    this.stats.src = m.url!;
    this.stats.cors = cors;
  }

  private tryPlay() {
    const el = this.el;
    if (!el) return;
    el.play().then(() => {
      if (this.el !== el) return;
      this.setBlocked(false);
      // Có thể đã chờ một lúc (bị chặn tự phát): nhảy ngay tới vị trí chung.
      const m = this.music;
      const pos = m ? musicPosition(this.opts.now(), Date.parse(m.startedAt!), el.duration) : null;
      if (pos !== null && resyncTarget(el.currentTime, pos, el.duration) !== null) el.currentTime = pos;
      if (this.corsOk && !this.analyser) this.connectAnalyser(el);
    }).catch((e: DOMException) => {
      if (this.el !== el) return;
      if (e?.name === "NotAllowedError") { this.setBlocked(true); this.waitGesture(); }
    });
  }

  private setBlocked(v: boolean) {
    if (v === this.blocked) return;
    this.blocked = v;
    this.stats.blocked = v;
    this.opts.onBlocked(v);
  }

  /** Lần chạm / bấm phím đầu tiên (bất kỳ đâu) → thử phát lại. */
  private waitGesture() {
    if (this.gestureBound) return;
    this.gestureBound = true;
    const go = () => {
      this.gestureBound = false;
      for (const ev of ["pointerdown", "keydown", "touchend"]) removeEventListener(ev, go, true);
      if (this.ctx?.state === "suspended") void this.ctx.resume();
      this.tryPlay();
    };
    for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, go, true);
  }

  /** Bấm vào gợi ý "Bấm để nghe nhạc": chính là một thao tác người dùng. */
  resume() {
    if (this.ctx?.state === "suspended") void this.ctx.resume();
    this.tryPlay();
  }

  /**
   * Link có CORS và đã phát được (đã có thao tác người dùng): nối qua WebAudio để đọc mức bass.
   * Chỉ nối khi AudioContext chạy được, nếu không âm thanh đi qua context bị treo sẽ câm.
   */
  private connectAnalyser(el: HTMLAudioElement) {
    try {
      this.ctx ??= new AudioContext();
      const ctx = this.ctx;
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

  private release() {
    if (this.el) this.drop(this.el);
    this.el = null;
    // Nút nguồn WebAudio gắn chặt với element cũ: bỏ đồ thị, lần sau tạo lại.
    this.gain?.disconnect();
    this.analyser?.disconnect();
    this.gain = this.analyser = null;
    this.bins = null;
    this.stats.active = false;
    this.stats.src = "";
    this.setBlocked(false);
  }
}
