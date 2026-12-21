/**
 * Cài đặt chung của chợ (admin đổi ở /admin → Cài đặt), lưu ở bảng market_settings (mỗi cài đặt một dòng jsonb).
 * Phần `public` được gửi cho mọi người trong catalog (`Catalog.settings`), nên đổi cài đặt = catalog đổi version
 * → mọi client tải lại catalog sau ~1 giây, không cần tải lại trang.
 *
 * Thêm một cài đặt mới:
 *  1. thêm trường vào MarketSettings + DEFAULT_SETTINGS;
 *  2. thêm một dòng vào SETTING_FIELDS: tên khóa trong DB (snake_case), có công khai không, hàm kiểm tra;
 *  3. client đọc catalog.settings.<trường> (main.ts: settingsChanged → chỉ dựng lại phần liên quan).
 * Không cần migration: khóa chưa có dòng trong DB thì dùng giá trị mặc định; giá trị hỏng trong DB cũng về mặc định.
 */

import { musicLinkProblem, parseYouTubeId, youTubeWatchUrl } from "./musicLink.ts";
import {
  isStageAudioPath, STAGE_AUDIO_MAX_BYTES, STAGE_TRACK_DURATION_MAX, STAGE_TRACK_TITLE_MAX, STAGE_TRACKS_MAX, type StageTrack,
} from "./stageAudio.ts";
import { parsePaymentInfo, type PaymentInfo } from "./orders.ts";
import { CHAIN_GAP_SEC, RESULT_SEC } from "./auction.ts";
import { parseChatWebhook } from "./notify.ts";
import { parseEvents, type MarketEvent } from "./events.ts";
import { DEFAULT_TAROT_AI_LIMIT, TAROT_AI_DEFAULT_MODEL, TAROT_MODEL_RE, parseTarotLimit, type TarotAiLimit } from "./tarotAi.ts";

export type { StageTrack } from "./stageAudio.ts";

export const GATE_THEMES = [
  { id: "default", label: "Mặc định" },
  { id: "christmas", label: "Giáng sinh" },
  { id: "tet", label: "Năm mới / Tết" },
  { id: "midautumn", label: "Trung thu" },
] as const;
export type GateTheme = (typeof GATE_THEMES)[number]["id"];

export function isGateTheme(v: unknown): v is GateTheme {
  return typeof v === "string" && GATE_THEMES.some((t) => t.id === v);
}

export const GATE_TITLE_MAX = 40;

// ---- Sân khấu cuối chợ: màn hình lớn (slide) và nhạc ----

export const STAGE_SLIDES_MAX = 10;
export const STAGE_SLIDE_TITLE_MAX = 60;
export const STAGE_SLIDE_CAPTION_MAX = 140;
export const STAGE_SLIDE_SECONDS = { min: 3, max: 60, default: 8 } as const;
export const STAGE_URL_MAX = 500;

/** Một slide trên màn hình sân khấu: ảnh (đường dẫn trong bucket `stage/{uuid}.webp` hoặc URL http/https) + chữ. */
export interface StageSlide {
  /** "" = slide chỉ có chữ. */
  image: string;
  title: string;
  caption: string;
}

/**
 * Nhạc sân khấu: admin dán URL (video YouTube — lưu dạng https://www.youtube.com/watch?v=ID — hoặc link trực tiếp tới
 * file âm thanh) hoặc chọn một bài trong thư viện đã upload (`url` = đường dẫn `stage-audio/{uuid}.mp3`, phải có trong
 * `stageTracks`) rồi bật/tắt. Link trang Zing MP3, NhacCuaTui, Spotify… bị từ chối (shared/musicLink.ts). `startedAt` do SERVER
 * đặt lúc bật (ISO) — mọi client phát cùng vị trí (giờ server − startedAt) và cùng nhịp hiệu ứng; tắt thì null.
 */
export interface StageMusic {
  /** Link http/https, hoặc đường dẫn bài trong thư viện (`stage-audio/…`), hoặc null. */
  url: string | null;
  playing: boolean;
  startedAt: string | null;
  /** 0–1, nhân với độ lớn theo khoảng cách tới sân khấu. */
  volume: number;
}

// ---- Nhân vật và không khí ----

/** Kiểu nhân vật cho cả chợ: chibi bo tròn (mặc định) hoặc hình hộp low-poly. Máy chất lượng "Thấp" luôn dùng hình hộp. */
export const AVATAR_STYLES = [
  { id: "chibi", label: "Chibi (bo tròn, đầu to)" },
  { id: "box", label: "Hình hộp (low-poly)" },
] as const;
export type AvatarStyle = (typeof AVATAR_STYLES)[number]["id"];

/**
 * Hiệu ứng không khí (client/src/ambience.ts). Ánh sáng theo giờ máy người xem: trước 12h trưa, 12–16h chiều, từ 16h tối.
 * Admin tắt/bật từng hiệu ứng; mặc định bật hết. Máy chất lượng "Thấp" tự bỏ bóng đổ và hậu kỳ (glow, viền tối).
 */
/** Khung giờ hiển thị: theo đồng hồ máy người xem, hoặc admin chốt cố định trưa / chiều / tối. */
export const PERIOD_MODES = [
  { id: "auto", label: "Theo giờ máy người xem" },
  { id: "noon", label: "Luôn buổi trưa" },
  { id: "afternoon", label: "Luôn buổi chiều" },
  { id: "night", label: "Luôn buổi tối" },
] as const;
export type PeriodMode = (typeof PERIOD_MODES)[number]["id"];

export interface Effects {
  /** Trời, nắng, sương đổi theo giờ (tắt = ánh sáng ban ngày cố định như cũ; các hiệu ứng khác cũng tắt theo). */
  dayCycle: boolean;
  /** Khung giờ khi bật dayCycle: "auto" theo giờ máy người xem, hoặc cố định một buổi. */
  period: PeriodMode;
  /** Bóng đổ mềm quanh người chơi. */
  shadows: boolean;
  /** Đèn / lồng đèn phát sáng lan toả (chiều, tối). */
  glow: boolean;
  /** Bụi nắng ban ngày, đom đóm buổi tối. */
  particles: boolean;
  /** Lá rơi buổi chiều. */
  leaves: boolean;
  /** Viền tối quanh màn hình. */
  vignette: boolean;
}
export type EffectFlag = Exclude<keyof Effects, "period">;
export const EFFECT_FIELDS: { key: EffectFlag; label: string }[] = [
  { key: "dayCycle", label: "Ánh sáng trưa / chiều / tối" },
  { key: "shadows", label: "Bóng đổ mềm" },
  { key: "glow", label: "Đèn phát sáng (glow)" },
  { key: "particles", label: "Bụi nắng / đom đóm" },
  { key: "leaves", label: "Lá rơi buổi chiều" },
  { key: "vignette", label: "Viền tối quanh màn hình" },
];
export const DEFAULT_EFFECTS: Effects = { dayCycle: true, period: "auto", shadows: true, glow: true, particles: true, leaves: true, vignette: true };

// ---- Hòm công đức: QR ủng hộ quỹ thiện nguyện ----

export const DONATION_TITLE_MAX = 60;
export const DONATION_MESSAGE_MAX = 400;

/**
 * Hòm công đức (client/src/donationBox.ts): bật thì hiện hai hòm lớn (cạnh sân khấu, đối diện bàn thờ Thần Tài);
 * bấm vào hòm mở popup có ảnh QR (admin tải lên, `stage/{uuid}.webp`, hoặc URL http/https) và thông điệp.
 */
export interface Donation {
  enabled: boolean;
  /** Ảnh QR tĩnh (tùy chọn, dùng khi chưa khai tài khoản). "" = không có. */
  image: string;
  title: string;
  /** Thông điệp, giữ xuống dòng. */
  message: string;
  /**
   * Tài khoản nhận ủng hộ: có thì người ủng hộ được tạo mã VietQR riêng (số tiền + nội dung UH…) và lên bảng vinh danh khi
   * admin xác nhận. null = chỉ hiện ảnh QR tĩnh. Bật hòm cần ảnh QR hoặc tài khoản.
   */
  payment: PaymentInfo | null;
  /** Mục tiêu quyên góp (đồng), 0 = không đặt (bảng vinh danh không có thanh tiến độ). */
  goal: number;
  /** Bảng vinh danh hiện tổng tiền đã quyên góp (+ thanh tiến độ). */
  showTotal: boolean;
  /** Bảng vinh danh / chữ chạy hiện số tiền từng lượt bên cạnh tên. */
  showAmounts: boolean;
}
export const DONATION_GOAL_MAX = 1_000_000_000_000;
export const DEFAULT_DONATION: Donation = {
  enabled: false, image: "", title: "Ủng hộ quỹ", message: "", payment: null, goal: 0, showTotal: true, showAmounts: true,
};

// ---- Box thông báo / quảng cáo góc trên bên phải ----

export const ANNOUNCE_TITLE_MAX = 80;
export const ANNOUNCE_DESC_MAX = 500;
export const ANNOUNCE_MAX = 10;
export const ANNOUNCE_SECONDS = { min: 3, max: 120, default: 8 } as const;
/** Id thông báo (client tạo khi thêm): chữ thường + số, để giữ thứ tự / nhận ra cùng một thông báo khi sửa. */
export const ANNOUNCE_ID_RE = /^[a-z0-9]{1,16}$/;

/**
 * Một thông báo / quảng cáo trong box góc trên bên phải (client/src/announce.ts). Ảnh: `stage/{uuid}.webp` đã upload
 * (cùng luồng ảnh slide) hoặc URL http/https; url: link "Xem chi tiết" (mở tab mới). Đang hiện thì cần tiêu đề hoặc ảnh.
 */
export interface Announcement {
  id: string;
  /** false = ẩn (giữ lại để bật sau). */
  enabled: boolean;
  title: string;
  image: string;
  description: string;
  url: string;
}

/** Danh sách thông báo (admin quản lý ở tab "Thông báo"): box chạy vòng qua các thông báo đang hiện, mỗi cái `seconds` giây. */
export interface Announcements {
  items: Announcement[];
  seconds: number;
}
export const DEFAULT_ANNOUNCEMENTS: Announcements = { items: [], seconds: ANNOUNCE_SECONDS.default };

// ---- Băng rôn: 5 chỗ treo cố định (ảnh + chữ), admin bật / tắt từng chỗ ----

export const STREET_BANNER_TITLE_MAX = 60;
export const STREET_BANNER_TEXT_MAX = 120;
/**
 * Chỗ treo. Trái / phải tính khi đứng trong chợ nhìn về sân khấu (đi vào): dãy B (x > 0) ở bên trái, dãy A (x < 0) bên phải.
 */
export const BANNER_SLOTS = [
  { id: "stage", label: "Trên nóc sân khấu" },
  { id: "plazaLeft", label: "Sân trước sân khấu – bên trái" },
  { id: "plazaRight", label: "Sân trước sân khấu – bên phải" },
  { id: "rowB", label: "Trên nóc dãy sạp B (bên trái khi đi vào)" },
  { id: "rowA", label: "Trên nóc dãy sạp A (bên phải khi đi vào)" },
] as const;
export type BannerSlot = (typeof BANNER_SLOTS)[number]["id"];
/** Bảng màu nền / chữ / viền (client vẽ theo chỉ số). */
export const STREET_BANNER_COLORS = [
  { label: "Đỏ – chữ vàng", bg: "#c4161c", fg: "#ffe14d", line: "#ffd23f" },
  { label: "Xanh dương – chữ trắng", bg: "#1556b8", fg: "#ffffff", line: "#9fd0ff" },
  { label: "Xanh lá – chữ trắng", bg: "#1f8a4c", fg: "#ffffff", line: "#bdf3c8" },
  { label: "Cam – chữ trắng", bg: "#e8701a", fg: "#ffffff", line: "#ffe0a8" },
  { label: "Trắng – chữ đỏ", bg: "#fffaf0", fg: "#c4161c", line: "#c4161c" },
] as const;

export interface StreetBanner {
  enabled: boolean;
  /** "" = không có ảnh (chỉ chữ); ảnh đã upload (`stage/{uuid}.webp`) hoặc URL http/https. */
  image: string;
  title: string;
  /** Dòng phụ (vd. số tài khoản, hotline, khẩu hiệu). */
  text: string;
  /** Chỉ số trong STREET_BANNER_COLORS. */
  color: number;
}
export type StreetBanners = Record<BannerSlot, StreetBanner>;
export const EMPTY_BANNER: StreetBanner = { enabled: false, image: "", title: "", text: "", color: 0 };
export const DEFAULT_STREET_BANNERS: StreetBanners = {
  stage: EMPTY_BANNER, plazaLeft: EMPTY_BANNER, plazaRight: EMPTY_BANNER, rowB: EMPTY_BANNER, rowA: EMPTY_BANNER,
};

export interface MarketSettings {
  /** Trang trí cổng chào ở lối vào. */
  gateTheme: GateTheme;
  /** Chữ lớn trên bảng cổng chào. */
  gateTitle: string;
  /** Slide trên màn hình lớn của sân khấu (tối đa STAGE_SLIDES_MAX), chạy vòng theo giờ server. */
  stageSlides: StageSlide[];
  /** Mỗi slide hiện chừng này giây. */
  stageSlideSeconds: number;
  stageMusic: StageMusic;
  /**
   * Nhạc là link YouTube: hiện chính video đó trên màn hình LED của sân khấu (thay slide) thay vì khung 200×200 ở góc.
   * Đang đấu giá thì màn hình vẫn ưu tiên đấu giá (video quay về khung góc).
   */
  stageVideo: boolean;
  /** Đèn sân khấu (chùm đèn quét, vệt sáng trên sàn, laze). Tắt thì sân khấu chỉ còn LED và màn hình. */
  stageLights: boolean;
  /** Thư viện nhạc đã upload (tối đa STAGE_TRACKS_MAX). Chỉ admin cần (không gửi trong catalog). */
  stageTracks: StageTrack[];
  avatarStyle: AvatarStyle;
  effects: Effects;
  /** Hiện bảng "Độ mượt" (FPS, ping…) ở góc trên bên phải cho mọi người. */
  showPerf: boolean;
  /** Tên trên đầu nhân vật có nền + viền (viên thuốc màu). Tắt: chỉ chữ có viền chữ tối mảnh. */
  nameTagBox: boolean;
  donation: Donation;
  /** Box thông báo / quảng cáo góc trên bên phải (tab admin "Thông báo"). */
  announcements: Announcements;
  /** Băng rôn ngang lối đi / trên nóc sân khấu (tab admin "Thông báo"). */
  streetBanners: StreetBanners;
  /** Lịch sự kiện (tab admin "Sự kiện"): ô "Sắp diễn ra", nhắc bằng chữ chạy, dòng lịch trên thẻ vào chợ (shared/events.ts). */
  events: MarketEvent[];
  /** Lều Tarot: AI viết lời giải theo câu hỏi riêng của khách (shared/tarotAi.ts). Tắt = lời giải cố định. Cần OPENROUTER_API_KEY. */
  tarotAi: boolean;
  /** Model OpenRouter cho thầy Tarot AI. Chỉ admin thấy. */
  tarotAiModel: string;
  /** Lượt xem bằng AI mỗi người / cả chợ một ngày. Chỉ admin thấy (khách xem số lượt còn lại qua /api/tarot/quota). */
  tarotAiLimit: TarotAiLimit;
  /** Đấu giá: tài khoản công ty nhận tiền (null = chưa cài). Chỉ admin và người thắng thấy. */
  auctionPayment: PaymentInfo | null;
  /** Đấu giá: món chốt xong thì món kế tiếp tự mở sau gapSec giây (không chờ giờ hẹn). */
  auctionChain: AuctionChain;
  /** Đấu giá: món kế tiếp mở sớm nhất chừng này giây sau khi món trước chốt (màn hình hiện người thắng). */
  auctionResultSec: number;
  /** Đấu giá: Incoming Webhook Google Chat — người thắng báo đã chuyển khoản thì gửi tin vào đây (null = không gửi). */
  auctionWebhook: string | null;
  /** Đấu giá: Incoming Webhook của Space chung cho mọi người trong chợ — món mở / chốt thì gửi tin (null = chưa khai). */
  auctionPublicWebhook: string | null;
  /** Đấu giá: bật gửi tin vào auctionPublicWebhook (tắt thì giữ link). */
  auctionPublicNotify: boolean;
  /**
   * Đơn của sạp: true = mỗi người bán tự khai webhook Google Chat (tab Thanh toán); false = mọi sạp dùng chung
   * `marketWebhook` của admin (một Space chung, tin tag chủ sạp).
   */
  sellerWebhooks: boolean;
  /** Webhook chung cho đơn của mọi sạp khi sellerWebhooks = false (null = không gửi). */
  marketWebhook: string | null;
  /** Ủng hộ: người ủng hộ báo đã chuyển khoản → tin Google Chat vào đây (null = không gửi). */
  donationWebhook: string | null;
  /** Email cộng tác viên (chữ thường): vào trang quản trị như admin trừ Cài đặt và Cộng tác viên. Chỉ admin xem / sửa. */
  collaborators: string[];
  /** Bot dạo chợ (server/bots.ts): làm chợ đông hoặc để thử tải. Chỉ admin thấy; trong chợ bot trông như người thật. */
  bots: BotSettings;
  /** Trò chơi trong chợ (tab admin "Trò chơi"): bật / tắt từng gian. Tắt: gian vẫn đứng đó nhưng treo biển tạm đóng. */
  games: GameToggles;
}

/** Bật / tắt từng trò chơi trong chợ. Thêm trò mới: thêm khóa ở đây, GAME_LIST và DEFAULT_GAMES. */
export interface GameToggles { ringToss: boolean; shooting: boolean }
export type GameId = keyof GameToggles;
/** Danh sách trò cho tab admin (thứ tự hiện), kèm chỗ đặt gian để admin dễ nhận ra. */
export const GAME_LIST: readonly { id: GameId; name: string; where: string }[] = [
  { id: "ringToss", name: "🎯 Ném vòng cổ chai", where: "Đầu chợ, bên phải lối vào (3 làn, có bảng điểm chung)" },
  { id: "shooting", name: "🔫 Bắn bia", where: "Đầu chợ, bên trái lối vào (chơi một mình, kỷ lục lưu ở máy)" },
];
export const DEFAULT_GAMES: GameToggles = { ringToss: true, shooting: true };

/** Bot dạo chợ: bật / tắt và số bot (0–BOTS_MAX). */
export interface BotSettings { enabled: boolean; count: number }
export const BOTS_MAX = 150;
export const DEFAULT_BOTS: BotSettings = { enabled: false, count: 30 };

export interface AuctionChain { enabled: boolean; gapSec: number }
export const DEFAULT_AUCTION_CHAIN: AuctionChain = { enabled: false, gapSec: CHAIN_GAP_SEC.default };

export const DEFAULT_STAGE_MUSIC: StageMusic = { url: null, playing: false, startedAt: null, volume: 0.8 };

export const DEFAULT_SETTINGS: MarketSettings = {
  gateTheme: "default", gateTitle: "CHỢ 3D",
  stageSlides: [], stageSlideSeconds: STAGE_SLIDE_SECONDS.default, stageMusic: DEFAULT_STAGE_MUSIC, stageVideo: false, stageLights: true, stageTracks: [],
  avatarStyle: "chibi", effects: DEFAULT_EFFECTS, showPerf: true, nameTagBox: true, donation: DEFAULT_DONATION, announcements: DEFAULT_ANNOUNCEMENTS,
  streetBanners: DEFAULT_STREET_BANNERS, events: [], tarotAi: false, tarotAiModel: TAROT_AI_DEFAULT_MODEL, tarotAiLimit: DEFAULT_TAROT_AI_LIMIT,
  auctionPayment: null, auctionChain: DEFAULT_AUCTION_CHAIN, auctionResultSec: RESULT_SEC.default, auctionWebhook: null,
  auctionPublicWebhook: null, auctionPublicNotify: false,
  sellerWebhooks: true, marketWebhook: null, donationWebhook: null,
  collaborators: [], bots: DEFAULT_BOTS, games: DEFAULT_GAMES,
};

/** Các cài đặt không công khai (không có trong catalog): thư viện nhạc, cài đặt đấu giá. */
export type PrivateSettingName = "stageTracks" | "tarotAiModel" | "tarotAiLimit" | "auctionPayment" | "auctionChain" | "auctionResultSec" | "auctionWebhook" | "auctionPublicWebhook" | "auctionPublicNotify" | "sellerWebhooks" | "marketWebhook" | "donationWebhook" | "collaborators" | "bots";
/** Phần gửi cho mọi người (trong catalog): bỏ các cài đặt không công khai. */
export type PublicSettings = Omit<MarketSettings, PrivateSettingName>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseGateTheme(v: unknown): ParseResult<GateTheme> {
  return isGateTheme(v) ? { ok: true, value: v } : { ok: false, error: "Chủ đề cổng không hợp lệ" };
}

// Ký tự điều khiển (kể cả NUL), ký tự định hướng/vô hình hay dùng để giả chữ.
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

function parseGateTitle(v: unknown): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: "Tên cổng phải là chuỗi" };
  if (BAD_CHARS.test(v.replace(/[\t\n\r]/g, " "))) return { ok: false, error: "Tên cổng có ký tự không hợp lệ" };
  const t = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, error: "Tên cổng không được để trống" };
  if ([...t].length > GATE_TITLE_MAX) return { ok: false, error: `Tên cổng tối đa ${GATE_TITLE_MAX} ký tự` };
  return { ok: true, value: t };
}

/** Chữ một dòng tùy chọn (tiêu đề/chú thích slide): gộp khoảng trắng, NFC, có thể rỗng. */
function parseLine(v: unknown, what: string, max: number): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: `${what} phải là chuỗi` };
  if (BAD_CHARS.test(v.replace(/[\t\n\r]/g, " "))) return { ok: false, error: `${what} có ký tự không hợp lệ` };
  const t = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...t].length > max) return { ok: false, error: `${what} tối đa ${max} ký tự` };
  return { ok: true, value: t };
}

/** Ảnh slide đã upload: `stage/{uuid}.webp` (bucket public-images; bản nhỏ `_s.webp` đi kèm). */
export const STAGE_IMAGE_RE = /^stage\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** URL http/https tuyệt đối, ≤ STAGE_URL_MAX ký tự, không có khoảng trắng / ký tự điều khiển, không kèm user:pass. */
export function parseHttpUrl(v: unknown, what: string): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: `${what} phải là chuỗi` };
  const t = v.trim();
  if (!t) return { ok: false, error: `${what} không được để trống` };
  if (t.length > STAGE_URL_MAX) return { ok: false, error: `${what} tối đa ${STAGE_URL_MAX} ký tự` };
  if (/[\s\u0000-\u001f\u007f]/.test(t) || BAD_CHARS.test(t)) return { ok: false, error: `${what} có ký tự không hợp lệ` };
  let u: URL;
  try { u = new URL(t); } catch { return { ok: false, error: `${what} không hợp lệ` }; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: `${what} phải bắt đầu bằng http:// hoặc https://` };
  if (u.username || u.password) return { ok: false, error: `${what} không được chứa tên đăng nhập / mật khẩu` };
  return { ok: true, value: t };
}

/** Chỉ nhận đúng các khóa đã biết (không lặng lẽ bỏ trường lạ). */
function onlyKeys(o: Record<string, unknown>, keys: string[], what: string): string | null {
  const bad = Object.keys(o).find((k) => !keys.includes(k));
  return bad === undefined ? null : `${what}: không có trường "${bad.slice(0, 40)}"`;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function parseSlide(v: unknown, i: number): ParseResult<StageSlide> {
  const what = `Slide ${i + 1}`;
  if (!isObj(v)) return { ok: false, error: `${what} không hợp lệ` };
  const bad = onlyKeys(v, ["image", "title", "caption"], what);
  if (bad) return { ok: false, error: bad };
  let image = "";
  if (v.image !== undefined && v.image !== "" && v.image !== null) {
    if (typeof v.image !== "string") return { ok: false, error: `${what}: ảnh không hợp lệ` };
    if (STAGE_IMAGE_RE.test(v.image)) image = v.image;
    else {
      const u = parseHttpUrl(v.image, `${what}: ảnh`);
      if (!u.ok) return { ok: false, error: `${what}: ảnh phải là ảnh đã upload hoặc URL http/https` };
      image = u.value;
    }
  }
  const title = parseLine(v.title ?? "", `${what}: tiêu đề`, STAGE_SLIDE_TITLE_MAX);
  if (!title.ok) return title;
  const caption = parseLine(v.caption ?? "", `${what}: chú thích`, STAGE_SLIDE_CAPTION_MAX);
  if (!caption.ok) return caption;
  if (!image && !title.value) return { ok: false, error: `${what}: cần ảnh hoặc tiêu đề` };
  return { ok: true, value: { image, title: title.value, caption: caption.value } };
}

function parseSlides(v: unknown): ParseResult<StageSlide[]> {
  if (!Array.isArray(v)) return { ok: false, error: "Danh sách slide phải là mảng" };
  if (v.length > STAGE_SLIDES_MAX) return { ok: false, error: `Tối đa ${STAGE_SLIDES_MAX} slide` };
  const out: StageSlide[] = [];
  for (const [i, x] of v.entries()) {
    const r = parseSlide(x, i);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return { ok: true, value: out };
}

function parseSlideSeconds(v: unknown): ParseResult<number> {
  const { min, max } = STAGE_SLIDE_SECONDS;
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max
    ? { ok: true, value: v }
    : { ok: false, error: `Thời gian mỗi slide phải là số nguyên ${min}–${max} giây` };
}

function parseMusic(v: unknown): ParseResult<StageMusic> {
  if (!isObj(v)) return { ok: false, error: "Nhạc sân khấu không hợp lệ" };
  const bad = onlyKeys(v, ["url", "playing", "startedAt", "volume"], "Nhạc sân khấu");
  if (bad) return { ok: false, error: bad };
  let url: string | null = null;
  if (isStageAudioPath(v.url)) url = v.url; // bài trong thư viện (có trong stageTracks: kiểm tra ở stageMusicTrackProblem)
  else if (v.url !== undefined && v.url !== null && v.url !== "") {
    const u = parseHttpUrl(v.url, "Link nhạc");
    if (!u.ok) return u;
    const problem = musicLinkProblem(u.value);
    if (problem) return { ok: false, error: `Link nhạc: ${problem}` };
    // Link YouTube lưu ở dạng chuẩn (bỏ si=, list=, t=…): dán lại cùng video theo cách khác không phát lại từ đầu.
    const yt = parseYouTubeId(u.value);
    url = yt ? youTubeWatchUrl(yt) : u.value;
  }
  const playing = v.playing ?? false;
  if (typeof playing !== "boolean") return { ok: false, error: "Trạng thái bật nhạc không hợp lệ" };
  if (playing && !url) return { ok: false, error: "Cần link nhạc trước khi bật nhạc" };
  const volume = v.volume ?? DEFAULT_STAGE_MUSIC.volume;
  if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) return { ok: false, error: "Âm lượng phải từ 0 đến 1" };
  let startedAt: string | null = null;
  if (v.startedAt !== undefined && v.startedAt !== null) {
    const ms = typeof v.startedAt === "string" && v.startedAt.length <= 40 ? Date.parse(v.startedAt) : NaN;
    if (!Number.isFinite(ms)) return { ok: false, error: "Thời điểm bật nhạc không hợp lệ" };
    startedAt = new Date(ms).toISOString();
  }
  return { ok: true, value: { url, playing, startedAt: playing ? startedAt : null, volume: Math.round(volume * 100) / 100 } };
}

function parseTrack(v: unknown, i: number): ParseResult<StageTrack> {
  const what = `Bài ${i + 1} trong thư viện nhạc`;
  if (!isObj(v)) return { ok: false, error: `${what} không hợp lệ` };
  const bad = onlyKeys(v, ["path", "title", "size", "durationSec"], what);
  if (bad) return { ok: false, error: bad };
  if (!isStageAudioPath(v.path)) return { ok: false, error: `${what}: đường dẫn file không hợp lệ` };
  const title = parseLine(v.title, `${what}: tên bài`, STAGE_TRACK_TITLE_MAX);
  if (!title.ok) return title;
  if (!title.value) return { ok: false, error: `${what}: tên bài không được để trống` };
  const size = v.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 0 || size > STAGE_AUDIO_MAX_BYTES) {
    return { ok: false, error: `${what}: cỡ file không hợp lệ` };
  }
  const out: StageTrack = { path: v.path, title: title.value, size };
  if (v.durationSec !== undefined && v.durationSec !== null) {
    const d = v.durationSec;
    if (typeof d !== "number" || !Number.isFinite(d) || d < 0 || d > STAGE_TRACK_DURATION_MAX) return { ok: false, error: `${what}: độ dài bài không hợp lệ` };
    out.durationSec = Math.round(d * 10) / 10;
  }
  return { ok: true, value: out };
}

function parseTracks(v: unknown): ParseResult<StageTrack[]> {
  if (!Array.isArray(v)) return { ok: false, error: "Thư viện nhạc phải là mảng" };
  if (v.length > STAGE_TRACKS_MAX) return { ok: false, error: `Thư viện nhạc tối đa ${STAGE_TRACKS_MAX} bài` };
  const out: StageTrack[] = [];
  for (const [i, x] of v.entries()) {
    const r = parseTrack(x, i);
    if (!r.ok) return r;
    if (out.some((t) => t.path === r.value.path)) return { ok: false, error: `Bài ${i + 1} trong thư viện nhạc bị trùng` };
    out.push(r.value);
  }
  return { ok: true, value: out };
}

/**
 * Nhạc trỏ tới bài trong thư viện thì bài đó phải còn trong thư viện (cả khi đang tắt nhạc: link vẫn hiện cho admin và
 * file phải còn để bật lại). Xóa bài đang chọn → trang admin gửi kèm nhạc tắt + url null trong cùng một lần lưu.
 */
export function stageMusicTrackProblem(music: StageMusic, tracks: StageTrack[]): string | null {
  if (!isStageAudioPath(music.url) || tracks.some((t) => t.path === music.url)) return null;
  return "Bài nhạc đang chọn không có trong thư viện nhạc (đã bị xóa?). Chọn bài khác hoặc tắt nhạc.";
}

/**
 * PUT /api/admin/settings với stageTracks: chỉ được đổi tên, sắp xếp, xóa bài — bài mới chỉ vào thư viện qua bước xác nhận
 * upload (server đo cỡ file). Đường dẫn chưa có trong thư viện → lỗi; cỡ file / độ dài lấy lại từ bản đã lưu.
 */
export function mergeTrackEdits(saved: StageTrack[], next: StageTrack[]): ParseResult<StageTrack[]> {
  const out: StageTrack[] = [];
  for (const t of next) {
    const old = saved.find((s) => s.path === t.path);
    if (!old) return { ok: false, error: "Thư viện nhạc: chỉ thêm bài bằng cách tải file lên" };
    out.push({ ...old, title: t.title });
  }
  return { ok: true, value: out };
}

/**
 * startedAt do server quyết định (PUT /api/admin/settings bỏ qua giá trị client gửi): vừa bật, hoặc đổi bài khi đang bật
 * → bây giờ (phát lại từ đầu cho mọi người); đang bật, chỉ đổi âm lượng → giữ nguyên; tắt → null.
 */
export function resolveStageMusic(prev: StageMusic, next: StageMusic, nowIso: string): StageMusic {
  if (!next.playing) return { ...next, startedAt: null };
  const keep = prev.playing && prev.url === next.url && prev.startedAt;
  return { ...next, startedAt: keep ? prev.startedAt : nowIso };
}

function parseAvatarStyle(v: unknown): ParseResult<AvatarStyle> {
  return typeof v === "string" && AVATAR_STYLES.some((x) => x.id === v)
    ? { ok: true, value: v as AvatarStyle }
    : { ok: false, error: "Kiểu nhân vật không hợp lệ" };
}

/** Hiệu ứng: object chỉ gồm các khóa đã biết, giá trị true/false (period: một trong PERIOD_MODES); khóa thiếu = mặc định. */
function parseEffects(v: unknown): ParseResult<Effects> {
  if (!isObj(v)) return { ok: false, error: "Hiệu ứng không hợp lệ" };
  const keys = EFFECT_FIELDS.map((f) => f.key);
  const bad = onlyKeys(v, [...keys, "period"], "Hiệu ứng");
  if (bad) return { ok: false, error: bad };
  const out = { ...DEFAULT_EFFECTS };
  if (v.period !== undefined) {
    if (!PERIOD_MODES.some((m) => m.id === v.period)) return { ok: false, error: "Khung giờ không hợp lệ" };
    out.period = v.period as PeriodMode;
  }
  for (const k of keys) {
    if (v[k] === undefined) continue;
    if (typeof v[k] !== "boolean") return { ok: false, error: `Hiệu ứng "${k}" phải là true/false` };
    out[k] = v[k] as boolean;
  }
  return { ok: true, value: out };
}

function parseBool(what: string) {
  return (v: unknown): ParseResult<boolean> => (typeof v === "boolean" ? { ok: true, value: v } : { ok: false, error: `${what} phải là true/false` });
}

/** Thông điệp nhiều dòng: bỏ ký tự điều khiển (trừ xuống dòng), gộp khoảng trắng trong dòng, tối đa một dòng trống liền. */
function parseMessage(v: unknown, what: string, max: number): ParseResult<string> {
  if (typeof v !== "string") return { ok: false, error: `${what} phải là chuỗi` };
  const t = v.normalize("NFC").replace(/\r\n?/g, "\n");
  if (BAD_CHARS.test(t.replace(/[\t\n]/g, " "))) return { ok: false, error: `${what} có ký tự không hợp lệ` };
  const out = t.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if ([...out].length > max) return { ok: false, error: `${what} tối đa ${max} ký tự` };
  return { ok: true, value: out };
}

/** Ảnh tùy chọn: "" / null = không có; ảnh đã upload (`stage/{uuid}.webp`) hoặc URL http/https. */
function parseImage(v: unknown, what: string): ParseResult<string> {
  if (v === undefined || v === null || v === "") return { ok: true, value: "" };
  if (typeof v === "string" && STAGE_IMAGE_RE.test(v)) return { ok: true, value: v };
  const u = parseHttpUrl(v, what);
  return u.ok ? u : { ok: false, error: `${what} phải là ảnh đã upload hoặc URL http/https` };
}

function parseAnnouncement(v: unknown, i: number): ParseResult<Announcement> {
  const what = `Thông báo ${i + 1}`;
  if (!isObj(v)) return { ok: false, error: `${what} không hợp lệ` };
  const bad = onlyKeys(v, ["id", "enabled", "title", "image", "description", "url"], what);
  if (bad) return { ok: false, error: bad };
  if (typeof v.id !== "string" || !ANNOUNCE_ID_RE.test(v.id)) return { ok: false, error: `${what}: id không hợp lệ` };
  const enabled = v.enabled ?? true;
  if (typeof enabled !== "boolean") return { ok: false, error: `${what}: ẩn / hiện phải là true/false` };
  const title = parseLine(v.title ?? "", `${what}: tiêu đề`, ANNOUNCE_TITLE_MAX);
  if (!title.ok) return title;
  const image = parseImage(v.image, `${what}: ảnh`);
  if (!image.ok) return image;
  const description = parseMessage(v.description ?? "", `${what}: mô tả`, ANNOUNCE_DESC_MAX);
  if (!description.ok) return description;
  let url = "";
  if (v.url !== undefined && v.url !== null && v.url !== "") {
    const u = parseHttpUrl(v.url, `${what}: link`);
    if (!u.ok) return u;
    url = u.value;
  }
  if (enabled && !title.value && !image.value) return { ok: false, error: `${what}: cần tiêu đề hoặc ảnh (hoặc để ẩn)` };
  return { ok: true, value: { id: v.id, enabled, title: title.value, image: image.value, description: description.value, url } };
}

function parseAnnouncements(v: unknown): ParseResult<Announcements> {
  if (!isObj(v)) return { ok: false, error: "Danh sách thông báo không hợp lệ" };
  const bad = onlyKeys(v, ["items", "seconds"], "Danh sách thông báo");
  if (bad) return { ok: false, error: bad };
  if (!Array.isArray(v.items)) return { ok: false, error: "Danh sách thông báo phải là mảng" };
  if (v.items.length > ANNOUNCE_MAX) return { ok: false, error: `Tối đa ${ANNOUNCE_MAX} thông báo` };
  const items: Announcement[] = [];
  for (const [i, x] of v.items.entries()) {
    const r = parseAnnouncement(x, i);
    if (!r.ok) return r;
    if (items.some((it) => it.id === r.value.id)) return { ok: false, error: `Thông báo ${i + 1}: id bị trùng` };
    items.push(r.value);
  }
  const seconds = v.seconds ?? ANNOUNCE_SECONDS.default;
  const { min, max } = ANNOUNCE_SECONDS;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < min || seconds > max) {
    return { ok: false, error: `Thời gian mỗi thông báo phải là số nguyên ${min}–${max} giây` };
  }
  return { ok: true, value: { items, seconds } };
}

function parseStreetBanner(v: unknown, what: string): ParseResult<StreetBanner> {
  if (!isObj(v)) return { ok: false, error: `${what} không hợp lệ` };
  const bad = onlyKeys(v, ["enabled", "image", "title", "text", "color"], what);
  if (bad) return { ok: false, error: bad };
  const enabled = v.enabled ?? false;
  if (typeof enabled !== "boolean") return { ok: false, error: `${what}: bật / tắt phải là true/false` };
  const image = parseImage(v.image, `${what}: ảnh`);
  if (!image.ok) return image;
  const title = parseLine(v.title ?? "", `${what}: tiêu đề`, STREET_BANNER_TITLE_MAX);
  if (!title.ok) return title;
  const text = parseLine(v.text ?? "", `${what}: dòng phụ`, STREET_BANNER_TEXT_MAX);
  if (!text.ok) return text;
  const color = v.color ?? 0;
  if (typeof color !== "number" || !Number.isInteger(color) || color < 0 || color >= STREET_BANNER_COLORS.length) {
    return { ok: false, error: `${what}: màu không hợp lệ` };
  }
  if (enabled && !title.value && !image.value) return { ok: false, error: `${what}: cần tiêu đề hoặc ảnh (hoặc tắt đi)` };
  return { ok: true, value: { enabled, image: image.value, title: title.value, text: text.value, color } };
}

/**
 * Băng rôn theo chỗ treo; chỗ thiếu = tắt. Dạng cũ `{ items: [...] }` (danh sách có `place`): giữ cái "stage" đầu tiên,
 * bỏ các cái ngang lối đi (chỗ treo đó đã bỏ).
 */
function parseStreetBanners(v: unknown): ParseResult<StreetBanners> {
  if (!isObj(v)) return { ok: false, error: "Băng rôn không hợp lệ" };
  if (Array.isArray(v.items)) {
    const old = v.items.find((x) => isObj(x) && x.place === "stage") as Record<string, unknown> | undefined;
    if (!old) return { ok: true, value: DEFAULT_STREET_BANNERS };
    const { id: _id, place: _place, ...rest } = old;
    const r = parseStreetBanner(rest, "Băng rôn sân khấu");
    return r.ok ? { ok: true, value: { ...DEFAULT_STREET_BANNERS, stage: r.value } } : r;
  }
  const bad = onlyKeys(v, BANNER_SLOTS.map((x) => x.id), "Băng rôn");
  if (bad) return { ok: false, error: bad };
  const out = { ...DEFAULT_STREET_BANNERS };
  for (const slot of BANNER_SLOTS) {
    if (v[slot.id] === undefined) continue;
    const r = parseStreetBanner(v[slot.id], `Băng rôn "${slot.label}"`);
    if (!r.ok) return r;
    out[slot.id] = r.value;
  }
  return { ok: true, value: out };
}

function parseDonation(v: unknown): ParseResult<Donation> {
  if (!isObj(v)) return { ok: false, error: "Ủng hộ quỹ không hợp lệ" };
  const bad = onlyKeys(v, ["enabled", "image", "title", "message", "payment", "goal", "showTotal", "showAmounts"], "Ủng hộ quỹ");
  if (bad) return { ok: false, error: bad };
  const enabled = v.enabled ?? false;
  if (typeof enabled !== "boolean") return { ok: false, error: "Bật hòm công đức phải là true/false" };
  const img = parseImage(v.image, "Ảnh QR");
  if (!img.ok) return img;
  const image = img.value;
  const title = parseLine(v.title ?? "", "Tiêu đề hòm công đức", DONATION_TITLE_MAX);
  if (!title.ok) return title;
  const message = parseMessage(v.message ?? "", "Thông điệp", DONATION_MESSAGE_MAX);
  if (!message.ok) return message;
  let payment: PaymentInfo | null = null;
  if (v.payment !== undefined && v.payment !== null) {
    const p = parseAuctionPayment(v.payment);
    if (!p.ok) return { ok: false, error: `Ủng hộ quỹ: ${p.error.toLowerCase()}` };
    payment = p.value;
  }
  const goal = v.goal ?? 0;
  if (typeof goal !== "number" || !Number.isInteger(goal) || goal < 0 || goal > DONATION_GOAL_MAX) {
    return { ok: false, error: "Mục tiêu quyên góp phải là số nguyên không âm" };
  }
  if (enabled && !image && !payment) return { ok: false, error: "Cần ảnh QR hoặc tài khoản nhận tiền trước khi bật hòm công đức" };
  const showTotal = v.showTotal ?? true, showAmounts = v.showAmounts ?? true;
  if (typeof showTotal !== "boolean" || typeof showAmounts !== "boolean") return { ok: false, error: "Ẩn / hiện số tiền phải là true/false" };
  return { ok: true, value: { enabled, image, title: title.value || DEFAULT_DONATION.title, message: message.value, payment, goal, showTotal, showAmounts } };
}

/** Tài khoản nhận tiền đấu giá: null = xóa; còn lại cùng luật với tài khoản nhận tiền của sạp. */
function parseAuctionPayment(v: unknown): ParseResult<PaymentInfo | null> {
  if (v === null) return { ok: true, value: null };
  return parsePaymentInfo(v, "Tài khoản nhận tiền");
}

function parseAuctionChain(v: unknown): ParseResult<AuctionChain> {
  if (!isObj(v)) return { ok: false, error: "Nối tiếp tự động không hợp lệ" };
  const bad = onlyKeys(v, ["enabled", "gapSec"], "Nối tiếp tự động");
  if (bad) return { ok: false, error: bad };
  if (typeof v.enabled !== "boolean") return { ok: false, error: "Nối tiếp tự động phải là true/false" };
  const gap = v.gapSec ?? CHAIN_GAP_SEC.default;
  if (typeof gap !== "number" || !Number.isInteger(gap) || gap < CHAIN_GAP_SEC.min || gap > CHAIN_GAP_SEC.max) {
    return { ok: false, error: `Khoảng nghỉ giữa hai món phải từ ${CHAIN_GAP_SEC.min} đến ${CHAIN_GAP_SEC.max} giây` };
  }
  return { ok: true, value: { enabled: v.enabled, gapSec: gap } };
}

function parseAuctionResultSec(v: unknown): ParseResult<number> {
  if (typeof v !== "number" || !Number.isInteger(v) || v < RESULT_SEC.min || v > RESULT_SEC.max) {
    return { ok: false, error: `Thời gian hiện kết quả phải từ ${RESULT_SEC.min} đến ${RESULT_SEC.max} giây` };
  }
  return { ok: true, value: v };
}

function parseBots(v: unknown): ParseResult<BotSettings> {
  if (!isObj(v)) return { ok: false, error: "Cài đặt bot không hợp lệ" };
  const bad = onlyKeys(v, ["enabled", "count"], "Cài đặt bot");
  if (bad) return { ok: false, error: bad };
  if (typeof v.enabled !== "boolean") return { ok: false, error: "Bật bot phải là true/false" };
  if (typeof v.count !== "number" || !Number.isInteger(v.count) || v.count < 0 || v.count > BOTS_MAX) {
    return { ok: false, error: `Số bot phải là số nguyên từ 0 đến ${BOTS_MAX}` };
  }
  return { ok: true, value: { enabled: v.enabled, count: v.count } };
}

/** Trò nào thiếu trong giá trị đã lưu (trò thêm sau khi admin lưu lần trước) thì lấy mặc định (bật). */
function parseGames(v: unknown): ParseResult<GameToggles> {
  if (!isObj(v)) return { ok: false, error: "Cài đặt trò chơi không hợp lệ" };
  const ids = GAME_LIST.map((g) => g.id);
  const bad = onlyKeys(v, ids, "Trò chơi");
  if (bad) return { ok: false, error: bad };
  const out = { ...DEFAULT_GAMES };
  for (const id of ids) {
    if (v[id] === undefined) continue;
    if (typeof v[id] !== "boolean") return { ok: false, error: `Bật / tắt trò "${id}" phải là true/false` };
    out[id] = v[id] as boolean;
  }
  return { ok: true, value: out };
}

function parseTarotModel(v: unknown): ParseResult<string> {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t || t.length > 100 || !TAROT_MODEL_RE.test(t)) return { ok: false, error: "Tên model phải có dạng nhà-cung-cấp/tên-model, vd. anthropic/claude-haiku-5.5" };
  return { ok: true, value: t };
}

export const COLLABORATORS_MAX = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Danh sách email cộng tác viên: chữ thường, bỏ trùng, giữ thứ tự nhập. */
function parseCollaborators(v: unknown): ParseResult<string[]> {
  if (!Array.isArray(v)) return { ok: false, error: "Danh sách cộng tác viên phải là mảng email" };
  if (v.length > COLLABORATORS_MAX) return { ok: false, error: `Tối đa ${COLLABORATORS_MAX} cộng tác viên` };
  const out: string[] = [];
  for (const x of v) {
    const e = typeof x === "string" ? x.trim().toLowerCase() : "";
    if (!e || e.length > 254 || !EMAIL_RE.test(e)) return { ok: false, error: `Email cộng tác viên không hợp lệ: ${String(x).slice(0, 60)}` };
    if (!out.includes(e)) out.push(e);
  }
  return { ok: true, value: out };
}

/**
 * Cài đặt cộng tác viên được sửa (PUT /api/admin/settings): các tab Sân khấu (slide, nhạc, thư viện nhạc), Thông báo, Sự kiện
 * và Trò chơi.
 * Các cài đặt khác (tab Cài đặt, danh sách cộng tác viên) chỉ admin.
 */
export const COLLAB_SETTINGS: readonly (keyof MarketSettings)[] = ["stageSlides", "stageSlideSeconds", "stageMusic", "stageVideo", "stageLights", "stageTracks", "announcements", "streetBanners", "events", "games"];

interface FieldDef<K extends keyof MarketSettings> {
  /** Khóa trong bảng market_settings. */
  key: string;
  /** true → có trong catalog cho mọi người. */
  public: boolean;
  parse: (v: unknown) => ParseResult<MarketSettings[K]>;
}

export const SETTING_FIELDS: { [K in keyof MarketSettings]: FieldDef<K> } = {
  gateTheme: { key: "gate_theme", public: true, parse: parseGateTheme },
  gateTitle: { key: "gate_title", public: true, parse: parseGateTitle },
  stageSlides: { key: "stage_slides", public: true, parse: parseSlides },
  stageSlideSeconds: { key: "stage_slide_seconds", public: true, parse: parseSlideSeconds },
  stageMusic: { key: "stage_music", public: true, parse: parseMusic },
  stageVideo: { key: "stage_video", public: true, parse: parseBool("Hiện video trên màn hình sân khấu") },
  stageLights: { key: "stage_lights", public: true, parse: parseBool("Đèn sân khấu") },
  stageTracks: { key: "stage_tracks", public: false, parse: parseTracks },
  avatarStyle: { key: "avatar_style", public: true, parse: parseAvatarStyle },
  effects: { key: "effects", public: true, parse: parseEffects },
  showPerf: { key: "show_perf", public: true, parse: parseBool("Hiện bảng độ mượt") },
  nameTagBox: { key: "name_tag_box", public: true, parse: parseBool("Nền + viền tên trên đầu nhân vật") },
  donation: { key: "donation", public: true, parse: parseDonation },
  announcements: { key: "announcements", public: true, parse: parseAnnouncements },
  streetBanners: { key: "street_banners", public: true, parse: parseStreetBanners },
  events: { key: "events", public: true, parse: parseEvents },
  tarotAi: { key: "tarot_ai", public: true, parse: parseBool("Thầy Tarot AI") },
  tarotAiModel: { key: "tarot_ai_model", public: false, parse: parseTarotModel },
  tarotAiLimit: { key: "tarot_ai_limit", public: false, parse: parseTarotLimit },
  auctionPayment: { key: "auction_payment", public: false, parse: parseAuctionPayment },
  auctionChain: { key: "auction_chain", public: false, parse: parseAuctionChain },
  auctionResultSec: { key: "auction_result_sec", public: false, parse: parseAuctionResultSec },
  auctionWebhook: { key: "auction_webhook", public: false, parse: parseChatWebhook },
  auctionPublicWebhook: { key: "auction_public_webhook", public: false, parse: parseChatWebhook },
  auctionPublicNotify: { key: "auction_public_notify", public: false, parse: parseBool("Gửi tin đấu giá vào Space chung") },
  sellerWebhooks: { key: "seller_webhooks", public: false, parse: parseBool("Cho người bán tự khai webhook") },
  marketWebhook: { key: "market_webhook", public: false, parse: parseChatWebhook },
  donationWebhook: { key: "donation_webhook", public: false, parse: parseChatWebhook },
  collaborators: { key: "collaborators", public: false, parse: parseCollaborators },
  bots: { key: "bots", public: false, parse: parseBots },
  games: { key: "games", public: true, parse: parseGames },
};

export const SETTING_NAMES = Object.keys(SETTING_FIELDS) as (keyof MarketSettings)[];

/**
 * Kiểm tra body PUT /api/admin/settings: object chỉ gồm các trường đã biết (đổi một phần cũng được).
 * Trả về các trường đã chuẩn hóa, hoặc lỗi (tiếng Việt, hiện cho admin).
 */
export function parseSettingsPatch(body: unknown): ParseResult<Partial<MarketSettings>> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body phải là JSON object" };
  const src = body as Record<string, unknown>;
  const out: Partial<Record<keyof MarketSettings, unknown>> = {};
  const keys = Object.keys(src);
  if (!keys.length) return { ok: false, error: "Không có cài đặt nào để lưu" };
  for (const k of keys) {
    if (!(SETTING_NAMES as string[]).includes(k)) return { ok: false, error: `Không có cài đặt "${k.slice(0, 40)}"` };
    const r = SETTING_FIELDS[k as keyof MarketSettings].parse(src[k]);
    if (!r.ok) return r;
    out[k as keyof MarketSettings] = r.value;
  }
  return { ok: true, value: out as Partial<MarketSettings> };
}

/** Giữ lại phần công khai (bỏ thư viện nhạc). */
export function publicSettings(s: MarketSettings): PublicSettings {
  const out: Partial<Record<keyof MarketSettings, unknown>> = {};
  for (const k of SETTING_NAMES) if (SETTING_FIELDS[k].public) out[k] = s[k];
  return out as PublicSettings;
}

/**
 * Đọc settings từ dữ liệu không tin cậy (catalog cũ trong localStorage, server cũ): trường thiếu/hỏng → mặc định.
 * (Catalog không có stageTracks → [] — client trong chợ không cần thư viện, chỉ cần stageMusic.url.)
 */
export function normalizeSettings(v: unknown): MarketSettings {
  const src = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SETTINGS } as Record<keyof MarketSettings, unknown>;
  for (const k of SETTING_NAMES) {
    const r = SETTING_FIELDS[k].parse(src[k]);
    if (r.ok) out[k] = r.value;
  }
  return out as MarketSettings;
}
