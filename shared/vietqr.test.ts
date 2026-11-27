import { describe, expect, it } from "vitest";
import { crc16, vietQrPayload } from "./vietqr.ts";

describe("crc16 (CCITT-FALSE)", () => {
  it("vector chuẩn", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
});

describe("vietQrPayload", () => {
  it("QR động có số tiền và nội dung", () => {
    const p = vietQrPayload({ bin: "970436", account: "0011001234567", amount: 45000, content: "M3DABC234" });
    const body =
      "000201" + "010212" +
      "3857" + "0010A000000727" + "0127" + "0006970436" + "0113" + "0011001234567" + "0208QRIBFTTA" +
      "5303704" + "540545000" + "5802VN" + "6213" + "0809M3DABC234" + "6304";
    expect(p).toBe(body + crc16(body));
  });

  it("mẫu cố định đã kiểm tra CRC độc lập (Python crc_hqx)", () => {
    expect(vietQrPayload({ bin: "970436", account: "0011001234567", amount: 45000, content: "M3DABC234" })).toBe(
      "00020101021238570010A00000072701270006970436011300110012345670208QRIBFTTA53037045405450005802VN62130809M3DABC2346304ECF4",
    );
  });

  it("không có số tiền → QR tĩnh (01=11), không có trường 54/62", () => {
    const p = vietQrPayload({ bin: "970422", account: "123456789" });
    expect(p.startsWith("000201010211")).toBe(true);
    expect(p).not.toContain("5405");
    expect(p).toMatch(/5802VN6304[0-9A-F]{4}$/);
  });

  it("trường quá 99 ký tự → lỗi", () => {
    expect(() => vietQrPayload({ bin: "970422", account: "1", content: "x".repeat(100) })).toThrow(/quá dài/);
  });
});
