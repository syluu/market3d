import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Bảng menu treo: tấm bảng đen viền gỗ treo bằng hai dây dưới mép mái, ở góc trước bên phải sạp (nhìn từ lối đi).
 * Trước đây là giá vẽ chữ A đứng dưới đất trước quầy: chợ đông thì người đứng xem che mất, khó bấm. Treo cao hơn
 * đầu người nên camera (cao 4.4 m sau lưng) luôn thấy, và bấm được dù có người đứng trước sạp.
 * Tất cả gộp thành MỘT geometry dùng chung MỘT texture: mặt trước bảng lấy phần bảng đen của texture, mọi mặt
 * còn lại (khung, dây, thanh treo) lấy dải màu gỗ ở mép phải texture → mọi bảng menu vẫn là 1 InstancedMesh, 1 draw call.
 * Quy ước: mặt trước quay về +z, gốc toạ độ ở mặt đất ngay dưới tâm bảng, đơn vị mét.
 */

/** Texture: [0, FACE_U] là mặt bảng (đen, chữ MENU), [FACE_U, 1] là dải gỗ. */
export const TEX_W = 160;
export const TEX_H = 136;
export const FACE_U = 128 / TEX_W;
/** UV của dải gỗ (giữa dải, xa mép để mipmap không lẫn màu bảng). */
export const WOOD_UV: [number, number] = [(FACE_U + 1) / 2, 0.5];

/** Tấm bảng: rộng 0.8 m, cao 0.85 m, mép dưới 1.65 m (trên đầu nhân vật), mép trên 2.5 m — dưới diềm mái (≈ 2.6 m) để diềm không che chữ MENU. */
export const BOARD = { w: 0.8, h: 0.85, d: 0.04, bottom: 1.65 };
export const BOARD_TOP = BOARD.bottom + BOARD.h;
/** Đầu dây buộc vào mặt dưới mái (mép trước mái ≈ 2.9 m, cao dần vào trong). */
export const ROPE_TOP = 2.95;

function paint(g: THREE.BufferGeometry, keepFront: boolean): THREE.BufferGeometry {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry: 6 mặt × 4 đỉnh theo thứ tự +x, −x, +y, −y, +z, −z; giữ UV mặt +z (16–19) nếu là mặt bảng.
  for (let i = 0; i < uv.count; i++) {
    if (keepFront && i >= 16 && i < 20) uv.setX(i, uv.getX(i) * FACE_U);
    else uv.setXY(i, WOOD_UV[0], WOOD_UV[1]);
  }
  return g;
}

function block(w: number, h: number, d: number, x: number, y: number, z = 0, face = false): THREE.BufferGeometry {
  const g = paint(new THREE.BoxGeometry(w, h, d), face);
  g.translate(x, y, z);
  return g;
}

export function menuBoardGeometry(): THREE.BufferGeometry {
  const { w, h, d, bottom } = BOARD;
  const parts: THREE.BufferGeometry[] = [
    block(w, h, d, 0, bottom + h / 2, 0, true), // tấm bảng (mặt trước có chữ)
    block(w + 0.08, 0.06, 0.06, 0, BOARD_TOP + 0.02, -0.005), // thanh treo trên đầu bảng
    block(w + 0.04, 0.04, 0.05, 0, bottom - 0.01, -0.005), // nẹp dưới
  ];
  // Hai sợi dây từ thanh treo lên mái.
  const ropeH = ROPE_TOP - (BOARD_TOP + 0.04);
  for (const sx of [-1, 1]) parts.push(block(0.025, ropeH, 0.025, sx * (w / 2 - 0.06), BOARD_TOP + 0.04 + ropeH / 2, -0.005));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  g.computeBoundingBox();
  return g;
}

/** Mặt bảng đen viền gỗ, chữ "MENU" và "Bấm để xem"; dải gỗ bên phải cho khung và dây. Mọi bảng dùng chung. */
export function menuBoardTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  const k = 2; // vẽ gấp đôi cho chữ nét hơn
  c.width = TEX_W * k; c.height = TEX_H * k; // phần mặt bảng 128 × 136 cùng tỉ lệ 0.8 × 0.85 m
  const g = c.getContext("2d")!;
  g.scale(k, k);
  g.fillStyle = "#9a6a3e"; g.fillRect(0, 0, TEX_W, TEX_H); // gỗ (viền + dải phải)
  g.fillStyle = "#23282e"; g.fillRect(7, 7, 114, TEX_H - 14);
  g.fillStyle = "#ffd76a"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `800 32px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText("MENU", 64, 36);
  g.strokeStyle = "rgba(244, 241, 234, 0.8)"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(28, 58); g.lineTo(100, 58); g.stroke();
  g.strokeStyle = "rgba(244, 241, 234, 0.45)"; g.lineWidth = 3;
  for (let i = 0; i < 2; i++) {
    const y = 74 + i * 16;
    g.beginPath(); g.moveTo(22, y); g.lineTo(i % 2 ? 78 : 88, y); g.stroke();
    g.beginPath(); g.moveTo(96, y); g.lineTo(106, y); g.stroke(); // cột giá
  }
  g.fillStyle = "#f4f1ea";
  g.font = `700 14px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText("👆 Bấm để xem", 64, 114);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
