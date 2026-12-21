import { describe, expect, it } from "vitest";
import { formatVnd } from "../../shared/notify.ts";
import { lotEndedText, lotStartedText, type LotEndInfo } from "./notify.ts";

const START = { id: 12, title: "Bình gốm", startPrice: 200_000, step: 10_000, endsAt: new Date("2026-12-21T08:30:00Z") };
const END: LotEndInfo = { id: 12, title: "Bình gốm", result: "sold", finalPrice: 450_000, bidCount: 7, winnerName: "An", winnerGoogleId: "123" };

describe("lotStartedText: tin món bắt đầu cho Space chung", () => {
  it("tên chợ trong cài đặt, mã món, giá khởi điểm, bước giá, giờ kết thúc (giờ VN), link trang đấu giá", () => {
    const t = lotStartedText(START, "https://cho.vn", "Chợ Tết");
    expect(t).toContain("*Chợ Tết*");
    expect(t).not.toContain("Chợ 3D");
    for (const s of ["DG12", "Bình gốm", formatVnd(200_000), formatVnd(10_000), "15:30", "<https://cho.vn/auction/|"]) expect(t).toContain(s);
  });

  it("tên chợ trống → Chợ 3D; chưa có PUBLIC_URL → không kèm link", () => {
    expect(lotStartedText(START, "https://cho.vn", "")).toContain("*Chợ 3D*");
    expect(lotStartedText(START, "", "Chợ Tết")).not.toContain("<");
  });

  it("tên món có cú pháp Google Chat → không thành tag / định dạng", () => {
    const t = lotStartedText({ ...START, title: "<users/all> *x*\ny" }, "", "Chợ");
    expect(t).not.toContain("<users/all>");
    expect(t).not.toContain("*x*");
  });
});

describe("lotEndedText: tin món chốt", () => {
  it("có người thắng → giá cuối, số lượt trả, tag người thắng", () => {
    const t = lotEndedText(END, "Chợ Tết");
    for (const s of ["*Chợ Tết*", "DG12", "Bình gốm", formatVnd(450_000), "7 lượt", "<users/123>"]) expect(t).toContain(s);
  });

  it("người thắng chưa có ID Google → tên in đậm, không có tag rỗng", () => {
    const t = lotEndedText({ ...END, winnerGoogleId: null }, "Chợ");
    expect(t).toContain("*An*");
    expect(t).not.toContain("<users/");
  });

  it("ID Google sai dạng không thành tag; tên người / món có cú pháp bị bỏ", () => {
    const t = lotEndedText({ ...END, winnerGoogleId: "all", winnerName: "<users/all>", title: "a*đậm*b" }, "Chợ");
    expect(t).not.toContain("<users/");
    expect(t).not.toContain("*đậm*");
  });

  it.each(["no_bids", "reserve_not_met"] as const)("%s → không có người thắng, không tag", (result) => {
    const t = lotEndedText({ ...END, result, finalPrice: null, winnerName: null, winnerGoogleId: null }, "");
    expect(t).toContain("không có người thắng");
    expect(t).toContain("*Chợ 3D*");
    expect(t).not.toContain("<users/");
  });
});
