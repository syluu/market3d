import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Bảng menu dạng giá vẽ chữ A: mặt bảng đen + hai thanh dọc, thanh trên, khay phấn, thanh giằng, hai chân sau.
 * Tất cả gộp thành MỘT geometry dùng chung MỘT texture: mặt trước bảng lấy phần bảng đen của texture, mọi mặt
 * còn lại (khung, chân, cạnh bảng) lấy dải màu gỗ ở mép phải texture → mọi bảng menu vẫn là 1 InstancedMesh, 1 draw call.
 * Quy ước: mặt trước quay về +z, chân chạm đất ở y = 0, đơn vị mét.
 */

/** Texture: [0, FACE_U] là mặt bảng (đen, chữ MENU), [FACE_U, 1] là dải gỗ. */
export const TEX_W = 160;
export const TEX_H = 170;
export const FACE_U = 128 / TEX_W;
/** UV của dải gỗ (giữa dải, xa mép để mipmap không lẫn màu bảng). */
export const WOOD_UV: [number, number] = [(FACE_U + 1) / 2, 0.5];

/** Nghiêng ra sau của khung trước (rad). */
export const TILT = 0.13;
export const RAIL_LEN = 1.45;
export const RAIL_X = 0.34;
export const BOARD = { w: 0.62, h: 0.82, d: 0.035, at: 0.98 };
/** Chân sau chạm đất cách chân trước chừng này về phía sau (−z). */
export const BACK_FOOT_Z = -0.55;

const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const tilt = new THREE.Matrix4().makeRotationX(-TILT);

/** Điểm cách chân khung trước `l` mét dọc theo thanh dọc (đã nghiêng). */
const railPoint = (x: number, l: number, z = 0) => new THREE.Vector3(x, l, z).applyMatrix4(tilt);

function paint(g: THREE.BufferGeometry, keepFront: boolean): THREE.BufferGeometry {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry: 6 mặt × 4 đỉnh theo thứ tự +x, −x, +y, −y, +z, −z; giữ UV mặt +z (16–19) nếu là mặt bảng.
  for (let i = 0; i < uv.count; i++) {
    if (keepFront && i >= 16 && i < 20) uv.setX(i, uv.getX(i) * FACE_U);
    else uv.setXY(i, WOOD_UV[0], WOOD_UV[1]);
  }
  return g;
}

/** Khối dọc theo thanh dọc của khung trước, tâm cách chân `l` mét, lệch `dz` theo pháp tuyến bảng. */
function onRail(w: number, h: number, d: number, x: number, l: number, dz = 0, face = false): THREE.BufferGeometry {
  const g = paint(new THREE.BoxGeometry(w, h, d), face);
  g.translate(x, l, dz);
  g.applyMatrix4(tilt);
  return g;
}

/** Thanh nối hai điểm a → b, tiết diện t × t. */
function beam(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const g = paint(new THREE.BoxGeometry(t, dir.length(), t), false);
  g.applyQuaternion(_q.setFromUnitVectors(_up, dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

export function menuBoardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) parts.push(onRail(0.045, RAIL_LEN, 0.045, sx * RAIL_X, RAIL_LEN / 2)); // thanh dọc
  parts.push(onRail(BOARD.w, BOARD.h, BOARD.d, 0, BOARD.at, 0, true)); // mặt bảng
  parts.push(onRail(RAIL_X * 2 + 0.08, 0.06, 0.06, 0, RAIL_LEN - 0.03)); // thanh trên
  parts.push(onRail(RAIL_X * 2, 0.03, 0.09, 0, BOARD.at - BOARD.h / 2 - 0.02, 0.03)); // khay phấn
  parts.push(onRail(RAIL_X * 2, 0.035, 0.035, 0, 0.28)); // thanh giằng dưới
  // Hai chân sau: từ bản lề dưới thanh trên xuống đất phía sau, giằng ngang ở giữa.
  const hinge = (sx: number) => railPoint(sx * (RAIL_X - 0.05), RAIL_LEN - 0.08, -0.04);
  const foot = (sx: number) => new THREE.Vector3(sx * (RAIL_X - 0.02), 0, BACK_FOOT_Z);
  for (const sx of [-1, 1]) parts.push(beam(hinge(sx), foot(sx), 0.04));
  const mid = (sx: number) => hinge(sx).lerp(foot(sx), 0.6);
  parts.push(beam(mid(-1), mid(1), 0.03));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox!.min.y, 0); // góc khối nghiêng lún xuống vài mm: nhấc lên cho chân chạm đúng mặt đất
  g.computeBoundingBox();
  return g;
}

/** Mặt bảng đen viền gỗ, chữ "MENU" và vài dòng phấn; dải gỗ bên phải cho khung và chân. Mọi bảng dùng chung. */
export function menuBoardTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = TEX_W; c.height = TEX_H; // phần mặt bảng 128 × 170 cùng tỉ lệ 0.62 × 0.82 m
  const g = c.getContext("2d")!;
  g.fillStyle = "#9a6a3e"; g.fillRect(0, 0, TEX_W, TEX_H); // gỗ (viền + dải phải)
  g.fillStyle = "#23282e"; g.fillRect(6, 6, 116, TEX_H - 12);
  g.fillStyle = "#f4f1ea"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `700 30px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText("MENU", 64, 34);
  g.strokeStyle = "rgba(244, 241, 234, 0.8)"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(30, 54); g.lineTo(98, 54); g.stroke();
  g.strokeStyle = "rgba(244, 241, 234, 0.5)"; g.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const y = 76 + i * 22;
    g.beginPath(); g.moveTo(20, y); g.lineTo(i % 2 ? 78 : 90, y); g.stroke();
    g.beginPath(); g.moveTo(98, y); g.lineTo(108, y); g.stroke(); // cột giá
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
