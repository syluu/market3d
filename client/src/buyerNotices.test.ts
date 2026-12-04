import { describe, expect, it } from "vitest";
import { noticeToast, wonReminder } from "./buyerNotices.ts";

describe("thông báo cho người mua", () => {
  it("đơn đổi trạng thái → popup đúng nội dung, bấm mở đơn của tôi", () => {
    const t = noticeToast({ kind: "order", orderId: 12, code: "#12", status: "paid", stall: "Trà sữa", reason: null });
    expect(t).toMatchObject({ key: "bo12", tone: "paid", title: "✅ Đơn #12 đã được người bán xác nhận" });
    expect(typeof t.open).toBe("function");
    expect(noticeToast({ kind: "order", orderId: 12, code: "#12", status: "cancelled", stall: "Trà sữa", reason: "Hết hàng" }).body).toBe("Lý do: Hết hàng");
    expect(noticeToast({ kind: "order", orderId: 12, code: "#12", status: "completed", stall: "Trà sữa", reason: null }).title).toMatch(/đã giao/);
  });

  it("đấu giá: đã nhận tiền / hủy kết quả / được mời mua", () => {
    const base = { kind: "auction" as const, lotId: 3, title: "Loa", amount: 500_000 };
    expect(noticeToast({ ...base, event: "pay", payStatus: "paid" }).title).toBe('✅ Đã nhận tiền món đấu giá "Loa"');
    expect(noticeToast({ ...base, event: "void", payStatus: null, amount: null }).title).toMatch(/đã bị hủy/);
    const offer = noticeToast({ ...base, event: "offer", payStatus: "unpaid" });
    expect(offer.title).toBe('🎉 Bạn được mời mua "Loa"');
    expect(offer.body).toContain("500.000 đ");
  });

  it("nhắc món đấu giá chưa thanh toán khi vào chợ", () => {
    expect(wonReminder([])).toBeNull();
    expect(wonReminder([{ lotId: 1 }, { lotId: 2 }])?.title).toBe("🔨 Bạn có 2 món đấu giá đã thắng chưa thanh toán");
  });
});
