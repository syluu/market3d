import { describe, expect, it } from "vitest";
import {
  BID_MAX_STEPS, checkBid, closeResult, effectiveStart, extendEnd, maxBid, minBid, ownerSplit, parseLotInput, parseSubmissionInput, PRICE_MAX, reserveProblem, submissionDefaults, suggestStep, DURATION_SEC, EXTEND_SEC,
} from "./auction.ts";

const fresh = { startPrice: 100_000, step: 10_000, currentPrice: null, bidCount: 0 };
const after = { startPrice: 100_000, step: 10_000, currentPrice: 150_000, bidCount: 3 };
const IMG = "auction/0b7a3c1e-1234-4abc-8def-0123456789ab.webp";

describe("giá được trả", () => {
  it("lần đầu ≥ giá khởi điểm, sau đó ≥ giá hiện tại + 1 bước", () => {
    expect(minBid(fresh)).toBe(100_000);
    expect(minBid(after)).toBe(160_000);
    expect(checkBid(fresh, 100_000)).toEqual({ ok: true });
    expect(checkBid(fresh, 99_999)).toMatchObject({ ok: false, low: true });
    expect(checkBid(after, 160_000)).toEqual({ ok: true });
    expect(checkBid(after, 159_000)).toMatchObject({ ok: false, low: true, error: expect.stringContaining("160.000") });
  });
  it("tối đa 100 bước một lần (chặn gõ thừa số 0), không quá 1 tỷ", () => {
    expect(maxBid(after)).toBe(150_000 + 10_000 * BID_MAX_STEPS);
    expect(checkBid(after, maxBid(after))).toEqual({ ok: true });
    const r = checkBid(after, maxBid(after) + 1);
    expect(r).toMatchObject({ ok: false });
    expect((r as { low?: boolean }).low).toBeUndefined();
    expect(maxBid({ ...after, currentPrice: PRICE_MAX - 1 })).toBe(PRICE_MAX);
  });
  it("số tiền phải là số nguyên dương", () => {
    for (const v of [null, "160000", 160_000.5, -1, 0, NaN, Infinity]) expect(checkBid(after, v).ok, String(v)).toBe(false);
  });
});

describe("cộng giờ", () => {
  const end = 1_000_000;
  it("trả trong cửa sổ cuối thì cộng dồn thêm (còn 40 s, cộng 60 s → còn 100 s)", () => {
    expect(extendEnd(end, end - 40_000, 60, 60)).toBe(end + 60_000);
    expect(extendEnd(end, end - 60_000, 60, 60)).toBe(end + 60_000); // đúng mép cửa sổ vẫn cộng
  });
  it("ngoài cửa sổ hoặc tắt cộng giờ thì giữ nguyên", () => {
    expect(extendEnd(end, end - 60_001, 60, 60)).toBe(end);
    expect(extendEnd(end, end - 10_000, 0, 60)).toBe(end);
    expect(extendEnd(end, end - 10_000, 60, 0)).toBe(end);
  });
});

describe("kết quả khi hết giờ", () => {
  it("không ai trả / chưa đạt giá sàn / bán (đúng bằng giá sàn là đạt)", () => {
    expect(closeResult({ bidCount: 0, currentPrice: null, reservePrice: null })).toBe("no_bids");
    expect(closeResult({ bidCount: 2, currentPrice: 190_000, reservePrice: 200_000 })).toBe("reserve_not_met");
    expect(closeResult({ bidCount: 2, currentPrice: 200_000, reservePrice: 200_000 })).toBe("sold");
    expect(closeResult({ bidCount: 1, currentPrice: 100_000, reservePrice: null })).toBe("sold");
  });
});

describe("giờ mở thực tế", () => {
  it("không sớm hơn giờ hẹn, không sớm hơn lúc món trước chốt + khoảng hiện kết quả", () => {
    expect(effectiveStart(1000, null, 20)).toBe(1000);
    expect(effectiveStart(1000, 900, 20)).toBe(20_900); // món trước chốt sát giờ: chờ 20 s hiện kết quả
    expect(effectiveStart(100_000, 900, 20)).toBe(100_000);
  });
});

describe("input món của admin", () => {
  const base = { title: "  Tai nghe   xịn ", startPrice: 100_000, step: 10_000 };
  it("tạo: điền mặc định, gộp khoảng trắng", () => {
    expect(parseLotInput(base, "create")).toEqual({
      ok: true,
      value: {
        title: "Tai nghe xịn", description: "", images: [], startPrice: 100_000, step: 10_000, reservePrice: null,
        durationSec: 300, extendWindowSec: 60, extendSec: 60,
      },
    });
  });
  it("mô tả giữ xuống dòng, ảnh đúng mẫu, giá sàn có thể null", () => {
    const r = parseLotInput({ ...base, description: "Dòng 1\r\n\r\n\r\nDòng 2", images: [IMG], reservePrice: 200_000 }, "create");
    expect(r).toMatchObject({ ok: true, value: { description: "Dòng 1\n\nDòng 2", images: [IMG], reservePrice: 200_000 } });
    expect(parseLotInput({ reservePrice: null }, "update")).toEqual({ ok: true, value: { reservePrice: null } });
  });
  it("từ chối thiếu trường, trường lạ, số sai, ảnh lạ / trùng / quá nhiều", () => {
    const bad: unknown[] = [
      { startPrice: 1, step: 1000 }, { title: "x", step: 1000 }, { title: "x", startPrice: 1 },
      { ...base, foo: 1 }, { ...base, title: "   " }, { ...base, title: "x".repeat(81) },
      { ...base, step: 999 }, { ...base, startPrice: -1 }, { ...base, startPrice: 1.5 }, { ...base, durationSec: 29 },
      { ...base, extendSec: 601 }, { ...base, images: ["stalls/x.webp"] }, { ...base, images: [IMG, IMG] },
      { ...base, images: Array(6).fill(IMG) }, { ...base, title: "a‮b" }, [], null,
    ];
    for (const b of bad) expect(parseLotInput(b, "create").ok, JSON.stringify(b)).toBe(false);
    expect(parseLotInput({}, "update").ok).toBe(false);
  });
  it("giá sàn không thấp hơn giá khởi điểm", () => {
    expect(reserveProblem(100, 99)).not.toBeNull();
    expect(reserveProblem(100, 100)).toBeNull();
    expect(reserveProblem(100, null)).toBeNull();
  });
  it("bước giá gợi ý tăng theo giá", () => {
    expect(suggestStep(50_000)).toBeLessThan(suggestStep(5_000_000));
  });
});

describe("parseSubmissionInput", () => {
  const img = "auction/0a1b2c3d-1111-2222-3333-444455556666.webp";
  it("tạo: đủ trường, payout không bắt buộc", () => {
    expect(parseSubmissionInput({ title: " Bình gốm ", description: "", images: [img], startPrice: 500_000 }, "create"))
      .toEqual({ ok: true, value: { title: "Bình gốm", description: "", images: [img], startPrice: 500_000, payout: null } });
  });
  it("từ chối ảnh ngoài thư mục auction/ và quá 5 ảnh, thiếu ảnh khi tạo", () => {
    expect(parseSubmissionInput({ title: "A", images: ["stalls/x.webp"], startPrice: 1 }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: Array(6).fill(img), startPrice: 1 }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: [], startPrice: 1 }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", startPrice: 1 }, "create").ok).toBe(false);
  });
  it("payout sai ngân hàng → lỗi; khóa lạ → lỗi", () => {
    expect(parseSubmissionInput({ title: "A", images: [img], startPrice: 1, payout: { bank: "x", account: "1", name: "A" } }, "create").ok).toBe(false);
    expect(parseSubmissionInput({ title: "A", images: [img], startPrice: 1, step: 5000 }, "create").ok).toBe(false);
  });
  it("sửa: chỉ trường gửi kèm", () => {
    expect(parseSubmissionInput({ startPrice: 700_000 }, "update")).toEqual({ ok: true, value: { startPrice: 700_000 } });
  });
});
it("ownerSplit", () => {
  expect(ownerSplit(1_250_000, 500_000)).toEqual({ owner: 500_000, charity: 750_000 });
  expect(ownerSplit(300_000, 500_000)).toEqual({ owner: 300_000, charity: 0 });
});
it("submissionDefaults dùng bước giá gợi ý và thông số mặc định", () => {
  expect(submissionDefaults(500_000)).toEqual({ step: suggestStep(500_000), reservePrice: null,
    durationSec: DURATION_SEC.default, extendWindowSec: EXTEND_SEC.default, extendSec: EXTEND_SEC.default });
});
