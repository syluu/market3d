import { describe, expect, it } from "vitest";
import { BOTS_OFF_AT, BOTS_ON_AT, CROWD_AOI_MAX, CROWD_OFF, CROWD_ON, CrowdMode } from "./crowd.ts";

describe("chế độ chợ đông", () => {
  it("đông thì giảm tầm nhìn, vắng lại thì trả số admin đặt; có trễ quanh ngưỡng", () => {
    const c = new CrowdMode();
    c.update(30);
    expect(c.aoiMax(30)).toBe(30);
    c.update(CROWD_ON);
    expect(c.crowded).toBe(true);
    expect(c.aoiMax(30)).toBe(CROWD_AOI_MAX);
    expect(c.aoiMax(10)).toBe(10); // admin đặt thấp hơn thì giữ
    c.update(CROWD_OFF + 1); // giữa hai ngưỡng: vẫn đông
    expect(c.crowded).toBe(true);
    c.update(CROWD_OFF - 1);
    expect(c.crowded).toBe(false);
    c.update(CROWD_ON - 1); // chưa tới ngưỡng bật
    expect(c.crowded).toBe(false);
  });
  it("bot rút khi đủ người thật, quay lại khi vắng; có trễ", () => {
    const c = new CrowdMode();
    c.update(BOTS_OFF_AT - 1);
    expect(c.botsPaused).toBe(false);
    c.update(BOTS_OFF_AT);
    expect(c.botsPaused).toBe(true);
    c.update(BOTS_ON_AT);
    expect(c.botsPaused).toBe(true);
    c.update(BOTS_ON_AT - 1);
    expect(c.botsPaused).toBe(false);
  });
});
