import { randomUUID } from "node:crypto";
import type { Sql } from "../db/index.ts";
import { loadSettings, saveSettings, settingVersions } from "../settings.ts";
import { SETTING_FIELDS } from "../../shared/settings.ts";
import {
  formatBytes, isStageAudioPath, sniffAudio, STAGE_AUDIO_DIR, STAGE_AUDIO_MAX_BYTES, STAGE_TRACK_DURATION_MAX,
  STAGE_TRACKS_MAX, cleanTrackTitle, stageAudioType, type StageTrack,
} from "../../shared/stageAudio.ts";
import { PUBLIC_BUCKET, type ImageStore } from "../imageStore.ts";
import { ValidationError } from "../validate.ts";
import { ConflictError, TooLargeError } from "./errors.ts";

/**
 * Thư viện nhạc sân khấu (admin upload file MP3 / M4A / OGG / WAV từ máy, không chuyển mã):
 *  1. POST /api/admin/stage/audio/uploads { name, size, type } → kiểm tra đuôi / MIME / cỡ (≤ 20 MB), thư viện chưa đầy
 *     → signed upload URL tới bucket public-images ở `stage-audio/{uuid}.{đuôi}` (+ MIME chuẩn để trình duyệt gửi kèm);
 *  2. trình duyệt PUT thẳng file lên Storage (có tiến độ);
 *  3. POST …/confirm { path, title?, durationSec? } → file có thật, ≤ 20 MB, vài byte đầu đúng là file âm thanh cùng loại
 *     với đuôi (sai thì xóa file) → thêm vào `stageTracks` trong market_settings và trả thư viện mới.
 * Đổi tên / xóa bài đi qua PUT /api/admin/settings (mergeTrackEdits). File không còn trong thư viện (xóa bài, upload rồi bỏ
 * dở) bị job dọn file mồ côi xóa sau 24 giờ (cleanup.ts → referencedStageAudio).
 */

export interface AudioUploadTicket {
  path: string;
  uploadUrl: string;
  /** MIME chuẩn để gửi kèm file (bucket chỉ nhận các loại đã khai báo). */
  contentType: string;
  /** Chỉ có khi kho là S3/MinIO: field của presigned POST. */
  uploadFields?: Record<string, string>;
}

/** Kiểm tra body xin vé upload. Quá cỡ → TooLargeError (413). */
export function parseAudioUploadRequest(body: unknown): { ext: string; mime: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const { name, size, type } = b;
  if (typeof name !== "string" || !name.trim() || name.length > 255) throw new ValidationError("Tên file không hợp lệ");
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) throw new ValidationError("Cỡ file không hợp lệ");
  if (size > STAGE_AUDIO_MAX_BYTES) throw new TooLargeError(`File nhạc lớn hơn ${formatBytes(STAGE_AUDIO_MAX_BYTES)}`);
  if (type !== undefined && typeof type !== "string") throw new ValidationError("Kiểu file không hợp lệ");
  const t = stageAudioType(name, type ?? "");
  if (!t) throw new ValidationError("Chỉ nhận file nhạc .mp3, .m4a, .ogg hoặc .wav");
  return t;
}

export async function createStageAudioUpload(sql: Sql, store: ImageStore, body: unknown): Promise<AudioUploadTicket> {
  const t = parseAudioUploadRequest(body);
  if ((await loadSettings(sql)).stageTracks.length >= STAGE_TRACKS_MAX) {
    throw new ValidationError(`Thư viện nhạc đã đủ ${STAGE_TRACKS_MAX} bài, xóa bớt bài cũ trước`);
  }
  const path = `${STAGE_AUDIO_DIR}${randomUUID()}.${t.ext}`;
  const { url, fields } = await store.createSignedUpload(PUBLIC_BUCKET, path, { maxBytes: STAGE_AUDIO_MAX_BYTES, contentType: t.mime });
  return { path, uploadUrl: url, contentType: t.mime, ...(fields ? { uploadFields: fields } : {}) };
}

function parseConfirm(body: unknown): { path: string; title: string | null; durationSec?: number } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isStageAudioPath(b.path)) throw new ValidationError("Đường dẫn file nhạc không hợp lệ");
  let title: string | null = null;
  if (b.title !== undefined && b.title !== null && b.title !== "") {
    if (typeof b.title !== "string" || b.title.length > 300) throw new ValidationError("Tên bài không hợp lệ");
    title = cleanTrackTitle(b.title) || null; // dài quá thì cắt (mặc định là tên file, admin sửa sau)
  }
  let durationSec: number | undefined;
  const d = b.durationSec;
  if (typeof d === "number" && Number.isFinite(d) && d > 0 && d <= STAGE_TRACK_DURATION_MAX) durationSec = Math.round(d * 10) / 10;
  return { path: b.path, title, durationSec };
}

/** Trình duyệt đã PUT xong: kiểm tra file rồi thêm vào thư viện. Trả về thư viện mới. */
export async function confirmStageAudioUpload(sql: Sql, store: ImageStore, body: unknown, actor: string | null): Promise<{ track: StageTrack; tracks: StageTrack[] }> {
  const { path, title, durationSec } = parseConfirm(body);
  const size = await store.size(PUBLIC_BUCKET, path);
  if (size === null) throw new ValidationError("File nhạc chưa upload xong, thử lại");
  const drop = async (e: Error): Promise<never> => { await store.remove(PUBLIC_BUCKET, [path]); throw e; };
  if (size > STAGE_AUDIO_MAX_BYTES) return drop(new TooLargeError(`File nhạc lớn hơn ${formatBytes(STAGE_AUDIO_MAX_BYTES)}`));
  // Nhận dạng bằng vài byte đầu (đọc được thì mới kiểm; bucket cũng chỉ nhận MIME âm thanh / ảnh).
  const head = await store.readStart(PUBLIC_BUCKET, path, 16);
  const ext = path.slice(path.lastIndexOf(".") + 1);
  if (head && head.length >= 4) {
    const kind = sniffAudio(head);
    if (kind !== ext) return drop(new ValidationError(`File không phải file nhạc .${ext} hợp lệ`));
  }
  // Đọc thư viện rồi ghi kèm phiên bản đã đọc: hai bài xác nhận cùng lúc (hoặc admin khác vừa đổi tên / xóa bài) thì
  // lần ghi sau bị ConflictError → đọc lại và thử lại, không bài nào bị mất.
  for (let attempt = 0; ; attempt++) {
    const expected = { stageTracks: (await settingVersions(sql)).stageTracks };
    const settings = await loadSettings(sql);
    const existing = settings.stageTracks.find((t) => t.path === path);
    if (existing) return { track: existing, tracks: settings.stageTracks };
    if (settings.stageTracks.length >= STAGE_TRACKS_MAX) return drop(new ValidationError(`Thư viện nhạc đã đủ ${STAGE_TRACKS_MAX} bài`));
    const track: StageTrack = { path, title: title ?? "Bài hát", size, ...(durationSec !== undefined ? { durationSec } : {}) };
    const next = SETTING_FIELDS.stageTracks.parse([...settings.stageTracks, track]);
    if (!next.ok) return drop(new ValidationError(next.error));
    try {
      const saved = await saveSettings(sql, { stageTracks: next.value }, actor, expected);
      return { track, tracks: saved.stageTracks };
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      if (attempt >= 2) return drop(e);
    }
  }
}

/**
 * File nhạc còn dùng: bài trong thư viện + bài nhạc đang chọn (phòng hờ), đọc thẳng từ market_settings.
 * Giá trị stage_tracks hỏng (không phải mảng) → throw: thà không dọn còn hơn xóa nhầm cả thư viện.
 */
export async function referencedStageAudio(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ key: string; value: unknown }[]>`
    select key, value from market_settings where key in ('stage_tracks', 'stage_music')`;
  const by = new Map(rows.map((r) => [r.key, r.value]));
  const out = new Set<string>();
  const tracks = by.get("stage_tracks");
  if (tracks !== undefined && !Array.isArray(tracks)) throw new Error("Cài đặt stage_tracks không phải mảng, bỏ qua dọn file nhạc");
  for (const t of (tracks ?? []) as { path?: unknown }[]) if (isStageAudioPath(t?.path)) out.add(t.path);
  const url = (by.get("stage_music") as { url?: unknown } | undefined)?.url;
  if (isStageAudioPath(url)) out.add(url);
  return out;
}
