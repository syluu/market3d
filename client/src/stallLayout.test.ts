import { describe, expect, it } from "vitest";
import { BOUNDS } from "../../shared/config.ts";
import { seatPosition } from "../../shared/seat.ts";
import { slotPosition } from "../../shared/catalog.ts";
import { STALL_W, stallFront } from "./counterLayout.ts";
import {
  AWAY_SIGN_Y, BULB_R, FLAP_H, FLAP_Y, FOLLOW_CAM, LABEL_H, LABEL_MIN_Y, LANTERN_R, ROOF_FRONT_Y, SEATED_LABEL_Y,
  LABEL_MAX_Y, LABEL_Y, SIGN_BOTTOM, SIGN_LABEL_GAP, SIGN_TOP, SIGN_W, SIGN_Y, bubbleYAbove, bulbPositions, flapX,
  heightOnSignPlane,
  lanternPositions, seatedCamYaw, seatedLabelY, signBoardX, signX, signXAt,
} from "./stallLayout.ts";

const A = slotPosition(4); // A03: x = −8.6, z = 13
const B = slotPosition(1); // B01: x = 8.6, z = 0

/** "Ở phía lối đi so với mặt biển": |x| nhỏ hơn (lối đi ở x = 0). */
const aisleSide = (x: number, s: { side: -1 | 1 }, sx: number) => s.side * (x - sx) < 0;

/** Các vật có thể nằm giữa camera và biển tên: [x gần lối đi nhất, đỉnh y, z min, z max]. */
function occluders(s: typeof A) {
  const out: { name: string; x: number; top: number; z0: number; z1: number }[] = [];
  out.push({ name: "diềm", x: flapX(s) - s.side * 0.025, top: FLAP_Y + FLAP_H / 2, z0: s.z - 3, z1: s.z + 3 });
  for (const [x, y, z] of bulbPositions(s)) out.push({ name: "bóng đèn", x: x - s.side * BULB_R, top: y + BULB_R, z0: z, z1: z });
  for (const [x, y, z] of lanternPositions(s)) out.push({ name: "lồng đèn", x: x - s.side * LANTERN_R, top: y + LANTERN_R, z0: z, z1: z });
  out.push({ name: "cột trước", x: stallFront(s) - s.side * 0.09, top: 3.1, z0: s.z - STALL_W / 2, z1: s.z + STALL_W / 2 });
  return out;
}

describe("biển tên trên mép trước mái", () => {
  it("dựng trên mép trước mái, nhô ra trước diềm; tấm nền ở sau mặt chữ", () => {
    for (const s of [A, B]) {
      expect(SIGN_BOTTOM).toBeGreaterThan(ROOF_FRONT_Y);
      expect(aisleSide(signX(s), s, flapX(s) - s.side * 0.025)).toBe(true);
      expect(aisleSide(signX(s), s, signBoardX(s))).toBe(true);
      // ngoài vùng người chơi đi được → camera đi theo không bao giờ đứng sát mặt biển
      expect(Math.abs(signX(s))).toBeGreaterThan(BOUNDS.maxX);
    }
  });

  it("mọi vật ở phía lối đi so với mặt biển (diềm, dây đèn, lồng đèn, cột) đều thấp hơn mép dưới biển", () => {
    // Camera luôn cao hơn mép dưới biển, nên vật thấp hơn mép dưới chiếu lên mặt biển càng thấp hơn → không che chữ.
    expect(FOLLOW_CAM.height).toBeGreaterThan(SIGN_TOP);
    for (const s of [A, B]) {
      for (const o of occluders(s)) {
        if (!aisleSide(o.x, s, signX(s))) continue;
        expect(o.top, o.name).toBeLessThan(SIGN_BOTTOM);
      }
    }
  });

  it("vật cao hơn mép dưới biển chỉ nằm sau mặt biển (bị biển che, không che biển)", () => {
    for (const s of [A, B]) {
      for (const o of occluders(s)) if (o.top >= SIGN_BOTTOM) expect(aisleSide(o.x, s, signX(s)), o.name).toBe(false);
    }
  });

  it("biển rộng 4.2 m, nằm gọn giữa hai cột trước", () => {
    expect(SIGN_W).toBeLessThan(STALL_W);
  });
});

describe("nhãn người bán ngồi trong sạp không che biển tên", () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  /**
   * Camera đi theo: người chơi ở mọi chỗ trong lối đi (gần sạp ±12 m), quay mọi hướng. Chỉ giữ góc nhìn mà biển
   * nằm trong khung hình (lệch hướng nhìn ≤ 36°) và chữ còn đọc được (nhìn xiên ≤ 60° so với pháp tuyến biển).
   */
  function* followCams(s: typeof A) {
    const sx = signX(s);
    for (let px = BOUNDS.minX; px <= BOUNDS.maxX + 1e-9; px += 0.4) {
      for (let dz = -12; dz <= 12; dz += 1) {
        for (let k = 0; k < 48; k++) {
          const yaw = (k / 48) * Math.PI * 2;
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          const cx = px - fx * FOLLOW_CAM.back, cdz = dz - fz * FOLLOW_CAM.back, cy = FOLLOW_CAM.height;
          if (s.side * (cx - sx) >= 0) continue; // camera sau mặt biển
          const vx = sx - cx, vz = -cdz;
          if ((fx * vx + fz * vz) / Math.hypot(vx, vz) < Math.cos(deg(36))) continue;
          if (Math.abs(vx) / Math.hypot(vx, cy - SIGN_Y, cdz) < Math.cos(deg(60))) continue;
          yield { cx, cy, dist: Math.hypot(vx, vz) };
        }
      }
    }
    // Người bán tự ngồi: camera đi theo xoay quanh ghế, mọi hướng.
    const seat = seatPosition(s.slot);
    for (let k = 0; k < 48; k++) {
      const cx = seat.x - Math.sin((k / 48) * Math.PI * 2) * FOLLOW_CAM.back;
      if (s.side * (cx - sx) < 0) yield { cx, cy: FOLLOW_CAM.height, dist: Math.abs(cx - sx) };
    }
  }

  it("nhãn người ngồi và bảng 'đang dạo' luôn hiện: ở base, dưới mép dưới biển hoặc trên mép trên biển — hiếm khi đè lên biển", () => {
    for (const s of [A, B]) {
      const seat = seatPosition(s.slot);
      const sx = signX(s);
      for (const base of [SEATED_LABEL_Y, AWAY_SIGN_Y]) {
        let n = 0, moved = 0, overlap = 0;
        const bad: unknown[] = [];
        for (const c of followCams(s)) {
          n++;
          const y = seatedLabelY(base, c.cx, c.cy, seat.x);
          expect(Number.isFinite(y)).toBe(true);
          if (y !== base) moved++;
          const top = heightOnSignPlane(c.cx, c.cy, seat.x, y + LABEL_H / 2, sx);
          const bottom = heightOnSignPlane(c.cx, c.cy, seat.x, y - LABEL_H / 2, sx);
          const under = top <= SIGN_BOTTOM - SIGN_LABEL_GAP + 1e-9, over = bottom >= SIGN_TOP + SIGN_LABEL_GAP - 1e-9;
          if (!under && !over) { overlap++; if (y !== base) bad.push({ ...c, y, why: "dời đi mà vẫn đè" }); }
          if (y < base && (y < LABEL_MIN_Y - 1e-9 || !under)) bad.push({ ...c, y, why: "hạ sai" });
          if (y > base && (y > LABEL_MAX_Y + 1e-9 || !over)) bad.push({ ...c, y, why: "nâng sai" });
        }
        expect(bad.slice(0, 3)).toEqual([]);
        expect(n).toBeGreaterThan(1000);
        expect(moved / n).toBeLessThan(0.05); // chỉ dời ở vài góc rất gần, rất chếch
        expect(overlap / n).toBeLessThan(0.005); // đè lên biển chỉ khi camera sát mặt biển
      }
    }
  });

  it("camera sát và cao (nhìn chếch xuống biển): nhãn nâng lên trên biển thay vì bị ẩn", () => {
    const seat = seatPosition(A.slot);
    const sx = signX(A);
    const cx = sx + 1.2, cy = FOLLOW_CAM.height; // dãy A: lối đi ở phía x lớn hơn
    const y = seatedLabelY(SEATED_LABEL_Y, cx, cy, seat.x);
    expect(y).toBeGreaterThan(SEATED_LABEL_Y);
    expect(heightOnSignPlane(cx, cy, seat.x, y - LABEL_H / 2, sx)).toBeGreaterThanOrEqual(SIGN_TOP + SIGN_LABEL_GAP - 1e-9);
  });

  it("bong bóng chat ngay trên nhãn tên: người đứng 2.9 m như trước, người ngồi theo nhãn đã dời", () => {
    expect(bubbleYAbove(LABEL_Y)).toBeCloseTo(2.9);
    expect(bubbleYAbove(SEATED_LABEL_Y)).toBeCloseTo(2.75);
    expect(bubbleYAbove(2) - bubbleYAbove(1.5)).toBeCloseTo(0.5);
  });

  it("đứng trong lối đi nhìn thẳng vào sạp (camera cách biển 6–16 m): nhãn giữ nguyên độ cao, trên đầu người ngồi", () => {
    for (const s of [A, B]) {
      const seat = seatPosition(s.slot);
      for (let px = BOUNDS.minX; px <= BOUNDS.maxX; px += 0.5) {
        const cx = px + s.side * -FOLLOW_CAM.back; // quay mặt vào sạp: camera lùi về phía bên kia lối đi
        expect(seatedLabelY(SEATED_LABEL_Y, cx, FOLLOW_CAM.height, seat.x)).toBe(SEATED_LABEL_Y);
      }
    }
    expect(SEATED_LABEL_Y - LABEL_H / 2).toBeGreaterThan(1.72); // đỉnh đầu người ngồi ≈ 1.72 m
  });

  it("vừa ngồi: camera sau lưng người ngồi (ngoài vách sau sạp), nhìn ra lối đi", () => {
    for (const s of [A, B]) {
      const seat = seatPosition(s.slot);
      const yaw = seatedCamYaw(seat.x);
      expect(Math.sign(Math.sin(yaw))).toBe(-s.side); // hướng nhìn về lối đi (x = 0)
      expect(Math.abs(Math.cos(yaw))).toBeLessThan(1e-9);
      const cx = seat.x - Math.sin(yaw) * FOLLOW_CAM.back;
      expect(Math.abs(cx)).toBeGreaterThan(Math.abs(seat.x)); // camera ở phía sau ghế
    }
  });

  it("dãy A và B dùng cùng mặt biển với signX của từng ô", () => {
    expect(signXAt(-1)).toBeCloseTo(signX(A));
    expect(signXAt(1)).toBeCloseTo(signX(B));
  });
});
