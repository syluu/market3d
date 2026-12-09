/**
 * Bộ bài Tarot của lều xem bói (client/src/tarotTent.ts, tarotReading.ts; server/tarot.ts viết prompt AI): 22 lá Ẩn chính (Major Arcana), hình vẽ bằng CSS +
 * biểu tượng, không dùng tranh của bộ bài nào. Phần thuần (rút bài, ghép lời giải), có test.
 *
 * Giọng văn nhẹ nhàng, tích cực: chỉ dùng chiều xuôi, lá "đáng sợ" (XIII, XV) đổi tên theo nghĩa chuyển hóa / cám dỗ.
 * Chỉ để giải trí.
 */

export type TopicId = "general" | "love" | "work" | "money";

export interface TarotCard {
  /** 0 … 21 */
  n: number;
  roman: string;
  en: string;
  vi: string;
  glyph: string;
  /** Hai màu nền (trên → dưới) của mặt bài. */
  hue: [string, string];
  key: string;
  general: string;
  love: string;
  work: string;
  money: string;
  /** Lời dặn của thầy khi lá này ở vị trí Tương lai. */
  advice: string;
}

export const TOPICS: readonly { id: TopicId; icon: string; label: string }[] = [
  { id: "general", icon: "🌟", label: "Tổng quan" },
  { id: "love", icon: "💞", label: "Tình duyên" },
  { id: "work", icon: "💼", label: "Công việc" },
  { id: "money", icon: "💰", label: "Tài lộc" },
];

export const POSITIONS: readonly { label: string; hint: string }[] = [
  { label: "Quá khứ", hint: "Điều đã đưa bạn tới đây" },
  { label: "Hiện tại", hint: "Năng lượng của bạn lúc này" },
  { label: "Tương lai", hint: "Điều đang chờ phía trước" },
];

/** Số lá bài úp trên bàn để khách chọn. */
export const FAN_SIZE = 12;
/** Số lá khách chọn (Quá khứ, Hiện tại, Tương lai). */
export const PICK = POSITIONS.length;

const card = (
  n: number, roman: string, en: string, vi: string, glyph: string, hue: [string, string], key: string,
  general: string, love: string, work: string, money: string, advice: string,
): TarotCard => ({ n, roman, en, vi, glyph, hue, key, general, love, work, money, advice });

export const TAROT_DECK: readonly TarotCard[] = [
  card(0, "0", "The Fool", "Chàng Khờ", "🎒", ["#ffe29a", "#f29a5c"], "Khởi đầu mới · tự do",
    "Một hành trình mới đang mở ra, cứ mạnh dạn bước đi với trái tim nhẹ nhõm.",
    "Một mối quan hệ tươi mới, hồn nhiên; đừng ngại mở lòng.",
    "Thời điểm tốt để thử một hướng đi mới hoặc học điều chưa biết.",
    "Cứ thử cơ hội nhỏ, nhưng nhớ để dành một khoản phòng thân.",
    "Cứ bắt đầu đi, phần còn lại sẽ rõ dần trên đường."),
  card(1, "I", "The Magician", "Nhà Ảo Thuật", "🪄", ["#ffd36b", "#e0602f"], "Năng lực · hành động",
    "Bạn đã có đủ công cụ trong tay, chỉ cần bắt tay vào làm.",
    "Sự chủ động và chân thành của bạn sẽ tạo nên điều kỳ diệu.",
    "Ý tưởng của bạn sẵn sàng thành hiện thực, hãy trình bày thật tự tin.",
    "Khéo léo xoay xở sẽ mở ra một nguồn thu mới.",
    "Tin vào khả năng của mình và hành động ngay hôm nay."),
  card(2, "II", "The High Priestess", "Nữ Tư Tế", "🌙", ["#9fb6ff", "#3b3f9e"], "Trực giác · tĩnh lặng",
    "Hãy lắng nghe trực giác, câu trả lời đã nằm sẵn trong bạn.",
    "Có những cảm xúc chưa nói thành lời; kiên nhẫn sẽ giúp bạn hiểu.",
    "Quan sát kỹ trước khi quyết, thông tin quan trọng sắp lộ diện.",
    "Chưa vội chi tiêu lớn, chờ thêm thông tin sẽ có lợi.",
    "Dành chút yên tĩnh cho mình, trực giác sẽ dẫn đường."),
  card(3, "III", "The Empress", "Nữ Hoàng", "🌸", ["#ffc7dd", "#d9578f"], "Sung túc · chăm sóc",
    "Một giai đoạn đủ đầy, những gì bạn vun trồng đang đơm hoa.",
    "Tình cảm ấm áp, được chăm sóc và biết chăm sóc.",
    "Sáng tạo dồi dào, dự án nuôi dưỡng lâu nay sắp cho quả ngọt.",
    "Tài chính ổn định, hợp để đầu tư cho bản thân và gia đình.",
    "Hãy chăm sóc mình như cách bạn vẫn chăm sóc người khác."),
  card(4, "IV", "The Emperor", "Hoàng Đế", "👑", ["#ffb38a", "#b8322a"], "Kỷ luật · vững vàng",
    "Sự ổn định đến từ kế hoạch rõ ràng và kỷ luật.",
    "Một chỗ dựa vững chắc; sự cam kết làm tình cảm thêm bền.",
    "Bạn sẵn sàng nhận vai trò dẫn dắt, hãy đặt mục tiêu thật rõ.",
    "Lập ngân sách cụ thể, tiền sẽ vào đúng chỗ.",
    "Đặt nền móng vững, mọi thứ sẽ đứng lâu."),
  card(5, "V", "The Hierophant", "Người Dẫn Dắt", "📜", ["#f3e1b0", "#a8742c"], "Truyền thống · lời khuyên",
    "Lời khuyên từ người đi trước sẽ rất giá trị lúc này.",
    "Mối quan hệ nghiêm túc, hướng tới sự gắn bó lâu dài.",
    "Học hỏi người có kinh nghiệm, làm theo quy trình chuẩn sẽ hiệu quả.",
    "Cách làm quen thuộc, chắc chắn sẽ an toàn hơn mạo hiểm.",
    "Đừng ngại hỏi, một lời chỉ dẫn tiết kiệm được nhiều công sức."),
  card(6, "VI", "The Lovers", "Tình Nhân", "💞", ["#ffc2c7", "#e04a6a"], "Lựa chọn · gắn kết",
    "Một lựa chọn quan trọng, hãy chọn điều hợp với giá trị của bạn.",
    "Sự đồng điệu tâm hồn; tình cảm đang rất đẹp.",
    "Hợp tác ăn ý sẽ mang lại kết quả hơn mong đợi.",
    "Cân nhắc kỹ giữa hai lựa chọn, chọn bằng cả lý trí lẫn trái tim.",
    "Chọn điều khiến bạn được là chính mình."),
  card(7, "VII", "The Chariot", "Cỗ Xe", "🏇", ["#b9e3ff", "#2f6fc4"], "Quyết tâm · chiến thắng",
    "Ý chí mạnh mẽ sẽ đưa bạn vượt qua mọi trở ngại.",
    "Chủ động tiến tới, tình cảm sẽ có bước tiến rõ rệt.",
    "Bạn đang trên đà thắng, cứ giữ vững tay lái.",
    "Tập trung vào mục tiêu tài chính, bạn sẽ đạt được.",
    "Giữ vững hướng đi, đích đến đã gần."),
  card(8, "VIII", "Strength", "Sức Mạnh", "🦁", ["#ffe0a3", "#d98a2b"], "Can đảm · dịu dàng",
    "Sức mạnh thật sự nằm ở sự kiên nhẫn và lòng tốt.",
    "Sự bao dung giúp hai người hiểu nhau hơn.",
    "Bình tĩnh xử lý áp lực, bạn sẽ được mọi người nể phục.",
    "Kiềm chế mua sắm theo cảm hứng, ví sẽ dày lên.",
    "Mềm mỏng mà kiên định, bạn mạnh hơn bạn nghĩ."),
  card(9, "IX", "The Hermit", "Ẩn Sĩ", "🏮", ["#c9b8f0", "#4b3a7a"], "Suy ngẫm · tìm kiếm",
    "Một khoảng lặng để nhìn lại và hiểu mình hơn.",
    "Dành thời gian cho bản thân giúp bạn biết mình thật sự cần gì.",
    "Đào sâu chuyên môn, ngọn đèn hiểu biết sẽ soi đường.",
    "Sống tối giản một thời gian, bạn sẽ thấy nhẹ nhõm.",
    "Chậm lại một chút, ánh sáng ở ngay trong bạn."),
  card(10, "X", "Wheel of Fortune", "Bánh Xe Số Phận", "🎡", ["#b6f0d8", "#2a9d8f"], "Vận may · đổi vận",
    "Vận may đang xoay chiều theo hướng tốt cho bạn.",
    "Một cuộc gặp tình cờ có thể thay đổi nhiều điều.",
    "Cơ hội bất ngờ xuất hiện, hãy sẵn sàng nắm lấy.",
    "Có lộc bất ngờ, nhưng nhớ tiêu xài có kế hoạch.",
    "Đón nhận thay đổi, bánh xe đang quay về phía bạn."),
  card(11, "XI", "Justice", "Công Lý", "⚖️", ["#d6e4f0", "#56718f"], "Công bằng · rõ ràng",
    "Mọi việc sẽ được cân bằng, gieo điều tốt sẽ gặt điều tốt.",
    "Thẳng thắn và công bằng giúp tình cảm bền vững.",
    "Hợp đồng, giấy tờ suôn sẻ nếu bạn làm rõ ràng từ đầu.",
    "Thu chi minh bạch giúp bạn luôn yên tâm.",
    "Hãy trung thực với mình và với người khác."),
  card(12, "XII", "The Hanged Man", "Người Treo Ngược", "🙃", ["#c4f1f9", "#3a8fb7"], "Góc nhìn mới · chờ đợi",
    "Thử nhìn mọi chuyện từ một góc khác, bạn sẽ thấy lối ra.",
    "Tạm dừng một chút để thấu hiểu đối phương hơn.",
    "Đừng vội; chờ đúng thời điểm sẽ có lợi hơn.",
    "Hoãn một khoản chi lớn lại là quyết định khôn ngoan.",
    "Buông bớt một chút, mọi thứ sẽ tự sáng tỏ."),
  card(13, "XIII", "Transformation", "Chuyển Hóa", "🦋", ["#e2c6ff", "#6a3fa0"], "Khép lại · làm mới",
    "Một chương cũ khép lại, nhường chỗ cho điều tốt đẹp hơn.",
    "Buông bỏ thói quen cũ, tình cảm sẽ được làm mới.",
    "Thay đổi cách làm sẽ mở ra một giai đoạn phát triển mới.",
    "Cắt bớt khoản chi không cần thiết, dòng tiền sẽ khoẻ lại.",
    "Mạnh dạn khép lại điều cũ để đón điều mới."),
  card(14, "XIV", "Temperance", "Tiết Độ", "🍵", ["#d4f5c9", "#4e9a5b"], "Cân bằng · hài hoà",
    "Sự điều độ giúp mọi thứ hài hoà và êm ả.",
    "Nhẹ nhàng, từ tốn; tình cảm hoà hợp như chén trà ấm.",
    "Phối hợp nhịp nhàng giữa các bên sẽ mang lại thành công.",
    "Thu chi cân đối, không thiếu cũng không thừa.",
    "Mọi thứ vừa đủ là đẹp nhất."),
  card(15, "XV", "Temptation", "Cám Dỗ", "🍭", ["#ffb3d1", "#8e2a5c"], "Cám dỗ · ràng buộc",
    "Nhận ra thói quen đang níu chân bạn là bước đầu để tự do.",
    "Đừng để ghen tuông hay tính sở hữu làm mờ tình cảm.",
    "Cẩn thận với lời hứa quá hấp dẫn, đọc kỹ trước khi ký.",
    "Hạn chế mua sắm vì cám dỗ nhất thời.",
    "Bạn luôn có quyền buông những gì không tốt cho mình."),
  card(16, "XVI", "The Tower", "Toà Tháp", "⚡", ["#ffd9a0", "#c2410c"], "Bất ngờ · xây lại",
    "Một thay đổi bất ngờ giúp bạn xây lại nền móng vững hơn.",
    "Một sự thật được nói ra giúp hai người gần nhau hơn.",
    "Kế hoạch có thể phải sửa, nhưng phiên bản mới sẽ tốt hơn.",
    "Có thể có khoản chi đột xuất, quỹ dự phòng sẽ giúp bạn vững vàng.",
    "Sau cơn mưa trời lại sáng."),
  card(17, "XVII", "The Star", "Ngôi Sao", "⭐", ["#c8e6ff", "#4062bb"], "Hy vọng · chữa lành",
    "Hy vọng đang toả sáng, những điều tốt đẹp đang tới.",
    "Tình cảm được chữa lành, niềm tin được nhen lại.",
    "Ước mơ nghề nghiệp đang đến gần, cứ tiếp tục cố gắng.",
    "Tài chính dần hồi phục, tương lai sáng sủa.",
    "Hãy giữ niềm tin, ngôi sao của bạn đang sáng."),
  card(18, "XVIII", "The Moon", "Mặt Trăng", "🌕", ["#d9d4ff", "#3a3470"], "Mơ hồ · cảm xúc",
    "Có điều chưa rõ ràng, hãy đi chậm và tin vào cảm nhận.",
    "Nói chuyện cởi mở sẽ xua tan những hiểu lầm nhỏ.",
    "Kiểm tra lại thông tin trước khi quyết định.",
    "Tránh những khoản đầu tư mập mờ.",
    "Đi chậm trong sương, bình minh sẽ tới."),
  card(19, "XIX", "The Sun", "Mặt Trời", "☀️", ["#fff3a3", "#f59e0b"], "Niềm vui · thành công",
    "Niềm vui và thành công rực rỡ đang đến với bạn.",
    "Hạnh phúc, ấm áp và tràn đầy tiếng cười.",
    "Nỗ lực của bạn được ghi nhận, bạn đang toả sáng.",
    "Tài lộc hanh thông, đáng để ăn mừng một chút.",
    "Cứ cười thật tươi, hôm nay là ngày của bạn."),
  card(20, "XX", "Awakening", "Thức Tỉnh", "📯", ["#ffe6c7", "#c06a2b"], "Tiếng gọi · cơ hội thứ hai",
    "Một tiếng gọi mới, cơ hội thứ hai đang chờ bạn.",
    "Hàn gắn và tha thứ mở ra một khởi đầu mới.",
    "Bạn được ghi nhận, hoặc nhận ra điều mình thật sự muốn làm.",
    "Xem lại kế hoạch tài chính, bạn sẽ thấy hướng đi tốt hơn.",
    "Lắng nghe tiếng gọi bên trong và đáp lại nó."),
  card(21, "XXI", "The World", "Thế Giới", "🌍", ["#c9f2e1", "#1f7a6a"], "Hoàn thành · viên mãn",
    "Một chặng đường hoàn thành viên mãn, đáng để tự hào.",
    "Tình cảm trọn vẹn, cùng nhau bước tới một cột mốc mới.",
    "Dự án về đích, mở ra cơ hội rộng hơn, có thể ở nơi xa.",
    "Mục tiêu tài chính đã trong tầm tay, hãy tự thưởng cho mình.",
    "Hãy ăn mừng những gì bạn đã đạt được."),
];

/** Xáo bài (Fisher–Yates) bằng `rng` ∈ [0, 1); trả mảng mới. */
export function shuffled<T>(list: readonly T[], rng: () => number = Math.random): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Bày FAN_SIZE lá úp (khác nhau) lên bàn. */
export function dealFan(rng: () => number = Math.random): TarotCard[] {
  return shuffled(TAROT_DECK, rng).slice(0, FAN_SIZE);
}

export interface ReadingLine { position: string; hint: string; card: TarotCard; text: string }
export interface Reading { topic: TopicId; lines: ReadingLine[]; advice: string }

/** Ghép lời giải cho các lá đã chọn (theo thứ tự Quá khứ, Hiện tại, Tương lai) theo chủ đề. */
export function readingFor(cards: readonly TarotCard[], topic: TopicId): Reading {
  if (cards.length !== PICK) throw new Error(`Cần đúng ${PICK} lá`);
  const lines = cards.map((c, i) => ({ position: POSITIONS[i].label, hint: POSITIONS[i].hint, card: c, text: c[topic] }));
  return { topic, lines, advice: cards[PICK - 1].advice };
}
