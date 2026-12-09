import { describe, expect, it } from "vitest";
import { qrBoardTitle } from "./donationBox.ts";

describe("qrBoardTitle", () => {
  it("bỏ chữ Hòm công đức, trống thì Quỹ thiện nguyện", () => {
    expect(qrBoardTitle("Hòm công đức")).toBe("QUỸ THIỆN NGUYỆN");
    expect(qrBoardTitle("HÒM CÔNG ĐỨC")).toBe("QUỸ THIỆN NGUYỆN");
    expect(qrBoardTitle("Hòm công đức – Quỹ Mái ấm")).toBe("QUỸ MÁI ẤM");
    expect(qrBoardTitle("Quỹ vì trẻ em")).toBe("QUỸ VÌ TRẺ EM");
  });
});
