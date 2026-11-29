/**
 * Thư viện nhạc sân khấu: file âm thanh admin tải lên từ máy (không chuyển mã) vào bucket public-images ở
 * `stage-audio/{uuid}.{đuôi}`. Trong cài đặt, bài trong thư viện được tham chiếu bằng ĐƯỜNG DẪN (giống ảnh slide `stage/…`),
 * không phải URL đầy đủ: client ghép với imageBaseUrl, server chỉ nhận đường dẫn đúng mẫu dưới đây (không nhận đường dẫn lạ).
 * Hàm thuần, dùng chung cho server, trang admin và client trong chợ.
 */

export const STAGE_AUDIO_DIR = "stage-audio/";
/** Cỡ tối đa một file nhạc (20 MB ≈ 15–20 phút MP3 128–160 kbps). */
export const STAGE_AUDIO_MAX_BYTES = 20 * 1024 * 1024;
export const STAGE_TRACKS_MAX = 20;
export const STAGE_TRACK_TITLE_MAX = 80;
/** Độ dài bài tối đa nhận trong cài đặt (giây) — chỉ để hiện, không ảnh hưởng phát. */
export const STAGE_TRACK_DURATION_MAX = 24 * 3600;

/** Kiểu file nhận: đuôi → MIME chuẩn (gửi lên Storage) + các MIME trình duyệt hay báo cho cùng loại file. */
export const STAGE_AUDIO_TYPES = [
  { ext: "mp3", mime: "audio/mpeg", aliases: ["audio/mp3", "audio/mpeg3", "audio/x-mpeg", "audio/x-mp3"] },
  { ext: "m4a", mime: "audio/mp4", aliases: ["audio/x-m4a", "audio/m4a", "audio/aac", "audio/x-aac"] },
  { ext: "ogg", mime: "audio/ogg", aliases: ["application/ogg", "audio/vorbis", "audio/opus", "audio/x-ogg"] },
  { ext: "wav", mime: "audio/wav", aliases: ["audio/x-wav", "audio/wave", "audio/vnd.wave"] },
] as const;
export type StageAudioExt = (typeof STAGE_AUDIO_TYPES)[number]["ext"];

/** Mọi MIME có thể gặp (để đặt allowedMimeTypes của bucket). */
export const STAGE_AUDIO_MIMES: string[] = STAGE_AUDIO_TYPES.flatMap((t) => [t.mime, ...t.aliases]);
/** Cho thẻ <input type="file" accept>. */
export const STAGE_AUDIO_ACCEPT = [...STAGE_AUDIO_TYPES.map((t) => `.${t.ext}`), ...STAGE_AUDIO_MIMES].join(",");

/** File nhạc đã upload: `stage-audio/{uuid}.{mp3|m4a|ogg|wav}`. */
export const STAGE_AUDIO_RE = /^stage-audio\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|m4a|ogg|wav)$/;
export const isStageAudioPath = (p: unknown): p is string => typeof p === "string" && STAGE_AUDIO_RE.test(p);

/** Một bài trong thư viện. */
export interface StageTrack {
  path: string;
  /** Tên hiện cho admin (mặc định lấy từ tên file), ≤ STAGE_TRACK_TITLE_MAX ký tự. */
  title: string;
  /** Byte, do server đo lúc xác nhận upload. */
  size: number;
  /** Độ dài bài (giây) trình duyệt admin đọc được lúc tải lên; không có thì thôi. */
  durationSec?: number;
}

/**
 * Loại file theo tên + MIME trình duyệt báo: đuôi phải là một trong các đuôi nhận; MIME rỗng (một số trình duyệt / hệ điều
 * hành không biết) thì theo đuôi, có MIME thì phải khớp loại của đuôi. null = không nhận.
 */
export function stageAudioType(name: string, mime: string): { ext: StageAudioExt; mime: string } | null {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name.trim())?.[1]?.toLowerCase();
  const t = STAGE_AUDIO_TYPES.find((x) => x.ext === ext);
  if (!t) return null;
  const m = mime.trim().toLowerCase().split(";")[0];
  if (m && m !== t.mime && !(t.aliases as readonly string[]).includes(m)) return null;
  return { ext: t.ext, mime: t.mime };
}

/** Làm sạch tên bài: bỏ ký tự điều khiển / vô hình / đổi chiều chữ (như kiểm tra chữ của cài đặt), `_` thành khoảng trắng, gộp khoảng trắng, NFC, cắt còn STAGE_TRACK_TITLE_MAX ký tự. */
export function cleanTrackTitle(raw: string): string {
  const t = raw.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  return [...t].slice(0, STAGE_TRACK_TITLE_MAX).join("").trim();
}

/** Tên bài mặc định từ tên file: bỏ thư mục và đuôi rồi làm sạch; rỗng → "Bài hát". */
export function trackTitleFromFilename(name: string): string {
  return cleanTrackTitle(name.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{2,5}$/i, "")) || "Bài hát";
}

/**
 * Nhận dạng file âm thanh từ vài byte đầu (đủ 12 byte): MP3 (thẻ ID3 hoặc khung MPEG 0xFFEx), M4A (hộp `ftyp`),
 * OGG (`OggS`), WAV (`RIFF….WAVE`). null = không giống file âm thanh nào nhận.
 */
export function sniffAudio(b: Uint8Array): StageAudioExt | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 3 && ascii(0, 3) === "ID3") return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return "mp3";
  if (b.length >= 8 && ascii(4, 8) === "ftyp") return "m4a";
  if (b.length >= 4 && ascii(0, 4) === "OggS") return "ogg";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  return null;
}

/** "3,4 MB" / "820 KB". */
export function formatBytes(n: number): string {
  return n >= 1024 * 1024
    ? `${(n / (1024 * 1024)).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;
}
