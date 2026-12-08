import { POSE_BAR, POSE_DANCE, POSE_GROUND, POSE_HIPHOP, POSE_INCENSE, POSE_KNEEL, POSE_LIE, isDancePose } from "./config.ts";

/**
 * Động tác của nhân vật. Có hai loại:
 *  - Động tác ngắn (pose = undefined): diễn `dur` giây rồi tự về đứng. Server chỉ chuyển tiếp tin "emote"
 *    cho người đang nhìn thấy, không lưu lại.
 *  - Tư thế giữ (pose = POSE_GROUND / POSE_LIE / POSE_KNEEL / các điệu nhảy): lưu trong Player.pose để người đến sau vẫn thấy.
 *    Bấm lại lần nữa hoặc đi tiếp thì đứng dậy.
 * Phím tắt theo thứ tự trong danh sách (EMOTE_KEYS). `cmds`: lệnh chat, so sánh sau khi bỏ dấu và khoảng trắng.
 */
export interface Emote {
  id: number;
  icon: string;
  label: string;
  cmds: string[];
  /** Thời lượng (giây) của động tác ngắn. */
  dur: number;
  pose?: number;
  /** Làm được cả khi đang ngồi ghế người bán (mời khách). */
  seated?: boolean;
}

export const EMOTE_RAISE = 1;
export const EMOTE_WAVE = 2;
export const EMOTE_CHEER = 3;
export const EMOTE_CLAP = 4;
export const EMOTE_JUMP = 5;
export const EMOTE_BOW = 6;
export const EMOTE_GROUND = 7;
export const EMOTE_LIE = 8;
export const EMOTE_DANCE = 9;
export const EMOTE_LAUGH = 10;
export const EMOTE_NOPE = 11;
export const EMOTE_BECKON = 12;
export const EMOTE_PRAY = 13;
export const EMOTE_KNEEL = 14;
export const EMOTE_WOW = 15;
export const EMOTE_HIPHOP = 16;
export const EMOTE_BAR = 17;

export const EMOTES: readonly Emote[] = [
  { id: EMOTE_RAISE, icon: "🙋", label: "Giơ tay", cmds: ["giotay", "raise"], dur: 2.5 },
  { id: EMOTE_WAVE, icon: "👋", label: "Vẫy tay", cmds: ["vay", "vaytay", "wave", "hi"], dur: 2.5 },
  { id: EMOTE_CHEER, icon: "🙌", label: "Hoan hô", cmds: ["hoanho", "cheer"], dur: 2.2 },
  { id: EMOTE_CLAP, icon: "👏", label: "Vỗ tay", cmds: ["votay", "clap"], dur: 2.2 },
  { id: EMOTE_JUMP, icon: "🦘", label: "Nhảy", cmds: ["nhay", "jump"], dur: 0.9 },
  { id: EMOTE_BOW, icon: "🙇", label: "Cúi chào", cmds: ["cuichao", "chao", "bow"], dur: 2.2 },
  { id: EMOTE_GROUND, icon: "🧘", label: "Ngồi bệt", cmds: ["ngoi", "ngoibet", "sit"], dur: 0, pose: POSE_GROUND },
  { id: EMOTE_LIE, icon: "🛌", label: "Nằm", cmds: ["nam", "lie"], dur: 0, pose: POSE_LIE },
  { id: EMOTE_DANCE, icon: "💃", label: "Nhảy múa", cmds: ["mua", "nhaymua", "dance"], dur: 0, pose: POSE_DANCE },
  { id: EMOTE_LAUGH, icon: "😂", label: "Cười", cmds: ["cuoi", "haha", "laugh"], dur: 2.5 },
  { id: EMOTE_NOPE, icon: "🙅", label: "Thôi khỏi", cmds: ["thoi", "khong", "lacdau", "no"], dur: 2.2 },
  { id: EMOTE_BECKON, icon: "👐", label: "Mời khách", cmds: ["moi", "moikhach", "come"], dur: 2.6, seated: true },
  { id: EMOTE_PRAY, icon: "🙏", label: "Chắp tay lạy", cmds: ["lay", "chaptay", "pray"], dur: 3.8 },
  { id: EMOTE_KNEEL, icon: "🧎", label: "Quỳ gối", cmds: ["quy", "quygoi", "kneel"], dur: 0, pose: POSE_KNEEL },
  { id: EMOTE_WOW, icon: "😮", label: "Ngạc nhiên", cmds: ["ngacnhien", "wow", "oa"], dur: 2 },
  // Hai điệu nhảy thêm sau: nằm sau phím tắt cuối (giữ nguyên phím của các động tác cũ), bấm trong bảng hoặc gõ lệnh.
  { id: EMOTE_HIPHOP, icon: "🕺", label: "Hip hop", cmds: ["hiphop", "hip"], dur: 0, pose: POSE_HIPHOP },
  { id: EMOTE_BAR, icon: "🤘", label: "Nhảy bar", cmds: ["nhaybar", "bar", "quay"], dur: 0, pose: POSE_BAR },
];

/** Phím tắt theo thứ tự trong bảng: 1–9, 0, -, =. Động tác sau phím cuối chỉ có trong bảng và lệnh chat. */
export const EMOTE_KEYS = "1234567890-=";

/**
 * Bong bóng cảm xúc: emoji bay lên trên đầu rồi mờ đi. Không đổi tư thế, làm được cả khi đang ngồi ghế.
 * Server chỉ chuyển tiếp tin "react" cho người đang nhìn thấy.
 */
export const REACTIONS: readonly { id: number; icon: string; label: string }[] = [
  { id: 1, icon: "❤️", label: "Thả tim" },
  { id: 2, icon: "😂", label: "Buồn cười" },
  { id: 3, icon: "😮", label: "Ngạc nhiên" },
  { id: 4, icon: "👍", label: "Thích" },
  { id: 5, icon: "🔥", label: "Đỉnh" },
  { id: 6, icon: "🎉", label: "Chúc mừng" },
];
export const reactionById = (id: unknown) => (typeof id === "number" ? REACTIONS.find((r) => r.id === id) : undefined);
/** Bong bóng cảm xúc: tối đa 1 lần mỗi chừng này ms (bấm liên tục vẫn ra từng tim một). */
export const REACT_COOLDOWN_MS = 250;

/** Mỗi người tối đa 1 động tác mỗi chừng này ms (server bỏ qua phần dư). */
export const EMOTE_COOLDOWN_MS = 700;

export const emoteById = (id: unknown): Emote | undefined =>
  typeof id === "number" ? EMOTES.find((e) => e.id === id) : undefined;

/** Tư thế giữ do động tác tạo ra (ngồi bệt, nằm, quỳ gối, các điệu nhảy, thắp hương): đi tiếp là đứng dậy. */
export const isRestPose = (pose: number) =>
  pose === POSE_GROUND || pose === POSE_LIE || pose === POSE_KNEEL || pose === POSE_INCENSE || isDancePose(pose);

/**
 * Nhịp nhảy: mỗi người nhảy tính từ mốc riêng (Player.dance, giờ server). Chọn "nhảy cùng" ai đó thì lấy
 * mốc (và điệu) của họ nên cùng phách, cùng đổi động tác. Mỗi bài nhảy dài DANCE_BAR_BEATS nhịp rồi lặp lại.
 */
export const DANCE_BPM = 120;
export const DANCE_BAR_BEATS = 8;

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
