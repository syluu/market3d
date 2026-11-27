import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HOVER_COLOR, instanceBox, pickNearest, setHighlight, type Pickable, type StallPicks } from "./picking.ts";

const cube = (x: number, y: number, z: number, h = 0.2) =>
  new THREE.Box3(new THREE.Vector3(x - h, y - h, z - h), new THREE.Vector3(x + h, y + h, z + h));
const item = (productId: number | null, box: THREE.Box3, stallId = 1): Pickable =>
  ({ kind: productId === null ? "menu" : "product", stallId, productId, box, mesh: null, index: 0 });
/** Tia từ (0, 1, 0) chạy theo +x. */
const ray = () => new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));

describe("pickNearest", () => {
  const stall: StallPicks = { stallId: 1, ax: 7.5, az: 0, items: [item(2, cube(7.5, 1, 0)), item(null, cube(6.3, 1, 0))] };

  it("chọn hộp gần gốc tia nhất", () => {
    expect(pickNearest(ray(), [stall], 5, 0)?.kind).toBe("menu");
  });
  it("tia trượt → null", () => {
    const up = new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0));
    expect(pickNearest(up, [stall], 5, 0)).toBeNull();
  });
  it("bỏ qua sạp có giữa quầy cách người chơi hơn 8 m, kể cả khi tia trúng", () => {
    expect(pickNearest(ray(), [stall], -1, 0)).toBeNull(); // cách 8.5 m
    expect(pickNearest(ray(), [stall], -0.4, 0)).not.toBeNull(); // cách 7.9 m
  });
  it("nhiều sạp: chỉ xét sạp gần, lấy vật gần nhất", () => {
    const far: StallPicks = { stallId: 2, ax: 7.5, az: 30, items: [item(9, cube(3, 1, 0), 2)] };
    expect(pickNearest(ray(), [far, stall], 5, 0)?.stallId).toBe(1);
  });
});

describe("instanceBox", () => {
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  it("biến đổi theo ma trận instance rồi nới thêm pad", () => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(1, 2, 3), new THREE.Quaternion(), new THREE.Vector3(2, 2, 2));
    const b = instanceBox(unit, m, 0.1);
    [-0.1, 0.9, 1.9].forEach((v, i) => expect(b.min.getComponent(i)).toBeCloseTo(v));
    [2.1, 3.1, 4.1].forEach((v, i) => expect(b.max.getComponent(i)).toBeCloseTo(v));
  });
  it("xoay 90° quanh Y: bề sâu và bề ngang đổi chỗ", () => {
    const flat = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.1), new THREE.Vector3(0.5, 1, 0.1));
    const m = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    const b = instanceBox(flat, m, 0);
    expect(b.max.x).toBeCloseTo(0.1);
    expect(b.max.z).toBeCloseTo(0.5);
  });
});

describe("setHighlight", () => {
  it("đổi màu đúng instance, tắt thì về trắng", () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    const white = new THREE.Color(1, 1, 1);
    mesh.setColorAt(0, white);
    mesh.setColorAt(1, white);
    const p: Pickable = { kind: "product", stallId: 1, productId: 5, box: new THREE.Box3(), mesh, index: 1 };
    const c = new THREE.Color();
    setHighlight(p, true);
    mesh.getColorAt(1, c);
    expect(c.r).toBeCloseTo(HOVER_COLOR.r);
    mesh.getColorAt(0, c);
    expect(c.r).toBeCloseTo(1);
    setHighlight(p, false);
    mesh.getColorAt(1, c);
    expect([c.r, c.g, c.b]).toEqual([1, 1, 1]);
  });
});
