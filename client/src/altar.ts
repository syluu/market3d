import * as THREE from "three";
import { ALTAR_X, ALTAR_Z } from "../../shared/config.ts";
import { Parts, unit, type V3 } from "./meshParts.ts";

/**
 * Bàn thờ Thần Tài – Ông Địa trong chợ, gần cổng (ALTAR_X / ALTAR_Z, shared/config.ts), quay mặt ra lối đi.
 * Dựng trong toạ độ local mặt nhìn +z rồi xoay cả nhóm để mặt trước nhìn +x (ra lối đi).
 *
 *   bệ đá ─ tủ thờ sơn son (cánh tủ viền vàng, chữ Phúc) ─ trên mặt tủ: miếu thờ mái cong, trong miếu tượng Thần Tài
 *   (trái, nhìn từ ngoài) và Ông Địa (phải); trước miếu: bát hương 3 nén nhang, hai cây đèn nến, mâm ngũ quả,
 *   bình hoa, ba chén nước, mèo vẫy tay; trước bệ: chiếu đỏ để quỳ lạy.
 *
 * Chi phí: 5 draw call cố định —
 *  1. khối tĩnh (Lambert, màu đỉnh) gộp một geometry; 2. phần tự sáng (đèn lồng, đầu nhang, chữ Phúc) gộp một geometry;
 *  3. bảng chữ "THẦN TÀI · THỔ ĐỊA" (texture canvas); 4. ngọn lửa nến lung linh (InstancedMesh 2);
 *  5. khói nhang (Points, bay lên hoàn toàn trong vertex shader). Chất lượng Thấp: tắt khói.
 */

const RED = 0xa3141c, RED_DARK = 0x7a0d12, GOLD = 0xe8b13a, GOLD_DARK = 0xb8862a, WOOD = 0x5a2a1a, STONE = 0x6d6560;
const SKIN = 0xf0c89c, ROOF = 0x8e1a16;

/** Mặt trên tủ thờ (local y). */
const TOP = 1.35;
/** Chiều cao lòng miếu (tới xà trước). */
const SHRINE_H = 1.5;
/** Đầu ba nén nhang (local) — nguồn khói. */
const INCENSE_TIPS: V3[] = [[-0.07, TOP + 0.66, 0.45], [0, TOP + 0.7, 0.45], [0.07, TOP + 0.66, 0.45]];
const FLAMES: V3[] = [[-1.15, TOP + 0.62, 0.45], [1.15, TOP + 0.62, 0.45]];

export interface Altar {
  group: THREE.Group;
  update(t: number): void;
  setQuality(q: "high" | "low"): void;
  dispose(): void;
}

function cabinet(P: Parts, G: Parts) {
  // Bệ đá và tủ thờ
  P.box(STONE, [0, 0.12, 0], [3.6, 0.24, 2.0]);
  P.box(RED, [0, 0.8, 0], [3.2, 1.1, 1.5]);
  P.box(GOLD, [0, 0.3, 0], [3.26, 0.1, 1.56]);
  P.box(GOLD, [0, TOP - 0.04, 0], [3.3, 0.08, 1.6]);
  P.box(RED_DARK, [0, TOP + 0.02, 0], [3.4, 0.05, 1.7]); // mặt tủ nhô ra
  // Hai cánh tủ: khung vàng, lõi đỏ thẫm
  for (const s of [-1, 1]) {
    const x = s * 0.95;
    P.box(GOLD, [x, 0.82, 0.751], [1.0, 0.78, 0.02]);
    P.box(RED_DARK, [x, 0.82, 0.758], [0.88, 0.66, 0.02]);
    P.box(GOLD_DARK, [x, 0.82, 0.766], [0.5, 0.36, 0.01]); // ô hoa văn
    P.box(GOLD, [s * 0.2, 0.82, 0.77], [0.06, 0.16, 0.03]); // tay nắm
  }
  // Chữ Phúc tròn giữa tủ
  G.add(unit.cyl(20), GOLD, [0, 0.82, 0.76], [Math.PI / 2, 0, 0], [0.42, 0.02, 0.42]);
  P.add(unit.cyl(20), RED, [0, 0.82, 0.772], [Math.PI / 2, 0, 0], [0.3, 0.02, 0.3]);
  P.box(GOLD, [0, 0.82, 0.782], [0.2, 0.035, 0.01]);
  P.box(GOLD, [0, 0.82, 0.782], [0.035, 0.2, 0.01]);
  // Chân tủ
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(WOOD, [sx * 1.5, 0.27, sz * 0.66], [0.16, 0.06, 0.16]);
}

/** Miếu thờ trên mặt tủ: tường sau, hai vách, bốn cột, mái cong hai lớp, lưỡng long chầu nguyệt. */
function shrine(P: Parts, G: Parts) {
  const y0 = TOP + 0.05, H = SHRINE_H, W = 2.3, z0 = -0.7, zF = 0.15;
  P.box(RED_DARK, [0, y0 + 0.04, (z0 + zF) / 2], [W, 0.08, zF - z0 + 0.1]); // sàn miếu
  P.box(RED, [0, y0 + H / 2, z0], [W, H, 0.08]); // tường sau
  P.box(GOLD_DARK, [0, y0 + H * 0.62, z0 + 0.045], [W - 0.4, H * 0.5, 0.01]); // tranh vàng sau tượng
  G.add(unit.cyl(20), GOLD, [0, y0 + H * 0.84, z0 + 0.06], [Math.PI / 2, 0, 0], [0.28, 0.01, 0.28]); // hào quang
  for (const s of [-1, 1]) P.box(RED, [s * (W / 2 - 0.04), y0 + H / 2, (z0 + zF) / 2], [0.08, H, zF - z0]); // vách
  // Cột trước (đỏ, mũ vàng) và xà trước (chỗ treo bảng chữ)
  for (const x of [-1.05, -0.62, 0.62, 1.05]) {
    P.add(unit.cyl(10), RED, [x, y0 + H / 2, zF], [0, 0, 0], [0.11, H, 0.11]);
    P.add(unit.cyl(10), GOLD, [x, y0 + 0.06, zF], [0, 0, 0], [0.16, 0.12, 0.16]);
    P.add(unit.cyl(10), GOLD, [x, y0 + H - 0.05, zF], [0, 0, 0], [0.15, 0.1, 0.15]);
  }
  P.box(RED, [0, y0 + H + 0.12, zF], [W + 0.1, 0.3, 0.14]);
  P.box(GOLD, [0, y0 + H - 0.02, zF + 0.02], [W + 0.1, 0.05, 0.14]);
  // Mái: hai lớp dốc về trước / sau, viền vàng, đầu đao cong vút ở bốn góc
  const ry = y0 + H + 0.3;
  for (const [y, w, d, tilt] of [[ry, W + 0.6, 1.25, 0.42], [ry + 0.32, W + 0.1, 0.95, 0.5]] as const) {
    for (const s of [-1, 1]) {
      P.box(ROOF, [0, y + 0.1, (z0 + zF) / 2 + s * d * 0.22], [w, 0.07, d * 0.5], [s * tilt, 0, 0]);
      P.box(GOLD, [0, y + 0.1 - d * 0.1, (z0 + zF) / 2 + s * d * 0.45], [w, 0.04, 0.05], [s * tilt, 0, 0]);
    }
    P.box(GOLD, [0, y + 0.22, (z0 + zF) / 2], [w * 0.98, 0.06, 0.08]); // nóc
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      P.add(unit.cone(6), GOLD, [sx * (w / 2 + 0.04), y + 0.12, (z0 + zF) / 2 + sz * d * 0.42], [sz * -0.5, 0, sx * -0.9], [0.09, 0.28, 0.09]);
    }
  }
  // Lưỡng long chầu nguyệt trên nóc: mặt trăng (ngọc) giữa, hai rồng (chuỗi khối tròn uốn lượn, đầu quay vào ngọc)
  const ny = ry + 0.57, nz = (z0 + zF) / 2;
  G.add(unit.ico(1), 0xffd36b, [0, ny + 0.2, nz], [0, 0, 0], [0.2, 0.2, 0.2]);
  P.add(unit.cone(8), GOLD, [0, ny + 0.06, nz], [0, 0, 0], [0.14, 0.12, 0.14]);
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, r = 0.085 - t * 0.04;
      P.add(unit.ico(1), i % 3 === 1 ? GOLD : 0x2f8f55, [s * (0.2 + t * 0.6), ny + r * 0.6 + Math.sin(t * Math.PI * 1.6) * 0.1, nz], [0, 0, 0], [r * 2, r * 2, r * 2]);
    }
    P.add(unit.cone(5), GOLD, [s * 0.22, ny + 0.2, nz], [0, 0, s * 0.7], [0.05, 0.14, 0.05]); // sừng
    P.add(unit.cone(5), GOLD, [s * 0.84, ny + 0.12, nz], [0, 0, s * -0.9], [0.06, 0.16, 0.06]); // đuôi
  }
  // Đèn lồng đỏ treo hai góc mái trước
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.15), z = zF + 0.3;
    P.box(0x3a2a20, [x, ry - 0.05, z], [0.015, 0.2, 0.015]);
    G.add(unit.ico(1), 0xff4433, [x, ry - 0.32, z], [0, 0, 0], [0.26, 0.32, 0.26]);
    P.add(unit.cyl(8), GOLD, [x, ry - 0.14, z], [0, 0, 0], [0.13, 0.04, 0.13]);
    P.add(unit.cyl(8), GOLD, [x, ry - 0.5, z], [0, 0, 0], [0.13, 0.04, 0.13]);
    P.box(0xffcf3a, [x, ry - 0.6, z], [0.03, 0.14, 0.03]); // tua
  }
}

/** Tượng ngồi trên đôn: Thần Tài (mũ cánh chuồn, râu đen, ôm thỏi vàng) và Ông Địa (bụng phệ, cười, cầm quạt). */
function statues(P: Parts) {
  const y0 = TOP + 0.13, z = -0.36, K = 1.25; // K: phóng to tượng (toạ độ bên dưới tính cho tượng cao ~0.85 m)
  /** Thêm một khối của tượng đặt ở (cx, b): vị trí / cỡ nhân K. */
  const fig = (cx: number, b: number) => (geo: THREE.BufferGeometry, c: number, [dx, dy, dz]: V3, r: V3, [sx, sy, sz]: V3) =>
    P.add(geo, c, [cx + dx * K, b + dy * K, z + dz * K], r, [sx * K, sy * K, sz * K]);
  const NO: V3 = [0, 0, 0];
  // Đôn cao (tượng nhô lên khỏi đồ cúng phía trước)
  for (const x of [-0.46, 0.46]) {
    P.box(GOLD_DARK, [x, y0 + 0.08, z], [0.62, 0.16, 0.46]);
    P.box(RED_DARK, [x, y0 + 0.17, z], [0.56, 0.03, 0.42]);
  }
  const b = y0 + 0.18;
  // Thần Tài (bên trái nhìn từ ngoài vào = −x)
  {
    const f = fig(-0.46, b);
    f(unit.box(), RED, [0, 0.13, 0], NO, [0.4, 0.26, 0.32]); // vạt áo ngồi
    f(unit.cyl(10), GOLD, [0, 0.4, 0], NO, [0.3, 0.3, 0.24]); // thân áo vàng
    f(unit.box(), RED, [0, 0.4, 0.12], NO, [0.08, 0.28, 0.02]); // nẹp áo
    f(unit.ico(1), SKIN, [0, 0.63, 0], NO, [0.21, 0.22, 0.2]); // đầu
    f(unit.cone(6), 0x1c1a1a, [0, 0.5, 0.08], [Math.PI, 0, 0], [0.09, 0.16, 0.06]); // râu
    for (const s of [-1, 1]) f(unit.ico(0), 0x1c1a1a, [s * 0.04, 0.65, 0.095], NO, [0.025, 0.02, 0.015]); // mắt
    f(unit.cyl(10), 0x1c1a1a, [0, 0.79, 0], NO, [0.22, 0.13, 0.21]); // mũ
    f(unit.box(), GOLD, [0, 0.75, 0.01], NO, [0.23, 0.03, 0.22]);
    f(unit.box(), 0x1c1a1a, [0, 0.8, -0.02], [0, 0, 0.12], [0.5, 0.025, 0.06]); // cánh chuồn
    f(unit.box(), 0xffc93c, [0, 0.34, 0.17], NO, [0.16, 0.06, 0.08]); // thỏi vàng ôm trước bụng
    f(unit.box(), 0xffc93c, [0, 0.38, 0.17], NO, [0.1, 0.04, 0.06]);
    for (const s of [-1, 1]) f(unit.ico(0), SKIN, [s * 0.09, 0.33, 0.16], NO, [0.07, 0.06, 0.06]); // tay
  }
  // Ông Địa (bên phải = +x)
  {
    const f = fig(0.46, b);
    f(unit.box(), 0x8a5a2b, [0, 0.12, 0], NO, [0.44, 0.24, 0.32]); // quần ngồi
    f(unit.ico(1), SKIN, [0, 0.36, 0.03], NO, [0.38, 0.36, 0.34]); // bụng phệ
    for (const s of [-1, 1]) f(unit.box(), 0xb0392b, [s * 0.16, 0.4, 0], NO, [0.1, 0.32, 0.3]); // áo khoác mở
    f(unit.ico(1), SKIN, [0, 0.64, 0], NO, [0.24, 0.23, 0.22]); // đầu tròn
    f(unit.box(), 0x4a1a14, [0, 0.6, 0.106], NO, [0.07, 0.018, 0.01]); // miệng cười
    for (const s of [-1, 1]) {
      f(unit.box(), 0x1c1a1a, [s * 0.05, 0.665, 0.108], [0, 0, s * 0.3], [0.045, 0.012, 0.01]); // mắt híp
      f(unit.ico(0), 0xf2a48a, [s * 0.08, 0.62, 0.095], NO, [0.05, 0.035, 0.02]); // má hồng
    }
    f(new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0x6b3a1f, [0, 0.7, 0], NO, [0.25, 0.16, 0.24]); // khăn
    f(unit.cyl(12), 0xd9b77a, [0.24, 0.48, 0.08], [Math.PI / 2, 0, 0.4], [0.24, 0.015, 0.24]); // quạt mo cầm tay phải
    f(unit.box(), 0x6b4a2f, [0.2, 0.36, 0.08], [0, 0, 0.4], [0.025, 0.16, 0.025]);
    f(unit.ico(0), SKIN, [-0.17, 0.3, 0.12], NO, [0.08, 0.07, 0.07]);
  }
  // Vàng thỏi xếp giữa hai tượng
  for (const x of [-0.1, 0, 0.1]) P.box(0xffc93c, [x, y0 + 0.04, z + 0.2], [0.09, 0.05, 0.06]);
}

/** Đồ thờ trên mặt tủ: bát hương + nhang, đèn nến, mâm ngũ quả, bình hoa, chén nước, mèo vẫy tay. */
function offerings(P: Parts, G: Parts) {
  const y = TOP + 0.045;
  // Bát hương men lam
  P.add(unit.cyl(16), 0xe9eef2, [0, y + 0.1, 0.45], [0, 0, 0], [0.36, 0.2, 0.36]);
  P.add(unit.cyl(16), 0x2f5fa8, [0, y + 0.1, 0.45], [0, 0, 0], [0.365, 0.05, 0.365]);
  P.add(unit.cyl(16), 0xb8a98a, [0, y + 0.2, 0.45], [0, 0, 0], [0.32, 0.01, 0.32]); // tro
  // Ba nén nhang: chân đỏ, đầu đỏ rực
  for (const tip of INCENSE_TIPS) {
    const [tx, ty, tz] = tip, by = y + 0.2;
    const len = ty - by, ang = Math.atan2(tx, len);
    P.box(0x9c2a1f, [tx / 2, by + len / 2, tz], [0.012, len, 0.012], [0, 0, -ang]);
    G.add(unit.ico(0), 0xff5a1f, tip, [0, 0, 0], [0.025, 0.04, 0.025]);
  }
  // Hai cây đèn nến: chân đồng, nến đỏ (ngọn lửa là mesh riêng, lung linh)
  for (const [fx, fy, fz] of FLAMES) {
    P.add(unit.cyl(10), GOLD_DARK, [fx, y + 0.03, fz], [0, 0, 0], [0.24, 0.06, 0.24]);
    P.add(unit.cyl(8), GOLD_DARK, [fx, y + 0.2, fz], [0, 0, 0], [0.06, 0.32, 0.06]);
    P.add(unit.cyl(10), GOLD_DARK, [fx, y + 0.37, fz], [0, 0, 0], [0.16, 0.03, 0.16]);
    P.add(unit.cyl(10), 0xd4161e, [fx, fy - 0.12, fz], [0, 0, 0], [0.09, 0.2, 0.09]);
  }
  // Mâm ngũ quả (bên trái): mâm vàng, chuối, bưởi, cam, quýt, thanh long
  {
    const mx = -0.68, mz = 0.4;
    P.add(unit.cyl(16), GOLD, [mx, y + 0.08, mz], [0, 0, 0], [0.12, 0.12, 0.12]);
    P.add(unit.cyl(16), GOLD, [mx, y + 0.15, mz], [0, 0, 0], [0.46, 0.03, 0.46]);
    P.add(unit.ico(1), 0x9fc544, [mx, y + 0.28, mz - 0.04], [0, 0, 0], [0.24, 0.22, 0.24]); // bưởi
    for (let i = 0; i < 5; i++) P.add(unit.cyl(6), 0xf2d43a, [mx - 0.12 + i * 0.06, y + 0.22, mz + 0.14], [0.4, 0, 1.3], [0.05, 0.22, 0.05]); // nải chuối
    P.add(unit.ico(1), 0xf28c28, [mx + 0.16, y + 0.22, mz + 0.02], [0, 0, 0], [0.12, 0.11, 0.12]);
    P.add(unit.ico(1), 0xf28c28, [mx - 0.17, y + 0.22, mz], [0, 0, 0], [0.11, 0.1, 0.11]);
    P.add(unit.ico(1), 0xd43a7a, [mx + 0.06, y + 0.4, mz - 0.02], [0, 0, 0], [0.13, 0.15, 0.13]); // thanh long
  }
  // Bình hoa (bên phải): bình men, cúc vàng và hồng đỏ
  {
    const vx = 0.7, vz = 0.38;
    P.add(unit.cyl(12), 0xe9eef2, [vx, y + 0.18, vz], [0, 0, 0], [0.16, 0.36, 0.16]);
    P.add(unit.cyl(12), 0x2f5fa8, [vx, y + 0.24, vz], [0, 0, 0], [0.165, 0.08, 0.165]);
    const flowers: [number, number, number, number][] = [
      [0, 0.62, 0, 0xffc21a], [-0.1, 0.56, 0.05, 0xd4161e], [0.1, 0.57, -0.03, 0xffc21a],
      [0.04, 0.68, 0.08, 0xd4161e], [-0.06, 0.66, -0.07, 0xffc21a], [0.12, 0.5, 0.07, 0xffc21a], [-0.13, 0.5, -0.04, 0xd4161e],
    ];
    for (const [dx, dy, dz, c] of flowers) {
      P.box(0x3d7a2a, [vx + dx / 2, y + 0.36 + (dy - 0.36) / 2, vz + dz / 2], [0.012, dy - 0.36, 0.012], [dz, 0, -dx]);
      P.add(unit.ico(0), c, [vx + dx, y + dy, vz + dz], [0, 0, 0], [0.09, 0.07, 0.09]);
      P.add(unit.ico(0), 0x4f9a3a, [vx + dx * 0.7, y + dy - 0.08, vz + dz * 0.7], [0.5, 0, 0.3], [0.08, 0.02, 0.05]);
    }
  }
  // Ba chén nước trên đĩa
  for (const x of [-0.24, 0, 0.24]) {
    P.add(unit.cyl(10), 0xf3f5f7, [x, y + 0.01, 0.7], [0, 0, 0], [0.13, 0.015, 0.13]);
    P.add(unit.cyl(10), 0xf3f5f7, [x, y + 0.05, 0.7], [0, 0, 0], [0.08, 0.07, 0.08]);
  }
  // Mèo vẫy tay (góc phải)
  {
    const cx = 1.45, cz = -0.25;
    P.add(unit.ico(1), 0xfafafa, [cx, y + 0.13, cz], [0, 0, 0], [0.2, 0.24, 0.18]);
    P.add(unit.ico(1), 0xfafafa, [cx, y + 0.34, cz], [0, 0, 0], [0.22, 0.2, 0.2]);
    for (const s of [-1, 1]) P.add(unit.cone(4), 0xfafafa, [cx + s * 0.07, y + 0.45, cz], [0, 0, s * -0.3], [0.06, 0.08, 0.04]);
    P.box(0xd4161e, [cx, y + 0.24, cz + 0.02], [0.17, 0.03, 0.16]); // vòng cổ
    P.add(unit.cyl(10), 0xffc93c, [cx, y + 0.15, cz + 0.09], [Math.PI / 2, 0, 0], [0.09, 0.015, 0.09]); // đồng xu
    P.add(unit.ico(0), 0xfafafa, [cx + 0.11, y + 0.4, cz + 0.02], [0, 0, 0], [0.06, 0.1, 0.06]); // tay giơ
    for (const s of [-1, 1]) P.add(unit.ico(0), 0x1c1a1a, [cx + s * 0.04, y + 0.35, cz + 0.098], [0, 0, 0], [0.025, 0.03, 0.01]);
  }
}

/** Chiếu đỏ trước bệ để quỳ lạy, hai cây đèn lồng đứng hai bên. */
function front(P: Parts, G: Parts) {
  P.box(0xb3202a, [0, 0.012, 1.75], [1.9, 0.024, 1.3]);
  P.box(0xe8b13a, [0, 0.014, 1.75], [1.7, 0.024, 1.1]);
  P.box(0xb3202a, [0, 0.016, 1.75], [1.6, 0.024, 1.0]);
  for (const s of [-1, 1]) {
    const x = s * 1.55, z = 0.85;
    P.add(unit.cyl(8), STONE, [x, 0.1, z], [0, 0, 0], [0.34, 0.2, 0.34]);
    P.add(unit.cyl(8), RED, [x, 0.75, z], [0, 0, 0], [0.08, 1.1, 0.08]);
    G.add(unit.cyl(8), 0xff6a3d, [x, 1.45, z], [0, 0, 0], [0.3, 0.38, 0.3]);
    P.add(unit.cone(8), RED_DARK, [x, 1.74, z], [0, 0, 0], [0.42, 0.22, 0.42]);
    P.add(unit.cyl(8), GOLD, [x, 1.25, z], [0, 0, 0], [0.34, 0.04, 0.34]);
  }
}

/** Bảng chữ trên xà trước miếu: chữ vàng trên nền đỏ. */
function plaque(): THREE.Mesh {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 64;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#8e1016"; g.fillRect(0, 0, 512, 64);
  g.strokeStyle = "#e8b13a"; g.lineWidth = 4; g.strokeRect(4, 4, 504, 56);
  g.fillStyle = "#ffd36b"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "700 36px 'Be Vietnam Pro', system-ui, sans-serif";
  g.fillText("THẦN TÀI  ·  THỔ ĐỊA", 256, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.26), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.set(0, TOP + 0.05 + SHRINE_H + 0.12, 0.15 + 0.072);
  return m;
}

// Khói nhang: mỗi hạt xuất phát từ một đầu nhang, bay lên ~1.6 m, lắc ngang, to dần, mờ dần; lặp theo chu kỳ riêng.
const SMOKE_VS = /* glsl */ `
  uniform float uTime, uPx;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    float life = 3.2 + aSeed * 1.6;
    float age = mod(uTime + aSeed * 37.0, life) / life; // 0 → 1
    vec3 p = position;
    float rise = age * (1.3 + aSeed * 0.5);
    p.y += rise;
    float sway = sin(uTime * 0.9 + aSeed * 12.0 + rise * 3.2) * 0.07 * (0.3 + rise);
    p.x += sway + rise * 0.04;
    p.z += cos(uTime * 0.7 + aSeed * 9.0 + rise * 2.5) * 0.05 * (0.3 + rise);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min((0.05 + age * 0.22) * uPx / -mv.z, 64.0);
    vAlpha = smoothstep(0.0, 0.08, age) * (1.0 - age) * 0.45;
  }`;
const SMOKE_FS = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(0.86, 0.86, 0.88, smoothstep(0.5, 0.0, d) * vAlpha);
  }`;

function smoke(): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const per = 40, n = per * INCENSE_TIPS.length;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  INCENSE_TIPS.forEach((tip, k) => {
    for (let i = 0; i < per; i++) {
      const j = k * per + i;
      pos[j * 3] = tip[0]; pos[j * 3 + 1] = tip[1] + 0.02; pos[j * 3 + 2] = tip[2];
      seed[j] = r();
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, TOP + 1.6, 0.45), 1.6);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 600 } },
  });
  const points = new THREE.Points(g, mat);
  points.onBeforeRender = (renderer, _scene, camera) => {
    const cam = camera as THREE.PerspectiveCamera;
    mat.uniforms.uPx.value = renderer.getContext().drawingBufferHeight / (2 * Math.tan(((cam.fov ?? 55) * Math.PI) / 360));
  };
  return { points, mat };
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function buildAltar(quality: "high" | "low"): Altar {
  const P = new Parts(), G = new Parts();
  cabinet(P, G);
  shrine(P, G);
  statues(P);
  offerings(P, G);
  front(P, G);

  const group = new THREE.Group();
  group.name = "altar";
  group.position.set(ALTAR_X, 0, ALTAR_Z);
  group.rotation.y = Math.PI / 2; // mặt trước (local +z) nhìn ra lối đi (+x)
  group.add(new THREE.Mesh(P.build()!, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  group.add(new THREE.Mesh(G.build()!, new THREE.MeshBasicMaterial({ vertexColors: true })));
  group.add(plaque());

  // Ngọn lửa nến: giọt lửa sáng hơn 1 để buổi tối có glow (ngưỡng glow ban ngày cao nên ban ngày không loá).
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb347).multiplyScalar(2.2) });
  const flames = new THREE.InstancedMesh(new THREE.ConeGeometry(0.035, 0.11, 8).translate(0, 0.055, 0), flameMat, FLAMES.length);
  flames.frustumCulled = false;
  group.add(flames);
  const flicker = (t: number) => {
    FLAMES.forEach((f, i) => {
      const k = 1 + 0.18 * Math.sin(t * 13 + i * 2.1) * Math.sin(t * 7.3 + i);
      _q.setFromAxisAngle(_p.set(0, 0, 1), 0.08 * Math.sin(t * 5.1 + i * 3));
      flames.setMatrixAt(i, _m.compose(_p.set(f[0], f[1], f[2]), _q, _s.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k))));
    });
    flames.instanceMatrix.needsUpdate = true;
  };
  flicker(0);

  const sm = smoke();
  group.add(sm.points);
  const setQuality = (q: "high" | "low") => { sm.points.visible = q === "high"; };
  setQuality(quality);

  return {
    group,
    update(t: number) {
      flicker(t);
      sm.mat.uniforms.uTime.value = t;
    },
    setQuality,
    dispose() {
      group.removeFromParent();
      flames.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) { (mat as THREE.MeshBasicMaterial).map?.dispose(); mat.dispose(); }
      });
    },
  };
}
