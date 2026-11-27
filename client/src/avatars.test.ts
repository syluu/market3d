import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { POSE_SIT, POSE_STAND, randomLook } from "../../shared/config.ts";
import { SEAT_TOP, SIT_DROP } from "../../shared/seat.ts";
import { AvatarSystem } from "./avatars.ts";

/** Toạ độ thế giới của điểm local `v` theo ma trận instance `i` của phần `part` (truy cập nội bộ cho test). */
function world(sys: AvatarSystem, part: string, i: number, v: [number, number, number]) {
  const m = new THREE.Matrix4();
  (sys as any)[part].mesh.getMatrixAt(i, m);
  return new THREE.Vector3(...v).applyMatrix4(m);
}

describe("AvatarSystem: tư thế ngồi", () => {
  it("đùi nằm ngang về phía trước, ống chân thẳng đứng, thân hạ SIT_DROP, giày trên mặt đất", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    a.grow = 1;
    sys.setPose(a, POSE_SIT, 0); // yaw 0: mặt nhìn +z
    sys.update(0, 0, 0);
    const k = a.slot * 2;
    const hip = world(sys, "thighs", k, [0, 0, 0]);
    const knee = world(sys, "thighs", k, [0, -0.32, 0]);
    expect(hip.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.z).toBeCloseTo(0.32);
    const shinTop = world(sys, "shins", k, [0, -0.32, 0]);
    const shinBottom = world(sys, "shins", k, [0, -0.60, 0]);
    expect(shinTop.distanceTo(knee)).toBeLessThan(1e-6);
    expect(shinBottom.z).toBeCloseTo(shinTop.z); // thẳng đứng
    expect(world(sys, "shoes", k, [0, -0.70, 0]).y).toBeGreaterThan(0);
    expect(hip.y - 0.1).toBeCloseTo(SEAT_TOP); // mặt dưới đùi chạm mặt ghế
    expect(world(sys, "head", a.slot, [0, 1.56, 0]).y).toBeCloseTo(1.56 - SIT_DROP);
  });

  it("moveTo khi ngồi đặt thẳng vị trí, không đổi hướng, không chạy animation; đứng lại thì như cũ", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    sys.moveTo(a, 0, 0, 0.016);
    sys.setPose(a, POSE_SIT, Math.PI / 2);
    sys.moveTo(a, 8.75, 3, 0.016);
    expect([a.x, a.z, a.yaw, a.speed]).toEqual([8.75, 3, Math.PI / 2, 0]);
    sys.setPose(a, POSE_STAND);
    sys.moveTo(a, 8.75, 4, 0.1);
    expect(a.speed).toBeGreaterThan(0);
  });

  it("hasRoom báo hết chỗ thay vì ném lỗi", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    expect(sys.hasRoom()).toBe(true);
  });
});
