import * as THREE from "three";
import { BAG_NONE, HAIR_BALD, POSE_SIT, TAROT_SPOT, TAROT_TENT, TOP_ROBE, type Look } from "../../shared/config.ts";
import { SEAT_TOP } from "../../shared/seat.ts";
import type { AvatarStyle } from "../../shared/settings.ts";
import { growScale } from "./avatarRenderer.ts";
import type { Avatar, AvatarSystem } from "./avatars.ts";
import type { LabelEntry } from "./labels.ts";
import { Parts, unit, type V3 } from "./meshParts.ts";
import { SEATED_LABEL_Y } from "./stallLayout.ts";
import { createTarotReading, type TarotAi, type TarotReading } from "./tarotReading.ts";

/**
 * Lều xem bói Tarot ở đầu chợ (bên phải lối đi, giữa gian ném vòng và sạp hàng 1): lều bát giác sọc tím, bàn tròn phủ
 * khăn, quả cầu pha lê phát sáng, thầy Tarot ngồi sau bàn (khăn trùm đầu đính đồng xu, khuyên tai vàng, áo choàng tím).
 * Đứng vào chỗ trước bàn (TAROT_SPOT) → bảng xem bài (tarotReading.ts). Chỉ chạy ở máy mình, không gửi gì lên server.
 *
 * Thầy Tarot là một avatar thường trong AvatarSystem (như người bán ngồi tĩnh, sellerSeats.ts): đổi kiểu hộp / chibi
 * theo cài đặt, không thêm draw call. Phần riêng: lều + bàn (1 geometry màu đỉnh), biển tên, khăn trùm đầu, quả cầu,
 * quầng sáng → 5 draw call, ẩn cả khi camera ở xa > HIDE_FAR m. Không có đèn thật: quả cầu sáng bằng emissive + sprite.
 *
 * Toạ độ cục bộ của lều: gốc = tâm lều, +z = cửa lều (quay ra lối đi, thế giới −x).
 */

/** Hiện nút "Xem bói Tarot" khi đứng cách chỗ trước bàn ≤ chừng này (m). */
const NEAR = 2.6;
const HIDE_FAR = 65;
const YAW = -Math.PI / 2; // cục bộ +z → thế giới −x
/** Lều bát giác: bán kính (tâm → đỉnh) vách, cao vách, bán kính & cao mái. */
const R = 1.55, WALL_H = 2.4, ROOF_R = 1.85, ROOF_H = 1.3;
/** Thầy ngồi sau bàn (cục bộ z), bàn ở giữa. */
const TELLER_Z = -0.55, TABLE_Z = 0.35, TABLE_R = 0.45, TABLE_H = 0.78;
const BALL_R = 0.17, BALL_Y = TABLE_H + 0.06 + BALL_R;
const NAME = "🔮 Thầy Tarot";
/** Lúc xem bài: camera xoay lệch chừng này (rad) so với hướng nhìn vào lều. */
const CAM_SKEW = -0.5;

const PURPLE = 0x3b1d5e, VIOLET = 0x6a3fa0, MAGENTA = 0xa8327a, GOLD = 0xf2c14e, GOLD_DARK = 0xb8862a, CLOTH = 0x2a1050, RUG = 0x7a1f3d, WOOD = 0x8a5a2b;

/** Áo choàng tím chấm bi vàng, đầu trọc (khăn trùm che), mắt to, má hồng, cười mỉm. */
const TELLER_LOOK: Look = {
  hairStyle: HAIR_BALD, hairColor: 0, skin: 2, topType: TOP_ROBE, topColor: 9, pattern: 2, patternColor: 4,
  bottomType: 0, bottomColor: 8, shoeColor: 2, bag: BAG_NONE, eyes: 1, blush: 1, mouth: 1, accessory: 0,
};

/** Hướng (sin, cos) của góc φ tính từ +z về phía +x. */
const dir = (phi: number, r: number, y: number): V3 => [Math.sin(phi) * r, y, Math.cos(phi) * r];

function buildTent(): THREE.BufferGeometry {
  const P = new Parts();
  const side = 2 * R * Math.sin(Math.PI / 8), apo = R * Math.cos(Math.PI / 8);
  // Thảm sàn bát giác + hoa văn tròn giữa.
  P.add(new THREE.CylinderGeometry(R, R, 0.04, 8), RUG, [0, 0.02, 0], [0, Math.PI / 8, 0]);
  P.add(new THREE.CylinderGeometry(0.9, 0.9, 0.012, 24), GOLD_DARK, [0, 0.045, 0]);
  P.add(new THREE.CylinderGeometry(0.82, 0.82, 0.014, 24), RUG, [0, 0.05, 0]);
  // Vách: 8 tấm sọc tím xen kẽ, bỏ 3 tấm phía cửa (0°, ±45°) cho rộng cửa nhìn vào.
  for (let k = 0; k < 8; k++) {
    const phi = (k * Math.PI) / 4;
    const front = k === 0 || k === 1 || k === 7;
    if (!front) {
      P.box(k % 2 ? VIOLET : PURPLE, dir(phi, apo, WALL_H / 2), [side + 0.02, WALL_H, 0.04], [0, phi, 0]);
      P.box(GOLD, dir(phi, apo - 0.03, WALL_H - 0.12), [side, 0.05, 0.02], [0, phi, 0]);
      P.box(GOLD, dir(phi, apo - 0.03, 0.18), [side, 0.04, 0.02], [0, phi, 0]);
      // Ngôi sao / trăng nhỏ trên vách (khối vàng dẹt).
      P.add(unit.ico(0), GOLD, dir(phi, apo - 0.04, 1.55 + (k % 2) * 0.3), [0, phi, 0.6], [0.09, 0.09, 0.03]);
    }
    // Cột vàng ở các đỉnh phía cửa (đỡ mái).
    const v = phi + Math.PI / 8;
    if (k === 0 || k === 1 || k === 6 || k === 7) P.add(unit.cyl(8), GOLD_DARK, dir(v, R, WALL_H / 2), [0, 0, 0], [0.07, WALL_H, 0.07]);
  }
  // Rèm vén hai bên cửa (đỉnh ±67.5°): trên loe rộng, thắt ở dây vàng, dưới loe nhẹ.
  for (const s of [-1, 1]) {
    const v = s * (3 * Math.PI) / 8;
    const p = dir(v, R - 0.12, 0);
    P.add(unit.cone(6), MAGENTA, [p[0], (WALL_H + 1.1) / 2, p[2]], [Math.PI, v, 0], [0.55, WALL_H - 1.1, 0.14]);
    P.add(unit.cone(6), MAGENTA, [p[0], 0.55, p[2]], [0, v, 0], [0.4, 1.1, 0.12]);
    P.add(unit.ico(0), GOLD, [p[0], 1.1, p[2]], [0, 0, 0], [0.1, 0.1, 0.1]);
  }
  // Mái chóp 8 múi sọc (mở đáy, vẽ hai mặt) + diềm rủ và quả tua vàng quanh mép.
  const ra = ROOF_R * Math.cos(Math.PI / 8), rs = 2 * ROOF_R * Math.sin(Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const phi = (k * Math.PI) / 4;
    P.add(new THREE.ConeGeometry(ROOF_R, ROOF_H, 1, 1, true, phi - Math.PI / 8, Math.PI / 4), k % 2 ? VIOLET : PURPLE, [0, WALL_H + ROOF_H / 2, 0]);
    P.box(k % 2 ? GOLD : MAGENTA, dir(phi, ra, WALL_H - 0.04), [rs + 0.02, 0.16, 0.03], [0, phi, 0]);
    P.add(unit.ico(0), GOLD, dir(phi + Math.PI / 8, ROOF_R, WALL_H - 0.14), [0, 0, 0], [0.08, 0.1, 0.08]);
  }
  // Chóp: quả cầu vàng + mũi nhọn + vầng trăng khuyết.
  P.add(unit.ico(1), GOLD, [0, WALL_H + ROOF_H + 0.06, 0], [0, 0, 0], [0.16, 0.16, 0.16]);
  P.add(unit.cone(6), GOLD, [0, WALL_H + ROOF_H + 0.3, 0], [0, 0, 0], [0.07, 0.36, 0.07]);
  P.add(new THREE.TorusGeometry(0.13, 0.03, 5, 12, Math.PI * 1.2), GOLD, [0, WALL_H + ROOF_H + 0.62, 0], [0, 0, -Math.PI * 0.1]);

  // Bàn tròn phủ khăn tím than chạm đất, mặt bàn viền vàng, sao vàng trên khăn.
  P.add(new THREE.CylinderGeometry(TABLE_R, TABLE_R + 0.08, TABLE_H - 0.02, 16), CLOTH, [0, (TABLE_H - 0.02) / 2, TABLE_Z]);
  P.add(new THREE.CylinderGeometry(TABLE_R + 0.03, TABLE_R + 0.03, 0.03, 20), GOLD, [0, TABLE_H - 0.01, TABLE_Z]);
  P.add(new THREE.CylinderGeometry(TABLE_R - 0.03, TABLE_R - 0.03, 0.012, 20), VIOLET, [0, TABLE_H + 0.008, TABLE_Z]);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + 0.3;
    P.add(unit.ico(0), GOLD, [Math.sin(a) * (TABLE_R + 0.045), 0.35 + (k % 2) * 0.18, TABLE_Z + Math.cos(a) * (TABLE_R + 0.045)], [0, a, 0.6], [0.06, 0.06, 0.02]);
  }
  // Đế quả cầu: chân vàng + vành.
  P.add(new THREE.CylinderGeometry(0.08, 0.11, 0.05, 12), GOLD_DARK, [0, TABLE_H + 0.035, TABLE_Z]);
  P.add(new THREE.TorusGeometry(0.1, 0.018, 5, 14), GOLD, [0, TABLE_H + 0.075, TABLE_Z], [Math.PI / 2, 0, 0]);
  // Ba lá bài úp trước quả cầu (phía khách) và hai cây nến.
  for (let i = -1; i <= 1; i++) {
    P.box(GOLD, [i * 0.13, TABLE_H + 0.017, TABLE_Z + 0.28], [0.1, 0.006, 0.16], [0, i * 0.12, 0]);
    P.box(VIOLET, [i * 0.13, TABLE_H + 0.021, TABLE_Z + 0.28], [0.085, 0.004, 0.145], [0, i * 0.12, 0]);
  }
  for (const s of [-1, 1]) {
    const cx = s * 0.3, cz = TABLE_Z - 0.08;
    P.add(unit.cyl(8), 0xfff1d6, [cx, TABLE_H + 0.09 + (s > 0 ? 0.02 : 0), cz], [0, 0, 0], [0.05, 0.16 + (s > 0 ? 0.04 : 0), 0.05]);
    P.add(unit.cone(6), 0xffd34d, [cx, TABLE_H + 0.21 + (s > 0 ? 0.04 : 0), cz], [0, 0, 0], [0.035, 0.07, 0.035]);
  }
  // Ghế đẩu của thầy.
  P.add(unit.cyl(12), WOOD, [0, SEAT_TOP / 2, TELLER_Z], [0, 0, 0], [0.36, SEAT_TOP, 0.36]);
  return P.build()!;
}

/** Khăn trùm đầu (đai vàng đính đồng xu, đá đỏ giữa trán, đuôi khăn sau gáy) + khuyên tai vòng; cục bộ của avatar (mặt +z). */
function buildHeadwear(style: AvatarStyle): THREE.BufferGeometry {
  // Tâm đầu và bán kính khi ngồi (avatarBox: đầu r 0.31 ở y 1.56; chibi: r 0.36 ở hông 0.58 + cổ 0.52 + 0.3), hạ SIT_DROP 0.15.
  // Mép khăn cao hơn mắt / lông mày (box: mắt tới tâm + 0.06; chibi: lông mày ở tâm + 0.1) nên chừa mặt.
  const [c, r, cap] = style === "chibi" ? [1.25, 0.36, 0.38 * Math.PI] : [1.41, 0.31, 0.41 * Math.PI];
  const SCARF = 0x4b1f73, rr = r * 1.1, edgeY = c + rr * Math.cos(cap), edgeR = rr * Math.sin(cap);
  const P = new Parts();
  P.add(new THREE.SphereGeometry(rr, 18, 8, 0, Math.PI * 2, 0, cap), SCARF, [0, c, 0]);
  P.add(new THREE.TorusGeometry(edgeR, 0.03, 6, 28), GOLD, [0, edgeY, 0], [Math.PI / 2, 0, 0]);
  // Đồng xu vàng đính trên đai (không rủ xuống che mặt), đá đỏ giữa trán ngay trên đai.
  for (let i = -4; i <= 4; i++) {
    if (i === 0) continue;
    const phi = i * 0.32;
    P.add(new THREE.CylinderGeometry(0.026, 0.026, 0.01, 10), GOLD_DARK, dir(phi, edgeR + 0.032, edgeY), [0, phi + Math.PI / 2, Math.PI / 2]);
  }
  P.add(unit.ico(0), 0xd61f4f, dir(0, edgeR + 0.03, edgeY + 0.035), [0, 0, 0], [0.075, 0.09, 0.05]);
  // Đuôi khăn rủ sau gáy tới vai, hai dải buộc.
  P.box(SCARF, [0, c - r * 0.25, -r * 0.92], [r * 1.5, r * 1.3, 0.05], [0.12, 0, 0]);
  for (const s of [-1, 1]) P.box(MAGENTA, [s * 0.06, c - r * 0.95, -r * 1.02], [0.06, r * 0.9, 0.025], [0.15, 0, s * 0.12]);
  // Khuyên tai vòng vàng dưới tai.
  for (const s of [-1, 1]) P.add(new THREE.TorusGeometry(0.055, 0.012, 5, 14), GOLD, [s * r * 0.98, c - r * 0.45 - 0.055, 0.02], [0, Math.PI / 2, 0]);
  return P.build()!;
}

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    const g = c.getContext("2d")!;
    const grd = g.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, "#6a3fa0"); grd.addColorStop(1, "#2a1050");
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = "#f2c14e"; g.lineWidth = 6;
    g.strokeRect(5, 5, 502, 118);
    g.fillStyle = "#f2c14e";
    for (const [x, y, s] of [[34, 30, 5], [478, 34, 6], [60, 98, 4], [452, 96, 4], [24, 70, 3], [490, 68, 3]]) {
      g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
    }
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffe08a";
    g.font = "800 50px 'Be Vietnam Pro', system-ui, sans-serif";
    g.fillText("🔮 XEM BÓI TAROT", 256, 52);
    g.fillStyle = "#f3e6ff";
    g.font = "600 22px 'Be Vietnam Pro', system-ui, sans-serif";
    g.fillText("Quá khứ · Hiện tại · Tương lai", 256, 101);
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(220,200,255,1)");
  grd.addColorStop(0.35, "rgba(160,120,255,0.55)");
  grd.addColorStop(1, "rgba(120,80,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface TarotHost {
  scene: THREE.Scene;
  /** Thầy Tarot AI (null = luôn dùng lời giải cố định). */
  ai?: TarotAi | null;
  camera: THREE.Camera;
  avatars: AvatarSystem;
  /** Vị trí nhân vật của mình (null nếu chưa vào chợ). */
  pos(): { x: number; z: number } | null;
  /** Đang được xem bói không (đã vào chợ, không ngồi, không mở popup, không chọn trang phục, không thắp hương…). */
  canPlay(): boolean;
  /** Tự đi tới (x, z); trả về đích để so với arrived(). */
  walkTo(x: number, z: number): object;
  arrived(): object | null;
  target(): object | null;
  clearArrived(): void;
  /** Quay mặt nhân vật / camera về phía lều. */
  face(yaw: number): void;
  setCamYaw(yaw: number): void;
}

export interface TarotTent {
  group: THREE.Group;
  readonly near: boolean;
  readonly reading: TarotReading;
  /** Đi tới chỗ trước bàn rồi mở bảng xem bài. */
  start(): void;
  update(dt: number): void;
  /** Nhãn tên trên đầu thầy Tarot (null khi không vẽ thầy). */
  label(): LabelEntry | null;
}

export function createTarotTent(h: TarotHost): TarotTent {
  const group = new THREE.Group();
  group.position.set(TAROT_TENT.x, 0, TAROT_TENT.z);
  group.rotation.y = YAW;
  const tentMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(buildTent(), tentMat));

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48), new THREE.MeshBasicMaterial({ map: signTexture() }));
  sign.position.set(0, WALL_H + 0.42, ROOF_R * Math.cos(Math.PI / 8) - 0.22);
  sign.rotation.x = -0.5; // nghiêng theo mái
  group.add(sign);

  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_R, 24, 16),
    new THREE.MeshPhongMaterial({ color: 0xcdbaff, emissive: 0x6a48e0, emissiveIntensity: 0.7, shininess: 90, specular: 0xffffff, transparent: true, opacity: 0.9 }),
  );
  ball.position.set(0, BALL_Y, TABLE_Z);
  group.add(ball);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.position.copy(ball.position);
  glow.scale.setScalar(0.85);
  group.add(glow);

  const hatMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  let hatStyle = h.avatars.style;
  const hat = new THREE.Mesh(buildHeadwear(hatStyle), hatMat);
  hat.position.set(0, 0, TELLER_Z);
  group.add(hat);
  h.scene.add(group);
  group.updateMatrixWorld(true);

  // Thầy Tarot: avatar ngồi tĩnh, quay mặt ra cửa lều (thế giới −x).
  const seat = group.localToWorld(new THREE.Vector3(0, 0, TELLER_Z));
  let teller: Avatar | null = null;
  if (h.avatars.hasRoom()) {
    teller = h.avatars.add(seat.x, seat.z, TELLER_LOOK);
    h.avatars.place(teller, seat.x, seat.z);
    h.avatars.setPose(teller, POSE_SIT, YAW);
  }
  hat.visible = !!teller;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "seat-btn tarot-btn hidden";
  btn.textContent = "🔮 Xem bói Tarot (E)";
  btn.title = "Rút 3 lá Tarot: Quá khứ · Hiện tại · Tương lai";
  document.body.append(btn);

  let near = false;
  let pending: object | null = null;
  let t = 0;
  const reading = createTarotReading(undefined, h.ai ?? null);

  const distToSpot = (p: { x: number; z: number }) => Math.hypot(p.x - TAROT_SPOT.x, p.z - TAROT_SPOT.z);

  function begin() {
    pending = null;
    h.face(TAROT_SPOT.yaw);
    // Camera lệch sang trái người mình: thấy thầy Tarot và quả cầu, bảng xem bài (bên phải) không che.
    h.setCamYaw(TAROT_SPOT.yaw + CAM_SKEW);
    reading.open();
  }

  function start() {
    if (reading.isOpen || !h.canPlay()) return;
    const p = h.pos();
    if (!p) return;
    if (distToSpot(p) < 0.25) begin();
    else pending = h.walkTo(TAROT_SPOT.x, TAROT_SPOT.z);
  }

  btn.addEventListener("click", start);
  addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== "e" || e.repeat || !near) return;
    const a = document.activeElement as HTMLElement | null;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
    start();
  });

  function update(dt: number) {
    t += dt;
    const cp = h.camera.position;
    group.visible = Math.hypot(cp.x - TAROT_TENT.x, cp.z - TAROT_TENT.z) < HIDE_FAR;

    if (pending) {
      if (h.arrived() === pending) { h.clearArrived(); if (h.canPlay()) begin(); else pending = null; }
      else if (h.target() !== pending) pending = null;
    }
    const p = h.pos();
    const nearNow = !reading.isOpen && !pending && !!p && h.canPlay() && distToSpot(p) <= NEAR;
    if (nearNow !== near) { near = nearNow; btn.classList.toggle("hidden", !near); }
    if (!group.visible) return;

    // Kiểu nhân vật đổi (cài đặt quản trị): dựng lại khăn cho vừa đầu.
    if (h.avatars.style !== hatStyle) {
      hatStyle = h.avatars.style;
      hat.geometry.dispose();
      hat.geometry = buildHeadwear(hatStyle);
    }
    // Khăn "mọc lên" cùng nhân vật khi vừa vào tầm nhìn.
    if (teller) hat.scale.setScalar(growScale(teller.grow));

    // Quả cầu: sáng lên xuống chậm, mở bảng xem bài thì sáng mạnh hơn.
    const boost = reading.isOpen ? 0.35 : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.7);
    (ball.material as THREE.MeshPhongMaterial).emissiveIntensity = 0.55 + 0.35 * pulse + boost;
    glow.material.opacity = 0.45 + 0.35 * pulse + boost;
    glow.scale.setScalar(0.8 + 0.12 * pulse + boost * 0.4);
  }

  return {
    group,
    get near() { return near; },
    reading,
    start,
    update,
    label() {
      if (!teller || !group.visible) return null;
      return { key: "npc:tarot", name: NAME, x: teller.x, z: teller.z, dist: teller.dist, y: SEATED_LABEL_Y, style: "other" };
    },
  };
}
