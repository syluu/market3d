import { youTubeErrorText } from "../../shared/musicLink.ts";
import { musicPosition, musicVolume, resyncTarget } from "./stageSync.ts";
import { loadYouTubeApi, playerVars, YT_HOST, YT_STATE, type YTPlayer } from "./youtubeApi.ts";
import type { BackendHost, MusicBackend } from "./stageMusic.ts";

/**
 * Nhạc sân khấu từ link YouTube: trình phát nhúng chính thức (IFrame Player API) đặt trong bảng nhỏ "🎵 Nhạc sân khấu"
 * ở góc màn hình — điều khoản YouTube yêu cầu trình phát phải nhìn thấy được (≥ 200×200 px, không bị che / giấu).
 *
 *  - Đồng bộ: khi đang phát và đã biết độ dài, tua tới (giờ server − startedAt) mod độ dài; cứ 2 s so lại, lệch > 1.5 s
 *    thì tua (stageSync). Hết bài (ENDED) → tua tới vị trí chung rồi phát tiếp (lặp như <audio loop>).
 *  - Âm lượng: setVolume(round(100 × musicVolume(khoảng cách, âm lượng admin))).
 *  - Tự phát bị chặn: gọi playVideo() mà sau 1.5 s vẫn chưa phát (UNSTARTED / CUED / PAUSED), YouTube báo
 *    onAutoplayBlocked, hoặc phát nhưng bị tắt tiếng tự động → báo bị chặn; lần bấm / chạm tiếp theo gọi lại playVideo()
 *    (và unMute) ngay trong sự kiện đó.
 *  - Bấm vào video làm nó tạm dừng → tự phát tiếp sau 0.4 s (nhạc sân khấu là phát chung; muốn im thì bấm 🔇).
 *  - Lỗi (2/5/100/101/150) → host.failed(lý do); StageAudio không thử lại link đó cho tới khi admin đổi link.
 *  - Hiệu ứng đèn vẫn dùng nhịp tổng hợp (không đọc được âm thanh trong iframe khác nguồn) → level() = null.
 */

/** Gọi playVideo() rồi mà sau chừng này ms vẫn chưa phát → coi như trình duyệt chặn tự phát. */
export const YT_START_GRACE_MS = 1500;
const RESYNC_EVERY_MS = 2000;

export type StartVerdict = "playing" | "pending" | "blocked";

/**
 * Sau khi gọi playVideo(): đã phát được chưa. Đang tải (BUFFERING) thì chờ (mạng chậm không phải bị chặn);
 * phát nhưng bị tắt tiếng (trình duyệt cho phát không tiếng) cũng tính là bị chặn — cần một lần bấm để bật tiếng.
 */
export function ytStartVerdict(state: number, msSincePlay: number, muted: boolean, graceMs = YT_START_GRACE_MS): StartVerdict {
  if (state === YT_STATE.PLAYING) return muted ? "blocked" : "playing";
  if (state === YT_STATE.BUFFERING) return "pending";
  return msSincePlay >= graceMs ? "blocked" : "pending";
}

/** Âm lượng trình phát YouTube (0–100, số nguyên) ở khoảng cách `dist` tới sân khấu. */
export const ytVolume = (dist: number, adminVolume: number) => Math.round(100 * musicVolume(dist, adminVolume));

export class YouTubeBackend implements MusicBackend {
  private player: YTPlayer | null = null;
  private ready = false;
  private disposed = false;
  /** performance.now() lúc gọi playVideo() gần nhất; null = không chờ kết quả. */
  private playAt: number | null = null;
  private lastSync = 0;
  private lastVol = -1;
  private state: number = YT_STATE.UNSTARTED;

  constructor(private readonly id: string, private readonly startedAtMs: number, private readonly host: BackendHost,
    private readonly mount: HTMLElement) {
    host.stats.kind = "youtube";
    host.panel(true);
    loadYouTubeApi().then((YT) => {
      if (this.disposed) return;
      const div = document.createElement("div");
      this.mount.replaceChildren(div);
      this.player = new YT.Player(div, {
        host: YT_HOST, videoId: id, width: "100%", height: "100%", playerVars: playerVars(0),
        events: {
          onReady: () => this.onReady(),
          onStateChange: (e) => this.onState(e.data),
          onError: (e) => { if (!this.disposed) host.failed(youTubeErrorText(e.data)); },
          onAutoplayBlocked: () => { if (!this.disposed) { this.playAt = null; host.setBlocked(true); } },
        },
      });
    }, (e: Error) => { if (!this.disposed) host.failed(e.message); });
  }

  get playing(): boolean { return this.ready && this.state === YT_STATE.PLAYING && !this.player!.isMuted(); }

  level(): number | null { return null; }

  update(dist: number) {
    const p = this.player;
    if (!p || !this.ready) return;
    const vol = ytVolume(dist, this.host.music().volume);
    if (vol !== this.lastVol) { p.setVolume(vol); this.lastVol = vol; }
    const st = this.host.stats;
    if (this.playAt !== null) {
      const v = ytStartVerdict(this.state, performance.now() - this.playAt, p.isMuted());
      if (v !== "pending") { this.playAt = null; this.host.setBlocked(v === "blocked"); }
    }
    if (this.state !== YT_STATE.PLAYING) return;
    const now = this.host.now();
    if (now - this.lastSync < RESYNC_EVERY_MS) return;
    this.lastSync = now;
    const duration = p.getDuration();
    const cur = p.getCurrentTime();
    st.duration = Math.round(duration * 10) / 10;
    st.position = Math.round(cur * 100) / 100;
    st.volume = p.getVolume(); // đọc lại từ trình phát (kiểm tra setVolume có tác dụng)
    if (p.getVideoData?.()?.isLive) return; // luồng trực tiếp: phát tiếp, không tua
    const expected = musicPosition(now, this.startedAtMs, duration);
    if (expected !== null) st.drift = Math.round((cur - expected) * 100) / 100;
    const target = resyncTarget(cur, expected, duration);
    if (target !== null) { p.seekTo(target, true); st.resyncs++; }
  }

  /** Gọi trong sự kiện bấm / chạm của người dùng. */
  resume() {
    const p = this.player;
    if (!p || !this.ready) return;
    if (p.isMuted()) p.unMute();
    this.play();
  }

  dispose() {
    this.disposed = true;
    try { this.player?.destroy(); } catch { /* iframe đã bị gỡ */ }
    this.player = null;
    this.mount.replaceChildren();
    this.host.panel(false);
  }

  private onReady() {
    if (this.disposed || !this.player) return;
    this.ready = true;
    this.host.stats.src = this.id;
    this.play();
  }

  private play() {
    this.player!.playVideo();
    this.playAt = performance.now();
  }

  private onState(s: number) {
    if (this.disposed || !this.player) return;
    this.state = s;
    this.host.stats.state = s;
    const p = this.player;
    if (s === YT_STATE.PLAYING) {
      // Vừa bắt đầu phát (lần đầu, sau khi bị chặn, sau quảng cáo…): đồng bộ ngay ở khung hình tới.
      this.lastSync = 0;
      if (!p.isMuted()) { this.playAt = null; this.host.setBlocked(false); }
    } else if (s === YT_STATE.PAUSED && this.playAt === null && !this.host.stats.blocked) {
      // Người xem bấm vào video (controls=0 nhưng bấm vẫn tạm dừng): nhạc sân khấu là "phát chung" nên phát tiếp
      // (rồi tự tua về vị trí chung). Muốn im thì bấm 🔇.
      setTimeout(() => { if (!this.disposed && this.state === YT_STATE.PAUSED && this.playAt === null) this.play(); }, 400);
    } else if (s === YT_STATE.ENDED) {
      // Lặp lại: nhảy tới vị trí chung (thường là gần đầu bài) rồi phát tiếp.
      const d = p.getDuration();
      const pos = musicPosition(this.host.now(), this.startedAtMs, d);
      p.seekTo(pos !== null && pos < d - 1 ? pos : 0, true);
      p.playVideo();
    }
  }
}
