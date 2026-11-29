import { describe, expect, it } from "vitest";
import { ATLAS_H, ATLAS_W, SCROLL_RECTS, SCROLL_SIZE, TITLE_RECT, rectUv } from "./gateTexture.ts";

describe("atlas cổng chào", () => {
  it("các vùng nằm trong atlas, không chồng nhau", () => {
    const W = ATLAS_W / 1.5, H = ATLAS_H / 1.5;
    for (const r of [TITLE_RECT, ...SCROLL_RECTS]) {
      expect(r.x + r.w).toBeLessThanOrEqual(W);
      expect(r.y + r.h).toBeLessThanOrEqual(H);
    }
    expect(SCROLL_RECTS[0].y).toBeGreaterThanOrEqual(TITLE_RECT.y + TITLE_RECT.h);
    expect(SCROLL_RECTS[1].x).toBeGreaterThanOrEqual(SCROLL_RECTS[0].x + SCROLL_RECTS[0].w);
  });
  it("rectUv: gốc dưới-trái như three.js", () => {
    const t = rectUv(TITLE_RECT);
    expect(t.u0).toBe(0);
    expect(t.u1).toBe(1);
    expect(t.v1).toBe(1); // bảng tên ở mép trên canvas
    expect(t.v0).toBeCloseTo(1 - 150 / 280);
  });
  it("câu đối vẽ xoay ngang: vùng atlas = kích thước câu đối đổi chiều; atlas nhỏ hơn một nửa so với trước (1536 × 840)", () => {
    for (const r of SCROLL_RECTS) { expect(r.w).toBe(SCROLL_SIZE.h); expect(r.h).toBe(SCROLL_SIZE.w); }
    expect(ATLAS_W * ATLAS_H).toBeLessThanOrEqual((1536 * 840) / 2);
  });
});
