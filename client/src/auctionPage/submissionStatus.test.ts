import { describe, expect, it } from "vitest";
import { submissionStatus } from "./submissionStatus.ts";
import type { MySubmission } from "../../../shared/auction.ts";

const sub = (x: Partial<MySubmission> = {}): MySubmission => ({
  id: 1, title: "Loa", description: "", images: ["a"], startPrice: 500_000, payout: null, status: "pending",
  rejectReason: null, startsAt: null, result: null, finalPrice: null, payStatus: null, ownerPaidAt: null,
  submittedAt: "2026-12-11T00:00:00.000Z", ...x,
});
const now = Date.parse("2026-12-11T03:00:00.000Z");
const sold = { status: "ended", result: "sold", finalPrice: 1_250_000, payStatus: "paid" } as const;

describe("submissionStatus", () => {
  it("chờ duyệt", () => expect(submissionStatus(sub(), now)).toBe("Chờ duyệt"));
  it("bị từ chối kèm lý do", () =>
    expect(submissionStatus(sub({ status: "rejected", rejectReason: "Ảnh mờ" }), now)).toBe("Bị từ chối: Ảnh mờ"));
  it("đã duyệt, chờ lên lịch", () =>
    expect(submissionStatus(sub({ status: "draft" }), now)).toBe("Đã duyệt, chờ lên lịch"));
  it("đã lên lịch", () =>
    expect(submissionStatus(sub({ status: "scheduled", startsAt: "2026-12-11T13:05:00.000Z" }), now)).toMatch(/^Đấu lúc \S+/));
  it("đã lên lịch nhưng quá giờ bắt đầu", () =>
    expect(submissionStatus(sub({ status: "scheduled", startsAt: "2026-12-11T02:00:00.000Z" }), now)).toBe("Sắp đấu"));
  it("đang đấu", () => expect(submissionStatus(sub({ status: "live" }), now)).toBe("Đang đấu"));
  it("đã bán, chưa trả chủ món", () =>
    expect(submissionStatus(sub(sold), now)).toBe("Đã bán 1.250.000 đ — bạn nhận 500.000 đ, quyên góp 750.000 đ"));
  it("đã nhận tiền", () =>
    expect(submissionStatus(sub({ ...sold, ownerPaidAt: "2026-12-11T02:00:00.000Z" }), now)).toBe("Đã nhận tiền 500.000 đ"));
  it("không bán được", () => {
    for (const result of ["no_bids", "reserve_not_met"] as const)
      expect(submissionStatus(sub({ status: "ended", result }), now)).toBe("Không bán được");
    expect(submissionStatus(sub({ status: "cancelled" }), now)).toBe("Không bán được");
  });
  it("đang xử lý kết quả", () =>
    expect(submissionStatus(sub({ status: "ended", result: "void" }), now)).toBe("Đang xử lý kết quả"));
});
