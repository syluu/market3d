import { describe, expect, it } from "vitest";
import { BOUNDS } from "../../shared/config.ts";
import { seatPosition } from "../../shared/seat.ts";
import { slotPosition } from "../../shared/catalog.ts";
import { STALL_W, stallFront } from "./counterLayout.ts";
import { CAM_MIN_HEIGHT, ZOOM_MAX, ZOOM_MIN, followCamOffset } from "./cameraZoom.ts";
import {
  AWAY_SIGN_Y, BULB_R, FLAP_H, FLAP_Y, FOLLOW_CAM, LABEL_H, LABEL_MIN_Y, LANTERN_R, ROOF_FRONT_Y, SEATED_LABEL_Y,
  LABEL_MAX_Y, LABEL_Y, SIGN_BOTTOM, SIGN_LABEL_GAP, SIGN_TOP, SIGN_W, SIGN_Y, bubbleYAbove, bulbPositions, flapX,
  heightOnSignPlane,
  lanternPositions, seatedCamYaw, seatedLabelY, signBoardX, signX, signXAt, CAM_PIVOT_Y, clipCameraToRoofs,
  ROOF_BACK_Y, ROOF_REACH,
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
    // Camera mặc định cao hơn mép dưới biển, nên vật thấp hơn mép dưới chiếu lên mặt biển càng thấp hơn → không che chữ.
    // (Zoom gần, camera thấp hơn biển: xem test bên dưới.)
    expect(FOLLOW_CAM.height).toBeGreaterThan(SIGN_TOP);
    for (const s of [A, B]) {
      for (const o of occluders(s)) {
        if (!aisleSide(o.x, s, signX(s))) continue;
        expect(o.top, o.name).toBeLessThan(SIGN_BOTTOM);
      }
    }
  });

  it("zoom gần (camera thấp hơn biển, nhìn lên): vật ở phía lối đi vẫn không che biển", () => {
    for (const s of [A, B]) {
      const sx = signX(s);
      for (const cy of [CAM_MIN_HEIGHT, followCamOffset(ZOOM_MIN).height, 2.5, 3]) {
        for (let d = 1; d <= 20; d += 0.25) {
          const cx = sx - s.side * d;
          for (const o of occluders(s)) {
            if (!aisleSide(o.x, s, sx)) continue;
            expect(heightOnSignPlane(cx, cy, o.x, o.top, sx), o.name).toBeLessThan(SIGN_BOTTOM);
          }
        }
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

/** Mức zoom camera để quét: gần nhất, vài mức giữa, xa nhất. */
const ZOOMS = [ZOOM_MIN, 0.6, 0.75, 0.9, 1, 1.25, 1.5, ZOOM_MAX];

describe("nhãn người bán ngồi trong sạp không che biển tên", () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  /**
   * Camera đi theo: người chơi ở mọi chỗ trong lối đi (gần sạp ±12 m), quay mọi hướng, ở mọi mức zoom. Chỉ giữ góc nhìn mà biển
   * nằm trong khung hình (lệch hướng nhìn ≤ 36°) và chữ còn đọc được (nhìn xiên ≤ 60° so với pháp tuyến biển).
   */
  function* followCams(s: typeof A) {
    const sx = signX(s);
    for (const zoom of ZOOMS) {
    const cam = followCamOffset(zoom);
    for (let px = BOUNDS.minX; px <= BOUNDS.maxX + 1e-9; px += 0.4) {
      for (let dz = -12; dz <= 12; dz += 1) {
        for (let k = 0; k < 48; k++) {
          const yaw = (k / 48) * Math.PI * 2;
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          const cx = px - fx * cam.back, cdz = dz - fz * cam.back, cy = cam.height;
          if (s.side * (cx - sx) >= 0) continue; // camera sau mặt biển
          const vx = sx - cx, vz = -cdz;
          if ((fx * vx + fz * vz) / Math.hypot(vx, vz) < Math.cos(deg(36))) continue;
          if (Math.abs(vx) / Math.hypot(vx, cy - SIGN_Y, cdz) < Math.cos(deg(60))) continue;
          yield { cx, cy, zoom, dist: Math.hypot(vx, vz) };
        }
      }
    }
    // Người bán tự ngồi: camera đi theo xoay quanh ghế, mọi hướng.
    const seat = seatPosition(s.slot);
    const sc = followCamOffset(zoom, true);
    for (let k = 0; k < 48; k++) {
      const cx = seat.x - Math.sin((k / 48) * Math.PI * 2) * sc.back;
      if (s.side * (cx - sx) < 0) yield { cx, cy: sc.height, zoom, dist: Math.abs(cx - sx) };
    }
    }
  }

  it("nhãn người ngồi và bảng 'đang dạo' luôn hiện: ở base, dưới mép dưới biển hoặc trên mép trên biển — hiếm khi đè lên biển", () => {
    for (const s of [A, B]) {
      const seat = seatPosition(s.slot);
      const sx = signX(s);
      for (const base of [SEATED_LABEL_Y, AWAY_SIGN_Y]) {
        let n = 0, n1 = 0, moved1 = 0, raised = 0, overlap = 0;
        const bad: unknown[] = [];
        for (const c of followCams(s)) {
          n++;
          const y = seatedLabelY(base, c.cx, c.cy, seat.x);
          expect(Number.isFinite(y)).toBe(true);
          if (c.zoom <= 1) { n1++; if (y !== base) moved1++; }
          if (y > base) raised++;
          const top = heightOnSignPlane(c.cx, c.cy, seat.x, y + LABEL_H / 2, sx);
          const bottom = heightOnSignPlane(c.cx, c.cy, seat.x, y - LABEL_H / 2, sx);
          const under = top <= SIGN_BOTTOM - SIGN_LABEL_GAP + 1e-9, over = bottom >= SIGN_TOP + SIGN_LABEL_GAP - 1e-9;
          if (!under && !over) { overlap++; if (y !== base) bad.push({ ...c, y, why: "dời đi mà vẫn đè" }); }
          if (y < base && (y < LABEL_MIN_Y - 1e-9 || !under)) bad.push({ ...c, y, why: "hạ sai" });
          if (y > base && (y > LABEL_MAX_Y + 1e-9 || !over)) bad.push({ ...c, y, why: "nâng sai" });
        }
        expect(bad.slice(0, 3)).toEqual([]);
        expect(n).toBeGreaterThan(1000);
        // Zoom mặc định hoặc gần hơn: chỉ dời ở vài góc rất gần, rất chếch. Zoom xa (camera cao) thì nhãn người ngồi
        // hay được hạ xuống một chút (vẫn trên mặt quầy); nâng lên trên biển thì luôn hiếm.
        expect(moved1 / n1).toBeLessThan(0.05);
        expect(raised / n).toBeLessThan(0.03);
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

  it("vừa ngồi: camera ở lối đi nhìn vào người ngồi; nhãn ở (gần như) ngay trên đầu ở mọi mức zoom", () => {
    for (const s of [A, B]) {
      const seat = seatPosition(s.slot);
      const yaw = seatedCamYaw(seat.x);
      expect(Math.sign(Math.sin(yaw))).toBe(s.side); // nhìn từ lối đi vào trong sạp
      expect(Math.abs(Math.cos(yaw))).toBeLessThan(1e-9);
      for (const zoom of ZOOMS) {
        const cam = followCamOffset(zoom, true);
        const cx = seat.x - Math.sin(yaw) * cam.back;
        expect(Math.abs(cx)).toBeLessThan(Math.abs(seat.x)); // camera ở phía lối đi
        // zoom mặc định hoặc gần: ngay trên đầu; zoom xa (camera cao) thì hạ xuống chút ít để nằm dưới mép biển
        const y = seatedLabelY(SEATED_LABEL_Y, cx, cam.height, seat.x);
        if (zoom < 1) expect(y).toBe(SEATED_LABEL_Y);
        expect(y).toBeLessThanOrEqual(SEATED_LABEL_Y);
        expect(y).toBeGreaterThan(1.7); // tâm nhãn không thấp hơn đỉnh đầu người ngồi (≈ 1.72 m)
      }
    }
  });

  it("dãy A và B dùng cùng mặt biển với signX của từng ô", () => {
    expect(signXAt(-1)).toBeCloseTo(signX(A));
    expect(signXAt(1)).toBeCloseTo(signX(B));
  });
});

describe("camera không ở trên mái sạp", () => {
  /** Mặt dưới mái tại khoảng cách u tới lối đi (null = ngoài mái). */
  const roofAt = (u: number) => {
    const inner = Math.abs(signX(A)), outer = 8.6 + ROOF_REACH;
    if (u < inner || u > outer) return null;
    return ROOF_FRONT_Y + ((u - (8.6 - ROOF_REACH)) / (2 * ROOF_REACH)) * (ROOF_BACK_Y - ROOF_FRONT_Y);
  };
  function* cams() {
    const pivots: [number, number][] = [];
    for (const s of [A, B]) { const seat = seatPosition(s.slot); pivots.push([seat.x, seat.z]); }
    for (let x = BOUNDS.minX; x <= BOUNDS.maxX + 1e-9; x += 1.24) pivots.push([x, 13]);
    for (const [px, pz] of pivots) {
      const seated = Math.abs(px) > BOUNDS.maxX;
      for (const zoom of ZOOMS) {
        const cam = followCamOffset(zoom, seated);
        for (let k = 0; k < 72; k++) {
          const yaw = (k / 72) * Math.PI * 2;
          yield { px, pz, cx: px - Math.sin(yaw) * cam.back, cy: cam.height, cz: pz - Math.cos(yaw) * cam.back, yaw };
        }
      }
    }
  }

  it("đoạn từ đầu nhân vật tới camera không xuyên qua mái; camera luôn nằm trên đoạn tới vị trí mong muốn", () => {
    let n = 0, clipped = 0;
    for (const c of cams()) {
      n++;
      const r = clipCameraToRoofs(c.px, CAM_PIVOT_Y, c.pz, c.cx, c.cy, c.cz);
      const roof = roofAt(Math.abs(r.x));
      // camera ở trên dải mái chỉ được phép khi đoạn từ đầu nhân vật tới nó không xuyên qua mái (nằm trọn trên mái)
      if (roof !== null && r.y >= roof) {
        for (let i = 1; i < 50; i++) {
          const q = i / 50, x = c.px + (r.x - c.px) * q, y = CAM_PIVOT_Y + (r.y - CAM_PIVOT_Y) * q;
          const rq = roofAt(Math.abs(x));
          if (rq !== null) expect(y, JSON.stringify(c)).toBeGreaterThan(rq - 0.06);
        }
      }
      const t = Math.abs(c.cx - c.px) > 1e-6 ? (r.x - c.px) / (c.cx - c.px) : (r.z - c.pz) / (c.cz - c.pz);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y).toBeCloseTo(CAM_PIVOT_Y + (c.cy - CAM_PIVOT_Y) * t, 6);
      if (t < 1 - 1e-9) clipped++;
    }
    expect(n).toBeGreaterThan(5000);
    expect(clipped).toBeGreaterThan(0);
  });

  it("người bán ngồi: nhìn từ lối đi vào và ra sau lưng thì không đổi; xoay ngang thì camera hạ xuống dưới mái", () => {
    const seat = seatPosition(A.slot);
    for (const zoom of ZOOMS) {
      const cam = followCamOffset(zoom, true);
      for (const yaw of [seatedCamYaw(seat.x), seatedCamYaw(seat.x) + Math.PI]) {
        const cx = seat.x - Math.sin(yaw) * cam.back, cz = seat.z - Math.cos(yaw) * cam.back;
        const r = clipCameraToRoofs(seat.x, CAM_PIVOT_Y, seat.z, cx, cam.height, cz);
        expect([r.x, r.y, r.z]).toEqual([cx, cam.height, cz]);
      }
    }
    const cam = followCamOffset(1, true);
    const r = clipCameraToRoofs(seat.x, CAM_PIVOT_Y, seat.z, seat.x, cam.height, seat.z + cam.back);
    expect(r.y).toBeLessThan(ROOF_FRONT_Y + 0.4);
    expect(r.z - seat.z).toBeGreaterThan(2); // vẫn lùi ra xa người ngồi, không dí sát
  });

  it("đứng giữa lối đi ở zoom mặc định: camera không bao giờ bị kéo lại", () => {
    const cam = followCamOffset(1);
    let same = 0;
    for (let k = 0; k < 72; k++) {
      const yaw = (k / 72) * Math.PI * 2;
      const cx = -Math.sin(yaw) * cam.back, cz = 13 - Math.cos(yaw) * cam.back;
      const r = clipCameraToRoofs(0, CAM_PIVOT_Y, 13, cx, cam.height, cz);
      if (r.x === cx && r.y === cam.height && r.z === cz) same++;
    }
    expect(same).toBe(72);
  });
});
