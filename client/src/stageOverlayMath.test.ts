import { describe, expect, it } from "vitest";
import { applyMatrix3d, isGifUrl, overlayFits, quadMatrix3d, type Pt } from "./stageOverlayMath.ts";

const close = (a: Pt, b: Pt) => { expect(a.x).toBeCloseTo(b.x, 4); expect(a.y).toBeCloseTo(b.y, 4); };

describe("lớp phủ màn hình sân khấu", () => {
  it("matrix3d đưa 4 góc phần tử về đúng 4 góc tứ giác phối cảnh", () => {
    const q: [Pt, Pt, Pt, Pt] = [{ x: 300, y: 120 }, { x: 1500, y: 180 }, { x: 1420, y: 760 }, { x: 360, y: 700 }];
    const m = quadMatrix3d(1280, 720, q)!;
    close(applyMatrix3d(m, 0, 0), q[0]);
    close(applyMatrix3d(m, 1280, 0), q[1]);
    close(applyMatrix3d(m, 1280, 720), q[2]);
    close(applyMatrix3d(m, 0, 720), q[3]);
  });

  it("hình chữ nhật thẳng: chỉ co giãn + dịch (affine)", () => {
    const q: [Pt, Pt, Pt, Pt] = [{ x: 100, y: 50 }, { x: 740, y: 50 }, { x: 740, y: 410 }, { x: 100, y: 410 }];
    const m = quadMatrix3d(1280, 720, q)!;
    expect(m).toBe("matrix3d(0.5,0,0,0,0,0.5,0,0,0,0,1,0,100,50,0,1)");
    close(applyMatrix3d(m, 640, 360), { x: 420, y: 230 });
  });

  it("tứ giác suy biến → null", () => {
    expect(quadMatrix3d(100, 100, [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])).toBeNull();
  });

  it("chỉ gắn khi đủ 4 góc, có phần trong khung nhìn và ≥ 200 × 200 px", () => {
    const big = [{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 450 }, { x: 100, y: 450 }];
    expect(overlayFits(big, 1280, 720)).toBe(true);
    expect(overlayFits([...big.slice(0, 3), null], 1280, 720)).toBe(false); // một góc ở sau camera
    expect(overlayFits(big.map((p) => ({ x: p.x / 4, y: p.y / 4 })), 1280, 720)).toBe(false); // quá nhỏ
    expect(overlayFits(big.map((p) => ({ x: p.x + 2000, y: p.y })), 1280, 720)).toBe(false); // ngoài khung nhìn
    expect(overlayFits(big.map((p) => ({ x: p.x - 650, y: p.y })), 1280, 720)).toBe(true); // một phần trong khung
  });

  it("nhận link GIF theo đuôi file, bỏ qua query", () => {
    expect(isGifUrl("https://media.giphy.com/media/abc/giphy.gif")).toBe(true);
    expect(isGifUrl("https://x.com/a.GIF?w=200#t")).toBe(true);
    expect(isGifUrl("https://x.com/a.gifv")).toBe(false);
    expect(isGifUrl("stage/abc.webp")).toBe(false);
    expect(isGifUrl(null)).toBe(false);
  });
});
