/**
 * Hàm thuần cho sân khấu: slide nào đang hiện, nhịp hiệu ứng, âm lượng theo khoảng cách, khi nào tua lại nhạc.
 * Mọi thứ tính từ GIỜ SERVER (api.ts serverNow) nên mọi người trong chợ thấy cùng slide, cùng nhịp đèn.
 */

/**
 * Slide đang hiện ở thời điểm nowMs (giờ server): chia trục thời gian từ epoch thành từng đoạn `seconds` giây,
 * nên ai mở trang lúc nào cũng thấy cùng slide, không cần server gửi gì thêm. -1 khi không có slide.
 */
export function slideIndex(nowMs: number, count: number, seconds: number): number {
  if (count <= 0 || !(seconds > 0)) return -1;
  const k = Math.floor(nowMs / (seconds * 1000));
  return ((k % count) + count) % count;
}

/** Nhịp tổng hợp (không cần phân tích âm thanh — link MP3 bất kỳ thường không có CORS). */
export const STAGE_BPM = 124;
const BEAT_MS = 60_000 / STAGE_BPM;
/** Mỗi đoạn 16 nhịp (4 ô nhịp) đổi kiểu quét đèn / bảng màu. */
export const BEATS_PER_SECTION = 16;

export interface BeatState {
  /** Số nhịp từ lúc bật nhạc (0, 1, 2…). */
  beat: number;
  /** 0→1 trong nhịp hiện tại. */
  phase: number;
  /** Lực "kick": 1 ngay đầu nhịp rồi tắt dần (nhịp đầu ô nhịp mạnh hơn). */
  kick: number;
  /** Hi-hat giữa hai nhịp (0→1). */
  hat: number;
  /** Đoạn 16 nhịp thứ mấy; quyết định kiểu hiệu ứng và bảng màu. */
  section: number;
  /** 0–3: kiểu quét đèn của đoạn này. */
  pattern: number;
  /** Chỉ số bảng màu (0–5). */
  palette: number;
  /** Độ "sung" của đoạn: 0.6–1 (đoạn thứ 4 mỗi chu kỳ là "drop" = 1). */
  energy: number;
  /** Thời gian từ lúc bật nhạc (giây), dùng cho chuyển động liên tục. */
  t: number;
}

export const newBeatState = (): BeatState => ({ beat: 0, phase: 0, kick: 0, hat: 0, section: 0, pattern: 0, palette: 0, energy: 0, t: 0 });

/** Băm số nguyên → 0..1 (ổn định, giống nhau trên mọi máy). */
export function hash01(n: number): number {
  let x = (n | 0) * 374761393 + 668265263;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Ghi nhịp ở thời điểm `elapsedMs` (giờ server − startedAt) vào `out` (không cấp phát). */
export function beatAt(elapsedMs: number, out: BeatState): BeatState {
  const e = Math.max(0, elapsedMs);
  const b = e / BEAT_MS;
  const beat = Math.floor(b);
  const phase = b - beat;
  const section = Math.floor(beat / BEATS_PER_SECTION);
  const drop = section % 4 === 3;
  out.beat = beat;
  out.phase = phase;
  out.section = section;
  out.pattern = Math.floor(hash01(section * 7 + 1) * 4);
  out.palette = Math.floor(hash01(section * 13 + 5) * 6);
  out.energy = drop ? 1 : 0.6 + 0.25 * hash01(section * 3 + 2);
  // Nhịp đầu ô nhịp mạnh nhất; đoạn drop thì nhịp nào cũng mạnh.
  const accent = beat % 4 === 0 || drop ? 1 : 0.72;
  out.kick = accent * Math.exp(-phase * 6.5);
  const hp = phase < 0.5 ? phase + 0.5 : phase - 0.5;
  out.hat = Math.exp(-hp * 14) * (phase >= 0.5 ? 1 : 0);
  out.t = e / 1000;
  return out;
}

// ---- Âm lượng theo khoảng cách ----
/** Trong bán kính này (m) nghe to nhất… */
export const MUSIC_NEAR = 14;
/** …xa hơn chừng này thì không nghe nữa. */
export const MUSIC_FAR = 60;

/** Âm lượng 0–1 ở khoảng cách `dist` tới sân khấu, nhân âm lượng admin đặt. */
export function musicVolume(dist: number, adminVolume: number): number {
  const v = Math.min(1, Math.max(0, adminVolume));
  if (!(dist >= 0) || dist <= MUSIC_NEAR) return v;
  if (dist >= MUSIC_FAR) return 0;
  const k = (MUSIC_FAR - dist) / (MUSIC_FAR - MUSIC_NEAR);
  return v * k * k;
}

// ---- Đồng bộ vị trí phát ----
/** Lệch quá chừng này (giây) so với vị trí chung thì tua lại. */
export const RESYNC_SECONDS = 1.5;

/**
 * Vị trí phát chung (giây) ở thời điểm nowMs: (giờ server − lúc bật) mod độ dài bài (nhạc lặp lại).
 * null khi chưa biết độ dài (chưa có metadata) hoặc là luồng trực tiếp (Infinity) → không tua.
 */
export function musicPosition(nowMs: number, startedAtMs: number, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(startedAtMs)) return null;
  const s = Math.max(0, (nowMs - startedAtMs) / 1000);
  return s % duration;
}

/**
 * Có cần tua không: trả về vị trí cần tua tới, hoặc null nếu đang lệch ít hơn `threshold` giây.
 * Lệch tính vòng (bài lặp): cuối bài và đầu bài coi là gần nhau.
 */
export function resyncTarget(current: number, expected: number | null, duration: number, threshold = RESYNC_SECONDS): number | null {
  if (expected === null || !Number.isFinite(current)) return null;
  let d = Math.abs(current - expected);
  if (Number.isFinite(duration) && duration > 0) d = Math.min(d, duration - d);
  return d > threshold ? expected : null;
}
