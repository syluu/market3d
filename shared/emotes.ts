import { POSE_GROUND, POSE_LIE } from "./config.ts";

/**
 * Động tác của nhân vật. Có hai loại:
 *  - Động tác ngắn (pose = undefined): diễn `dur` giây rồi tự về đứng. Server chỉ chuyển tiếp tin "emote"
 *    cho người đang nhìn thấy, không lưu lại.
 *  - Tư thế giữ (pose = POSE_GROUND / POSE_LIE): lưu trong Player.pose để người đến sau vẫn thấy.
 *    Bấm lại lần nữa hoặc đi tiếp thì đứng dậy.
 * Phím tắt là số thứ tự trong danh sách (1–8). `cmds`: lệnh chat, so sánh sau khi bỏ dấu và khoảng trắng.
 */
export interface Emote {
  id: number;
  icon: string;
  label: string;
  cmds: string[];
  /** Thời lượng (giây) của động tác ngắn. */
  dur: number;
  pose?: number;
}

export const EMOTE_RAISE = 1;
export const EMOTE_WAVE = 2;
export const EMOTE_CHEER = 3;
export const EMOTE_CLAP = 4;
export const EMOTE_JUMP = 5;
export const EMOTE_BOW = 6;
export const EMOTE_GROUND = 7;
export const EMOTE_LIE = 8;

export const EMOTES: readonly Emote[] = [
  { id: EMOTE_RAISE, icon: "🙋", label: "Giơ tay", cmds: ["giotay", "raise"], dur: 2.5 },
  { id: EMOTE_WAVE, icon: "👋", label: "Vẫy tay", cmds: ["vay", "vaytay", "wave", "hi"], dur: 2.5 },
  { id: EMOTE_CHEER, icon: "🙌", label: "Hoan hô", cmds: ["hoanho", "cheer"], dur: 2.2 },
  { id: EMOTE_CLAP, icon: "👏", label: "Vỗ tay", cmds: ["votay", "clap"], dur: 2.2 },
  { id: EMOTE_JUMP, icon: "🦘", label: "Nhảy", cmds: ["nhay", "jump"], dur: 0.9 },
  { id: EMOTE_BOW, icon: "🙇", label: "Cúi chào", cmds: ["cuichao", "chao", "bow"], dur: 2.2 },
  { id: EMOTE_GROUND, icon: "🧘", label: "Ngồi bệt", cmds: ["ngoi", "ngoibet", "sit"], dur: 0, pose: POSE_GROUND },
  { id: EMOTE_LIE, icon: "🛌", label: "Nằm", cmds: ["nam", "lie"], dur: 0, pose: POSE_LIE },
];

/** Mỗi người tối đa 1 động tác mỗi chừng này ms (server bỏ qua phần dư). */
export const EMOTE_COOLDOWN_MS = 700;

export const emoteById = (id: unknown): Emote | undefined =>
  typeof id === "number" ? EMOTES.find((e) => e.id === id) : undefined;

/** Tư thế giữ do động tác tạo ra (ngồi bệt, nằm): đi tiếp là đứng dậy. */
export const isRestPose = (pose: number) => pose === POSE_GROUND || pose === POSE_LIE;

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/[\s_-]+/g, "");

/**
 * Lệnh chat: "/vẫy", "/ngồi bệt", "/NHAY"… → động tác. Trả về null nếu không phải lệnh (không bắt đầu bằng "/"),
 * undefined nếu là lệnh nhưng không có động tác đó.
 */
export function emoteFromCommand(text: string): Emote | null | undefined {
  const t = text.trim();
  if (!t.startsWith("/")) return null;
  const c = fold(t.slice(1));
  return EMOTES.find((e) => e.cmds.includes(c));
}
