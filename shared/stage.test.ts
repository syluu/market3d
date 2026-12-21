import { describe, expect, it } from "vitest";
import {
  ALTAR_X, ALTAR_Z, DONATION_GATE, GATE_Z, LAWN_INNER_X, MIN_ROWS, OUTSIDE_GATE_Z, PAVED_HALF_W, STALL_OFFSET_X, TAROT_SPOT, TAROT_TENT,
  marketEndZ, randomSpawn, stageZone,
} from "./config.ts";
import { STALL_DEPTH } from "./seat.ts";
import { RING_BOOTH, laneSpot } from "./ringToss.ts";
import { SHOOT_BOOTH } from "./shootingGallery.ts";
import {
  STAGE_DECK_HALF_W, STAGE_DECK_Y, STAGE_PLAZA_HALF_W, STAGE_RAIL_GAP, STAGE_STEPS_HALF_W,
  SEGMENT_TOLERANCE, clampWalk, detour, donationStageSpot, groundHeight, nextWaypoint, stageCameraClip, stageLayout, walkArea, walkBlocks, walkExtent, walkSegment, walkable,
} from "./stage.ts";

describe("bố cục sân khấu", () => {
  it("nằm trong stageZone, đi theo số hàng; sân trước bắt đầu ở cuối chợ", () => {
    for (const rows of [MIN_ROWS, 6, 12]) {
      const L = stageLayout(rows), Z = stageZone(rows);
      expect(L.z0).toBe(marketEndZ(rows));
      expect(L.stepsZ).toBeGreaterThan(L.z0 + 10); // chỗ cho khán giả
      expect(L.frontZ).toBeGreaterThan(L.stepsZ);
      expect(L.screenZ).toBeLessThan(L.backZ);
      expect(L.backZ).toBeLessThan(Z.maxZ);
      expect(STAGE_DECK_HALF_W).toBeLessThan(Z.maxX);
    }
    expect(stageLayout(7).z0 - stageLayout(5).z0).toBeCloseTo(13);
  });
  it("vùng đi: cả nền lát tới mép cỏ (ngoài cổng → cuối chợ), sân trước rộng ±15 m, nằm trong stageZone", () => {
    const w = walkArea(MIN_ROWS);
    expect(w.areas[0]).toEqual({ minX: -PAVED_HALF_W, maxX: PAVED_HALF_W, minZ: OUTSIDE_GATE_Z, maxZ: marketEndZ(MIN_ROWS) });
    expect(PAVED_HALF_W).toBeLessThan(LAWN_INNER_X);
    const ext = walkExtent(w), Z = stageZone(MIN_ROWS);
    expect(ext.maxX).toBe(STAGE_PLAZA_HALF_W);
    expect(ext.maxZ).toBeLessThan(Z.maxZ);
    expect(ext.minZ).toBe(OUTSIDE_GATE_Z);
    // Chỗ xuất hiện: ngoài cổng, đi được.
    for (let i = 0; i < 20; i++) {
      const p = randomSpawn();
      expect(p.z).toBeLessThan(GATE_Z - 10);
      expect(clampWalk(w, p.x, p.z)).toEqual(p);
    }
  });
});

describe("clampWalk / walkSegment", () => {
  const rects = walkArea(MIN_ROWS);
  const L = stageLayout(MIN_ROWS);
  it("điểm trong vùng giữ nguyên; ngoài thì về điểm gần nhất", () => {
    expect(clampWalk(rects, 0, 10)).toEqual({ x: 0, z: 10 });
    expect(clampWalk(rects, 12, L.z0 + 3)).toEqual({ x: 12, z: L.z0 + 3 }); // sân trước rộng
    // Giữa chợ: không vào sạp / sau lưng sạp, dừng trước chậu cây và bảng MENU.
    const stallFront = walkBlocks(MIN_ROWS)[1].minX;
    expect(stallFront).toBeGreaterThan(6.2);
    expect(stallFront).toBeLessThan(STALL_OFFSET_X - STALL_DEPTH / 2 - 0.5);
    expect(clampWalk(rects, 12, 10)).toEqual({ x: stallFront, z: 10 });
    expect(clampWalk(rects, -9, 6.5)).toEqual({ x: -stallFront, z: 6.5 });
    expect(clampWalk(rects, 0, -80)).toEqual({ x: 0, z: OUTSIDE_GATE_Z }); // ngoài cổng: hết nền lát
    expect(clampWalk(rects, 20, -40)).toEqual({ x: PAVED_HALF_W, z: -40 }); // không lên cỏ
    expect(clampWalk(rects, 0, GATE_Z)).toEqual({ x: 0, z: GATE_Z }); // đi qua cổng
    expect(clampWalk(rects, 6.6, GATE_Z).x).toBeLessThanOrEqual(6.35); // không xuyên chân cột cổng
    expect(clampWalk(rects, 10, GATE_Z - 6)).toEqual({ x: 10, z: GATE_Z - 6 }); // ngoài lối lát đá vẫn đi được
    expect(clampWalk(rects, 10, GATE_Z + 6)).toEqual({ x: 10, z: GATE_Z + 6 }); // đầu chợ: cả nền lát
    expect(clampWalk(rects, -10, -4)).toEqual({ x: -10, z: -4 }); // trước sạp đầu tiên
    expect(clampWalk(rects, -10, -2.5)).toEqual({ x: -10, z: walkBlocks(MIN_ROWS)[0].minZ }); // không vào sạp đầu
    expect(clampWalk(rects, -8, ALTAR_Z)).toEqual({ x: -8, z: ALTAR_Z }); // đứng trước bàn thờ
    expect(clampWalk(rects, ALTAR_X + 1.2, ALTAR_Z).x).toBeGreaterThan(ALTAR_X + 1); // không đi xuyên bàn thờ
    expect(clampWalk(rects, -10.5, ALTAR_Z - 3)).toEqual({ x: -10.5, z: ALTAR_Z - 3 }); // vòng ra sau bàn thờ được
    expect(clampWalk(rects, 6.3, ALTAR_Z)).toEqual({ x: 6.3, z: ALTAR_Z }); // đứng sát hòm công đức đầu chợ
    expect(clampWalk(rects, DONATION_GATE.x, DONATION_GATE.z).x).toBeLessThan(DONATION_GATE.x - 0.6); // không xuyên hòm
    expect(clampWalk(rects, TAROT_SPOT.x, TAROT_SPOT.z)).toEqual({ x: TAROT_SPOT.x, z: TAROT_SPOT.z }); // trước lều Tarot
    for (let i = 0; i < 3; i++) expect(clampWalk(rects, laneSpot(i).x, laneSpot(i).z)).toEqual(laneSpot(i)); // chỗ ném vòng
    expect(walkable(rects, TAROT_TENT.x, TAROT_TENT.z)).toBe(false);
    expect(walkable(rects, RING_BOOTH.x + 3, RING_BOOTH.z)).toBe(false);
    expect(clampWalk(rects, SHOOT_BOOTH.x, SHOOT_BOOTH.z)).toEqual({ x: SHOOT_BOOTH.x, z: SHOOT_BOOTH.z }); // chỗ đứng bắn bia
    expect(walkable(rects, SHOOT_BOOTH.x - 1.5, SHOOT_BOOTH.z)).toBe(false); // không đi vào trong gian bắn bia
    const box = donationStageSpot(MIN_ROWS); // hòm cạnh sân khấu: ngoài vùng đi, sát mép sân trước
    expect(clampWalk(rects, box.x, box.z).x).toBe(STAGE_PLAZA_HALF_W);
    expect(box.z).toBeLessThan(L.frontZ);
    const back = clampWalk(rects, 0, 500);
    expect(back.z).toBeLessThan(L.screenZ);
  });
  it("không bước thẳng từ mặt đất lên sàn: bị giữ ở mép dải trước sân khấu", () => {
    const from = { x: 8, z: L.frontZ - STAGE_RAIL_GAP - 0.05 };
    const to = walkSegment(rects, from.x, from.z, 8, L.frontZ + 0.4);
    expect(to.z).toBeCloseTo(L.frontZ - STAGE_RAIL_GAP);
    // Từ cạnh bậc sang ngang ra mặt đất cũng không được (lan can).
    const side = walkSegment(rects, STAGE_STEPS_HALF_W - 0.05, L.stepsZ + 1, STAGE_STEPS_HALF_W + 0.6, L.stepsZ + 1);
    expect(side.x).toBeCloseTo(STAGE_STEPS_HALF_W);
  });
  it("đi bậc lên sàn được; cắt góc lối đi ↔ sân trước một chút vẫn được", () => {
    expect(walkSegment(rects, 0, L.stepsZ - 0.3, 0, L.frontZ + 0.3)).toEqual({ x: 0, z: L.frontZ + 0.3 });
    expect(walkSegment(rects, 6.0, L.z0 - 0.3, 6.5, L.z0 + 0.2)).toEqual({ x: 6.5, z: L.z0 + 0.2 });
  });
  it("xuất phát ngoài vùng đi (vừa đổi số hàng) → chỉ kẹp điểm đến", () => {
    expect(walkSegment(rects, 30, 30, 0, 10)).toEqual({ x: 0, z: 10 });
  });
});

describe("groundHeight", () => {
  const L = stageLayout(MIN_ROWS);
  it("mặt đất 0, sàn = deckY, bậc tăng dần", () => {
    expect(groundHeight(L, 0, L.z0 + 2)).toBe(0);
    expect(groundHeight(L, 0, L.frontZ + 2)).toBe(STAGE_DECK_Y);
    expect(groundHeight(L, 9, L.frontZ + 2)).toBe(STAGE_DECK_Y);
    expect(groundHeight(L, 0, L.stepsZ)).toBe(0);
    const mid = groundHeight(L, 0, (L.stepsZ + L.frontZ) / 2);
    expect(mid).toBeCloseTo(STAGE_DECK_Y / 2);
    expect(groundHeight(L, 8, (L.stepsZ + L.frontZ) / 2)).toBe(0); // cạnh bậc là mặt đất
    expect(groundHeight(L, 0, L.backZ + 1)).toBe(0);
  });
});

describe("nextWaypoint (chạm để đi lên / xuống sân khấu)", () => {
  const L = stageLayout(MIN_ROWS);
  /** Đi theo waypoint từng bước nhỏ, kẹp như client; trả về điểm cuối. */
  function walk(fx: number, fz: number, tx: number, tz: number) {
    const rects = walkArea(MIN_ROWS);
    let x = fx, z = fz;
    for (let i = 0; i < 2000; i++) {
      const w = nextWaypoint(MIN_ROWS, x, z, tx, tz);
      const d = Math.hypot(w.x - x, w.z - z);
      if (d < 0.01 && w.x === tx && w.z === tz) break;
      const k = Math.min(1, 0.07 / Math.max(d, 1e-6));
      ({ x, z } = clampWalk(rects, x + (w.x - x) * k, z + (w.z - z) * k));
    }
    return { x, z };
  }
  it("cùng tầng → đi thẳng tới đích", () => {
    expect(nextWaypoint(MIN_ROWS, 0, 10, 12, L.z0 + 4)).toEqual({ x: 12, z: L.z0 + 4 });
    expect(nextWaypoint(MIN_ROWS, -8, L.frontZ + 2, 8, L.frontZ + 6)).toEqual({ x: 8, z: L.frontZ + 6 });
  });
  it("từ sân trước lên sàn (kể cả đứng lệch sang bên) và từ sàn xuống sân trước: tới được đích qua bậc", () => {
    const up = walk(10, L.z0 + 3, 8, L.frontZ + 4);
    expect(up.x).toBeCloseTo(8, 1); expect(up.z).toBeCloseTo(L.frontZ + 4, 1);
    const down = walk(-9, L.frontZ + 5, -12, L.z0 + 2);
    expect(down.x).toBeCloseTo(-12, 1); expect(down.z).toBeCloseTo(L.z0 + 2, 1);
  });
});

describe("stageCameraClip", () => {
  const L = stageLayout(MIN_ROWS);
  it("camera sau lưng người đứng trên sàn không chui qua màn hình; ở nơi khác không đổi", () => {
    const pz = L.screenZ - 3, cz = pz + 7.5;
    const t = stageCameraClip(L, 0, pz, 0, cz);
    expect(pz + (cz - pz) * t).toBeCloseTo(L.screenZ - 0.5);
    expect(stageCameraClip(L, 0, L.z0 + 2, 0, L.z0 - 5)).toBe(1); // khán giả, camera phía sau (z nhỏ hơn)
    expect(stageCameraClip(L, 0, 10, 0, 17)).toBe(1); // giữa chợ
  });
});

describe("đi tự do trên nền lát: khối chặn + đi vòng (detour)", () => {
  const w = walkArea(MIN_ROWS);
  /** Mô phỏng client đi bằng chạm/nhấp: mỗi bước ≤ 0.1 m về phía detour, kẹp vào vùng đi; server kiểm tra từng bước. */
  const walkTo = (from: { x: number; z: number }, tx: number, tz: number) => {
    const goal = clampWalk(w, tx, tz);
    let p = { ...from };
    for (let i = 0; i < 3000; i++) {
      const t = detour(w, p.x, p.z, goal.x, goal.z);
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < 0.05 && t.x === goal.x && t.z === goal.z) return p;
      const s = Math.min(0.1, d);
      const next = clampWalk(w, p.x + ((t.x - p.x) / d) * s, p.z + ((t.z - p.z) / d) * s);
      expect(walkSegment(w, p.x, p.z, next.x, next.z)).toEqual(next); // server nhận mọi bước
      p = next;
    }
    return p;
  };
  it("từ chỗ xuất hiện ngoài cổng đi vòng chân cổng, bàn thờ, lều Tarot, sạp tới đích", () => {
    let p = { x: 0, z: GATE_Z - 20 };
    for (const [x, z] of [[-10.5, -19], [-10.5, -10], [12, 10], [10, -30], [-10, 25], [9, -40], [10.5, -16]] as const) {
      const goal = clampWalk(w, x, z);
      p = walkTo(p, x, z);
      expect(Math.hypot(p.x - goal.x, p.z - goal.z)).toBeLessThan(0.06);
    }
  });
  it("đường thẳng không cắt khối → đi thẳng tới đích", () => {
    expect(detour(w, 0, -40, 0, 20)).toEqual({ x: 0, z: 20 });
    expect(detour(w, -10, -40, -10, -30)).toEqual({ x: -10, z: -30 });
  });
  it("không đi xuyên khối: server giữ ở mép", () => {
    const to = walkSegment(w, -10.5, -19, -10.5, -10);
    expect(to.z).toBeLessThanOrEqual(walkBlocks(MIN_ROWS)[4].minZ + SEGMENT_TOLERANCE);
  });
});
