import { startLabel, vnd } from "../auction/store.ts";
import { ownerSplit, type MySubmission } from "../../../shared/auction.ts";

/** Trạng thái món đăng ký như chủ món đọc: một câu, đủ để biết bước tiếp theo. nowMs: giờ server (ms) cho nhãn "Đấu lúc". */
export function submissionStatus(s: MySubmission, nowMs: number): string {
  switch (s.status) {
    case "pending": return "Chờ duyệt";
    case "rejected": return `Bị từ chối: ${s.rejectReason ?? "không nêu lý do"}`;
    case "draft": return "Đã duyệt, chờ lên lịch";
    case "scheduled": return s.startsAt && Date.parse(s.startsAt) > nowMs ? `Đấu lúc ${startLabel(s.startsAt)}` : "Sắp đấu";
    case "live": return "Đang đấu";
    case "cancelled": return "Không bán được";
    case "ended": break;
  }
  if (s.result === "void") return "Đang xử lý kết quả";
  if (s.result === "sold" && s.finalPrice !== null) {
    const { owner, charity } = ownerSplit(s.finalPrice, s.startPrice);
    return s.ownerPaidAt
      ? `Đã nhận tiền ${vnd(owner)}`
      : `Đã bán ${vnd(s.finalPrice)} — bạn nhận ${vnd(owner)}, quyên góp ${vnd(charity)}`;
  }
  if (s.result === "no_bids" || s.result === "reserve_not_met") return "Không bán được";
  return "Đã kết thúc";
}
