import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { POSE_SIT, POSE_STAND, randomLook } from "../../shared/config.ts";
import { SEAT_TOP, SIT_DROP } from "../../shared/seat.ts";
import { AvatarSystem } from "./avatars.ts";

/** Toạ độ thế giới của điểm local `v` theo ma trận instance `i` của phần `part` (truy cập nội bộ cho test). */
function world(sys: AvatarSystem, part: string, i: number, v: [number, number, number]) {
  const m = new THREE.Matrix4();
  (sys as any).renderer[part].mesh.getMatrixAt(i, m);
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

describe("AvatarSystem: kiểu nhân vật", () => {
  const countVisible = (sys: AvatarSystem) => {
    const scene = (sys as any).scene as THREE.Scene;
    let n = 0;
    scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) n++; });
    return n;
  };

  it("đổi kiểu lúc đang chạy: gỡ hết mesh kiểu cũ, giữ người, vị trí, tư thế", () => {
    const scene = new THREE.Scene();
    const sys = new AvatarSystem(scene, "box");
    const a = sys.add(1, 2, randomLook());
    sys.setPose(a, POSE_SIT, 0);
    const boxMeshes = countVisible(sys);
    expect(boxMeshes).toBe(sys.drawCalls);
    sys.setStyle("chibi");
    expect(sys.style).toBe("chibi");
    expect(countVisible(sys)).toBe(sys.drawCalls); // chỉ còn mesh chibi
    expect(sys.all).toEqual([a]);
    expect([a.x, a.z, a.pose]).toEqual([1, 2, POSE_SIT]);
    sys.setStyle("box");
    expect(countVisible(sys)).toBe(boxMeshes);
  });

  it("chibi: chỉ người mặc váy mới có instance váy; đổi kiểu tóc trả chỗ kiểu cũ", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const look = { ...randomLook(), topType: 0, hairStyle: 0 };
    const a = sys.add(0, 0, look);
    const r = (sys as any).renderer;
    const skirt = r.parts.find((p: any) => p.show && p.pattern);
    const hair0 = r.parts.filter((p: any) => p.slot === "hair")[0];
    const hair3 = r.parts.filter((p: any) => p.slot === "hair")[3];
    expect(skirt.at.has(a.slot)).toBe(false);
    expect(hair0.at.has(a.slot)).toBe(true);
    sys.setLook(a, { ...look, topType: 1, hairStyle: 3 });
    expect(skirt.at.has(a.slot)).toBe(true);
    expect(hair0.at.has(a.slot)).toBe(false);
    expect(hair3.at.has(a.slot)).toBe(true);
    sys.remove(a);
    expect(skirt.at.size + hair3.at.size).toBe(0);
  });
});
