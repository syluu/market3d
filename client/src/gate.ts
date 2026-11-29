import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GATE_Z } from "../../shared/config.ts";
import type { GateTheme, PublicSettings } from "../../shared/settings.ts";
import { SCROLL_RECTS, TITLE_RECT, gateTexture, rectUv } from "./gateTexture.ts";

/**
 * Cổng chào ở lối vào chợ (z = GATE_Z, phía z âm, sau chỗ xuất hiện), 4 chủ đề do admin chọn (shared/settings.ts).
 *
 * Chi phí (mỗi mục là một draw call, không tăng theo số người hay số sạp):
 *  1. khối tĩnh có màu đỉnh (cột, xà, mái, cây, quà…) gộp thành MỘT geometry, vật liệu Lambert;
 *  2. phần phát sáng tĩnh (trăng, sao, dải LED) gộp thành một geometry, MeshBasic;
 *  3. bảng tên + câu đối: một mesh, một texture canvas (gateTexture.ts);
 *  4. bóng đèn nhấp nháy: một InstancedMesh, đổi màu instance ~15 lần/giây;
 *  5–6. đồ treo đung đưa (đèn lồng, đèn ông sao, chuông): mỗi loại một InstancedMesh, đổi ma trận vài instance mỗi khung hình;
 *  7. hạt (tuyết, đom đóm, pháo hoa): một Points, chuyển động hoàn toàn trong vertex shader (CPU không làm gì).
 * Mặc định 4 draw call, Giáng sinh 6, Tết 6, Trung thu 7. Chất lượng Thấp: ẩn hạt, đèn nháy chậm hơn.
 * Đổi chủ đề/tên chỉ dựng lại cổng (dispose cổng cũ), không đụng tới chợ.
 */

type V3 = [number, number, number];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

// Khối đơn vị dùng chung khi dựng (bị gộp vào geometry của cổng, giải phóng ngay sau khi dựng).
const unit = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  cyl: (seg = 8) => new THREE.CylinderGeometry(0.5, 0.5, 1, seg),
  cone: (seg = 7) => new THREE.ConeGeometry(0.5, 1, seg),
  ico: (detail = 0) => new THREE.IcosahedronGeometry(0.5, detail),
};

/** Gom nhiều khối, mỗi khối một màu (màu đỉnh), thành một geometry → một draw call. */
class Parts {
  private list: THREE.BufferGeometry[] = [];
  /** Thêm geo (bị dispose sau khi chép) với màu, vị trí, góc xoay (Euler XYZ), tỉ lệ. */
  add(geo: THREE.BufferGeometry, color: number, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    const n = g.attributes.position.count;
    _c.setHex(color);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    _e.set(r[0], r[1], r[2]);
    g.applyMatrix4(_m.compose(_p.set(...p), _q.setFromEuler(_e), _s.set(...s)));
    this.list.push(g);
    return this;
  }
  box(color: number, p: V3, s: V3, r: V3 = [0, 0, 0]) { return this.add(unit.box(), color, p, r, s); }
  get empty() { return this.list.length === 0; }
  /** Gộp thành một geometry (null nếu rỗng). Các phần con được giải phóng. */
  build(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list)!;
    for (const x of this.list) x.dispose();
    this.list = [];
    g.computeBoundingSphere();
    return g;
  }
}

/** Ngôi sao 5 cánh dày `depth`, mặt quay theo trục z, tâm ở gốc. */
function starGeo(rOut: number, depth: number, rIn = rOut * 0.45): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? rIn : rOut;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Tam giác hai mặt (cờ đuôi nheo): đỉnh trên trái/phải ở y = 0, mũi nhọn ở dưới. */
function pennantGeo(w: number, h: number): THREE.BufferGeometry {
  const v = [-w / 2, 0, 0, w / 2, 0, 0, 0, -h, 0, w / 2, 0, 0, -w / 2, 0, 0, 0, -h, 0];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- Kích thước khung cổng ----------
/** Tâm cột (x) — mặt trong cột ở ±6.65 m, rộng hơn lối đi (±6.2 m). */
const PX = 7.3;
const PW = 1.3;
const PH = 6.8;
const BEAM_Y = 6.05, BEAM_H = 1.7, BEAM_D = 1.0;
const BEAM_W = 2 * PX + PW + 0.5;
/** Bảng tên trên xà (cả hai mặt). */
const SIGN_W = 10.4, SIGN_H = SIGN_W * (TITLE_RECT.h / TITLE_RECT.w);
/** Câu đối trên mặt cột (cả hai mặt cổng). */
const SCROLL_W = 0.86, SCROLL_H = SCROLL_W * (SCROLL_RECTS[0].h / SCROLL_RECTS[0].w), SCROLL_Y = 3.0;

interface Palette { base: number; pillar: number; trim: number; beam: number; cap: number }

interface Bulb { p: V3; c: number; s?: number }
interface SwayItem { p: V3; phase: number; amp: number; c?: number }
interface Sway { geo: THREE.BufferGeometry; items: SwayItem[]; basic?: boolean; speed?: number }
type Twinkle = "chase" | "random" | "pulse" | "flicker";

interface Design {
  solid: Parts;
  glow: Parts;
  bulbs: Bulb[];
  twinkle: Twinkle;
  sways: Sway[];
  particles: "snow" | "fireflies" | "fireworks" | null;
}

/** Cột, chân, mũ cột, xà ngang, lối lát đá từ cổng tới đầu dãy — dùng chung cho mọi chủ đề (màu theo bảng màu). */
function frame(d: Design, pal: Palette, opts: { pillar?: (x: number) => void } = {}) {
  const P = d.solid;
  // Lối lát đá: từ 8 m ngoài cổng tới mép vùng đi (z = −6), viền hai bên.
  const z0 = -8, z1 = -6 - GATE_Z;
  P.box(0xd3d8de, [0, 0.008, (z0 + z1) / 2], [10.6, 0.016, z1 - z0]);
  for (const s of [-1, 1]) P.box(0xb9c0c8, [s * 5.4, 0.012, (z0 + z1) / 2], [0.4, 0.024, z1 - z0]);
  for (const s of [-1, 1]) {
    const x = s * PX;
    P.box(pal.base, [x, 0.35, 0], [1.9, 0.7, 1.9]);
    P.box(pal.trim, [x, 0.78, 0], [1.6, 0.16, 1.6]);
    if (opts.pillar) opts.pillar(x);
    else P.box(pal.pillar, [x, (PH + 0.7) / 2, 0], [PW, PH - 0.7, PW]);
    P.box(pal.trim, [x, 1.25, 0], [PW + 0.12, 0.14, PW + 0.12]);
    P.box(pal.trim, [x, PH - 1.0, 0], [PW + 0.12, 0.14, PW + 0.12]);
    P.box(pal.cap, [x, PH + 0.17, 0], [1.62, 0.34, 1.62]);
  }
  P.box(pal.beam, [0, BEAM_Y, 0], [BEAM_W, BEAM_H, BEAM_D]);
  P.box(pal.trim, [0, BEAM_Y + BEAM_H / 2 + 0.06, 0], [BEAM_W + 0.2, 0.12, BEAM_D + 0.14]);
  P.box(pal.trim, [0, BEAM_Y - BEAM_H / 2 - 0.06, 0], [BEAM_W + 0.2, 0.12, BEAM_D + 0.14]);
}

/** Bồn cây hai bên cổng (mặc định, Trung thu). */
function planters(d: Design, pot: number, leaf: number, light: number) {
  for (const s of [-1, 1]) {
    const x = s * 9.9;
    d.solid.add(unit.cyl(8), pot, [x, 0.42, -0.2], [0, 0, 0], [1.9, 0.84, 1.9]);
    d.solid.add(unit.cyl(8), 0x5a3b26, [x, 0.86, -0.2], [0, 0, 0], [1.7, 0.06, 1.7]);
    d.solid.add(unit.ico(1), leaf, [x, 1.55, -0.2], [0.3, s, 0], [1.4, 1.3, 1.4]);
    d.solid.add(unit.ico(1), leaf, [x - s * 0.45, 2.35, -0.1], [0.2, 0, 0.4], [0.9, 0.85, 0.9]);
    d.solid.add(unit.ico(1), leaf, [x + s * 0.35, 2.15, -0.5], [0.2, 0.5, 0], [0.7, 0.7, 0.7]);
    // Cột đèn nấm nhỏ hai bên bồn
    for (const dz of [-1.6, 1.3]) {
      d.solid.add(unit.cyl(6), 0x39414d, [x + s * 0.9, 0.45, dz], [0, 0, 0], [0.16, 0.9, 0.16]);
      d.glow.add(unit.ico(1), light, [x + s * 0.9, 1.0, dz], [0, 0, 0], [0.32, 0.32, 0.32]);
    }
  }
}

/** Dây cờ đuôi nheo võng giữa hai cột, dưới xà. */
function bunting(d: Design, colors: number[], y0: number, sag: number, z: number) {
  const n = 15, span = 2 * (PX - PW / 2) - 0.2;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = -span / 2 + t * span;
    const y = y0 - sag * (1 - (2 * t - 1) ** 2);
    d.solid.add(pennantGeo(0.62, 0.78), colors[i % colors.length], [x, y, z]);
  }
  // Dây
  for (let i = 0; i < 24; i++) {
    const t0 = i / 24, t1 = (i + 1) / 24;
    const xa = -span / 2 + t0 * span, xb = -span / 2 + t1 * span;
    const ya = y0 - sag * (1 - (2 * t0 - 1) ** 2), yb = y0 - sag * (1 - (2 * t1 - 1) ** 2);
    const len = Math.hypot(xb - xa, yb - ya);
    d.solid.box(0x3a3a3a, [(xa + xb) / 2, (ya + yb) / 2, z], [len, 0.03, 0.03], [0, 0, Math.atan2(yb - ya, xb - xa)]);
  }
}

/** Dãy bóng đèn dọc mép dưới xà (cả hai mặt). */
function beamBulbs(d: Design, colors: number[], n = 19) {
  for (const z of [-BEAM_D / 2 - 0.12, BEAM_D / 2 + 0.12]) {
    for (let i = 0; i < n; i++) {
      const x = -BEAM_W / 2 + 0.5 + (i * (BEAM_W - 1)) / (n - 1);
      d.bulbs.push({ p: [x, BEAM_Y - BEAM_H / 2 - 0.2, z], c: colors[i % colors.length] });
    }
  }
}

// ---------- Mặc định: hiện đại, quanh năm ----------
function designDefault(d: Design) {
  const pal: Palette = { base: 0xe9ecef, pillar: 0x27303d, trim: 0xd9b45a, beam: 0x27303d, cap: 0xe9ecef };
  frame(d, pal);
  // Dải LED dọc 4 cạnh mỗi cột.
  for (const s of [-1, 1]) for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
    d.glow.box(0x5fe3ff, [s * PX + cx * (PW / 2 + 0.01), (PH + 1.3) / 2 - 0.4, cz * (PW / 2 + 0.01)], [0.07, PH - 2.6, 0.07]);
  }
  d.glow.box(0x5fe3ff, [0, BEAM_Y - BEAM_H / 2 - 0.13, 0], [BEAM_W - 1.6, 0.05, 0.3]);
  // Vòm cong trắng phía trên xà + vòm sáng bên trong.
  const arch = new THREE.TorusGeometry(PX, 0.2, 5, 22, Math.PI);
  d.solid.add(arch, 0xf4f6f8, [0, PH + 0.3, 0], [0, 0, 0], [1, 0.36, 1.6]);
  d.glow.add(new THREE.TorusGeometry(PX - 0.35, 0.06, 4, 22, Math.PI), 0x5fe3ff, [0, PH + 0.3, 0], [0, 0, 0], [1, 0.33, 1]);
  // Huy hiệu tròn giữa vòm
  d.solid.add(unit.cyl(16), 0xd9b45a, [0, PH + 1.55, 0], [Math.PI / 2, 0, 0], [1.7, 0.3, 1.7]);
  d.solid.add(unit.cyl(16), 0x27303d, [0, PH + 1.55, 0], [Math.PI / 2, 0, 0], [1.42, 0.36, 1.42]);
  d.glow.add(starGeo(0.45, 0.4), 0xffe08a, [0, PH + 1.55, 0]);
  // Cờ trên đỉnh cột
  for (const s of [-1, 1]) {
    d.solid.add(unit.cyl(6), 0xcfd5db, [s * PX, PH + 1.15, 0], [0, 0, 0], [0.07, 1.6, 0.07]);
    d.solid.box(s < 0 ? 0xf0735a : 0x3fb57b, [s * PX + s * 0.42, PH + 1.65, 0], [0.8, 0.5, 0.03]);
  }
  bunting(d, [0xf0735a, 0x4f8fe8, 0x3fb57b, 0xf2b33d, 0x2fb5c2, 0xe85d9a], BEAM_Y - BEAM_H / 2 - 0.25, 0.75, 0);
  planters(d, 0xdfe3e8, 0x4caf6a, 0xfff1c9);
  // Bóng đèn chạy dọc vòm
  const n = 23;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * Math.PI;
    d.bulbs.push({ p: [Math.cos(a) * (PX + 0.05), PH + 0.3 + Math.sin(a) * PX * 0.36 + 0.24, 0], c: 0xfff1c9 });
  }
  d.twinkle = "chase";
}

// ---------- Giáng sinh ----------
function pine(d: Design, x: number, z: number, h: number, ornaments: number[]) {
  const P = d.solid;
  P.add(unit.cyl(6), 0x6b4423, [x, h * 0.08, z], [0, 0, 0], [0.32, h * 0.16, 0.32]);
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = h * (0.34 - t * 0.2), th = h * 0.36, y = h * (0.14 + t * 0.2) + th / 2;
    P.add(unit.cone(8), i % 2 ? 0x1f6b45 : 0x24774d, [x, y, z], [0, i * 0.4, 0], [r * 2, th, r * 2]);
    // tuyết đọng trên tầng
    P.add(unit.cone(8), 0xf5f8fb, [x, y + th * 0.33, z], [0, i * 0.4, 0], [r * 0.9, th * 0.34, r * 0.9]);
    // quả châu quanh mép tầng
    const k = 5 + (tiers - i);
    for (let j = 0; j < k; j++) {
      const a = (j / k) * Math.PI * 2 + i;
      d.bulbs.push({ p: [x + Math.cos(a) * r * 0.82, y - th * 0.32, z + Math.sin(a) * r * 0.82], c: ornaments[(i + j) % ornaments.length], s: 1.15 });
    }
  }
  // đỉnh tầng trên cùng: tâm h·(0.14 + 0.75·0.2) + th/2, cộng nửa chiều cao tầng
  d.glow.add(starGeo(0.42, 0.14), 0xffd34d, [x, h * (0.14 + 0.15) + h * 0.36 + 0.25, z]);
}

function gift(d: Design, x: number, z: number, w: number, h: number, c: number, ribbon: number, rot: number) {
  d.solid.box(c, [x, h / 2, z], [w, h, w], [0, rot, 0]);
  d.solid.box(ribbon, [x, h / 2, z], [w + 0.02, h + 0.02, 0.1], [0, rot, 0]);
  d.solid.box(ribbon, [x, h / 2, z], [0.1, h + 0.02, w + 0.02], [0, rot, 0]);
  d.solid.box(ribbon, [x, h + 0.08, z], [0.3, 0.16, 0.06], [0, rot + 0.6, 0.5]);
  d.solid.box(ribbon, [x, h + 0.08, z], [0.3, 0.16, 0.06], [0, rot - 0.6, -0.5]);
}

function designChristmas(d: Design) {
  const pal: Palette = { base: 0xf3f6f9, pillar: 0xffffff, trim: 0xf2c14e, beam: 0x1d5e3c, cap: 0xf3f6f9 };
  frame(d, pal, {
    // Cột kẹo gậy: khoanh trụ đỏ/trắng nghiêng xen kẽ như sọc xoắn (bán kính nhỏ hơn mặt câu đối nên không che chữ).
    pillar: (x) => {
      const n = 14, h = (PH - 0.7) / n;
      d.solid.add(unit.cyl(10), 0xfafafa, [x, (PH + 0.7) / 2, 0], [0, 0, 0], [1.16, PH - 0.7, 1.16]);
      for (let i = 0; i < n; i += 2) d.solid.add(unit.cyl(10), 0xd62828, [x, 0.7 + h * (i + 0.5), 0], [0.22, 0, 0.22], [1.2, h, 1.2]);
      // tấm nền xanh sau câu đối
      for (const z of [-1, 1]) d.solid.box(0x1e6b45, [x, SCROLL_Y, z * 0.6], [SCROLL_W + 0.16, SCROLL_H + 0.16, 0.1]);
    },
  });
  // Tuyết đọng trên xà và mũ cột
  d.solid.box(0xffffff, [0, BEAM_Y + BEAM_H / 2 + 0.22, 0], [BEAM_W + 0.1, 0.24, BEAM_D + 0.3]);
  for (let i = 0; i < 9; i++) d.solid.add(unit.ico(0), 0xffffff, [-7.5 + i * 1.9, BEAM_Y + BEAM_H / 2 + 0.36, (i % 3 - 1) * 0.2], [i, i * 2, 0], [0.9, 0.42, 0.8]);
  for (const s of [-1, 1]) {
    d.solid.add(unit.ico(1), 0xffffff, [s * PX, PH + 0.45, 0], [0, s, 0], [1.6, 0.5, 1.6]);
  }
  // Vòng nguyệt quế xanh dọc mép dưới xà, nơ đỏ cách quãng.
  for (const z of [-BEAM_D / 2 - 0.1, BEAM_D / 2 + 0.1]) {
    for (let i = 0; i < 30; i++) {
      const x = -BEAM_W / 2 + 0.3 + i * ((BEAM_W - 0.6) / 29);
      const y = BEAM_Y - BEAM_H / 2 - 0.05 - Math.sin(((i % 6) / 6) * Math.PI) * 0.35;
      d.solid.add(unit.ico(0), i % 2 ? 0x1f6b45 : 0x2b8a57, [x, y, z], [i, i * 0.7, 0], [0.5, 0.42, 0.42]);
      if (i % 6 === 0) {
        d.solid.box(0xd62828, [x, y - 0.05, z * 1.06], [0.36, 0.2, 0.06], [0, 0, 0.5]);
        d.solid.box(0xd62828, [x, y - 0.05, z * 1.06], [0.36, 0.2, 0.06], [0, 0, -0.5]);
      }
    }
  }
  // Ngôi sao vàng trên đỉnh xà
  d.solid.box(0xf2c14e, [0, BEAM_Y + BEAM_H / 2 + 0.6, 0], [0.18, 0.7, 0.18]);
  d.glow.add(starGeo(1.05, 0.3), 0xffd34d, [0, BEAM_Y + BEAM_H / 2 + 1.75, 0]);
  // Cây thông hai bên
  const orn = [0xff3b3b, 0xffd34d, 0x4fa3ff, 0xf5f5f5, 0xff6ad5];
  for (const s of [-1, 1]) {
    pine(d, s * 10.6, -0.4, 7.6, orn);
    pine(d, s * 13.4, 0.6, 5.0, orn);
    pine(d, s * 12.6, -1.9, 3.4, orn);
  }
  // Hộp quà quanh chân cột và gốc cây
  const G: [number, number, number, number, number, number][] = [
    [-8.75, -1.1, 0.8, 0.7, 0xd62828, 0xf2c14e], [-9.0, 1.15, 0.6, 0.5, 0x2b8a57, 0xffffff], [-8.4, 1.5, 0.45, 0.4, 0x4f8fe8, 0xf2c14e],
    [8.75, -1.1, 0.7, 0.8, 0x2b8a57, 0xd62828], [9.0, 1.15, 0.65, 0.5, 0xf2c14e, 0xd62828], [8.35, 1.55, 0.5, 0.42, 0x9b6ee8, 0xffffff],
    [-11.6, 1.2, 0.7, 0.55, 0xf2c14e, 0xd62828], [11.7, 1.3, 0.75, 0.6, 0xd62828, 0xffffff],
  ];
  G.forEach(([x, z, w, h, c, r], i) => gift(d, x, z, w, h, c, r, i * 0.5));
  // Tuyết phủ mặt đất quanh chân cổng
  for (const [x, z, r] of [[-PX - 0.6, 0, 2.2], [PX + 0.6, 0, 2.2], [-11.8, -0.4, 3.0], [11.8, -0.4, 3.0], [-13.6, 1.4, 1.8], [13.6, 1.4, 1.8]] as const) {
    d.solid.add(unit.cyl(10), 0xffffff, [x, 0.03, z], [0, 0, 0], [r * 2, 0.06, r * 1.6]);
  }
  // Đèn đỏ – xanh dọc xà
  beamBulbs(d, [0xff3b3b, 0x3bff7a, 0xffd34d], 21);
  // Chuông vàng treo dưới xà (đung đưa)
  const bell = new Parts();
  bell.box(0x8a1c1c, [0, -0.25, 0], [0.03, 0.5, 0.03]);
  bell.add(new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0), new THREE.Vector2(0.12, -0.02), new THREE.Vector2(0.2, -0.2), new THREE.Vector2(0.26, -0.48),
    new THREE.Vector2(0.36, -0.62), new THREE.Vector2(0.0, -0.62),
  ], 8), 0xf2c14e, [0, -0.5, 0]);
  bell.add(unit.ico(0), 0xb8860b, [0, -1.15, 0], [0, 0, 0], [0.16, 0.16, 0.16]);
  bell.box(0xd62828, [0, -0.52, 0.2], [0.34, 0.18, 0.05], [0, 0, 0.5]);
  bell.box(0xd62828, [0, -0.52, 0.2], [0.34, 0.18, 0.05], [0, 0, -0.5]);
  const by = BEAM_Y - BEAM_H / 2 - 0.12;
  d.sways.push({ geo: bell.build()!, speed: 1.3, items: [-4.6, -2.3, 0, 2.3, 4.6].map((x, i) => ({ p: [x, by, 0] as V3, phase: i * 1.3, amp: 0.12 })) });
  d.twinkle = "random";
  d.particles = "snow";
}

// ---------- Năm mới / Tết ----------
function blossomTree(d: Design, x: number, z: number, petal: number, petal2: number, seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  // Chậu sứ xanh trắng
  d.solid.add(unit.cyl(10), 0x2c5d9e, [x, 0.5, z], [0, 0, 0], [1.7, 1.0, 1.7]);
  d.solid.add(unit.cyl(10), 0xf2f2f2, [x, 0.5, z], [0, 0, 0], [1.74, 0.3, 1.74]);
  d.solid.add(unit.cyl(10), 0xe8b13a, [x, 1.02, z], [0, 0, 0], [1.85, 0.08, 1.85]);
  // Thân và cành: 6 cành chính, mỗi cành 2 nhánh con; hoa bám dọc cành (không phải quả cầu quanh đầu cành).
  const trunk = 0x5b3a29;
  d.solid.add(unit.cyl(6), trunk, [x, 1.75, z], [0, 0, 0.1], [0.28, 1.5, 0.28]);
  const segs: [V3, V3][] = [];
  const limb = (from: V3, a: number, tilt: number, len: number, w: number) => {
    const dir: V3 = [Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)];
    const to: V3 = [from[0] + dir[0] * len, from[1] + dir[1] * len, from[2] + dir[2] * len];
    // Cylinder dọc trục y → xoay về hướng dir.
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir));
    const e = new THREE.Euler().setFromQuaternion(q);
    d.solid.add(unit.cyl(5), trunk, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], [e.x, e.y, e.z], [w, len, w]);
    segs.push([from, to]);
    return to;
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rnd() * 0.6;
    const tilt = 0.55 + rnd() * 0.45;
    const end = limb([x, 2.35 + i * 0.1, z], a, tilt, 1.0 + rnd() * 0.5, 0.12);
    limb(end, a + 0.7, tilt + 0.25, 0.6 + rnd() * 0.4, 0.07);
    limb(end, a - 0.6, tilt - 0.3, 0.7 + rnd() * 0.4, 0.07);
  }
  for (let i = 0; i < 170; i++) {
    const [p0, p1] = segs[i % segs.length];
    const t = 0.25 + rnd() * 0.85, j = 0.22;
    const p: V3 = [p0[0] + (p1[0] - p0[0]) * t + (rnd() - 0.5) * j * 2, p0[1] + (p1[1] - p0[1]) * t + (rnd() - 0.5) * j * 2,
      p0[2] + (p1[2] - p0[2]) * t + (rnd() - 0.5) * j * 2];
    const sz = 0.17 + rnd() * 0.13;
    d.solid.add(new THREE.OctahedronGeometry(0.55), i % 5 ? petal : petal2, p, [rnd(), rnd(), rnd()], [sz, sz * 0.8, sz]);
  }
  // Bao lì xì treo ở đầu cành
  for (let i = 0; i < 6; i++) {
    const t = segs[i * 3 + 1][1];
    d.solid.box(0xd4141f, [t[0], t[1] - 0.3, t[2]], [0.16, 0.24, 0.03], [0, rnd() * 3, 0]);
    d.solid.box(0xf5c542, [t[0], t[1] - 0.27, t[2]], [0.17, 0.05, 0.035], [0, 0, 0]);
  }
}

function designTet(d: Design) {
  const pal: Palette = { base: 0x6d6560, pillar: 0x9e0f19, trim: 0xe8b13a, beam: 0xa3101b, cap: 0xe8b13a };
  frame(d, pal);
  // Mái ngói hai mái trên xà, đầu đao cong vút ở 4 góc, bờ nóc có "lưỡng long chầu nguyệt" cách điệu.
  const roofY = BEAM_Y + BEAM_H / 2 + 0.12, tile = 0x8e2f1f, tileDark = 0x6e2216, gold = 0xe8b13a;
  for (const s of [-1, 1]) {
    d.solid.box(tile, [0, roofY + 0.42, s * 0.68], [BEAM_W + 1.6, 0.22, 1.6], [s * 0.5, 0, 0]);
    // gờ ngói
    for (let i = 0; i < 18; i++) d.solid.box(tileDark, [-BEAM_W / 2 - 0.5 + i * ((BEAM_W + 1) / 17), roofY + 0.53, s * 0.68], [0.12, 0.1, 1.6], [s * 0.5, 0, 0]);
    // đầu đao
    for (const sx of [-1, 1]) {
      d.solid.add(unit.cone(5), gold, [sx * (BEAM_W / 2 + 1.05), roofY + 0.45, s * 1.35], [s * 0.6, 0, -sx * 0.9], [0.24, 0.9, 0.24]);
    }
  }
  d.solid.box(gold, [0, roofY + 0.86, 0], [BEAM_W + 1.0, 0.24, 0.32]);
  for (const sx of [-1, 1]) {
    // Rồng cách điệu: vòng cung vàng cuộn về giữa.
    d.solid.add(new THREE.TorusGeometry(0.55, 0.1, 4, 10, Math.PI * 1.3), gold, [sx * 1.7, roofY + 1.45, 0], [0, 0, sx > 0 ? 0.4 : Math.PI - 0.4 - Math.PI * 0.3]);
    d.solid.add(unit.cone(5), gold, [sx * 2.3, roofY + 1.2, 0], [0, 0, sx * 0.9], [0.2, 0.5, 0.2]);
    d.solid.add(unit.cone(5), gold, [sx * (BEAM_W / 2 + 0.4), roofY + 1.15, 0], [0, 0, -sx * 0.5], [0.3, 0.7, 0.3]);
  }
  d.glow.add(unit.ico(1), 0xffcf4a, [0, roofY + 1.5, 0], [0, 0, 0], [0.62, 0.62, 0.62]);
  d.glow.add(unit.cone(6), 0xff7a2a, [0, roofY + 2.0, 0], [0, 0, 0], [0.32, 0.5, 0.32]);
  // Thảm đỏ qua cổng
  d.solid.box(0xb3121b, [0, 0.03, 0], [3.6, 0.03, 12]);
  d.solid.box(0xe8b13a, [-1.85, 0.035, 0], [0.12, 0.03, 12]);
  d.solid.box(0xe8b13a, [1.85, 0.035, 0], [0.12, 0.03, 12]);
  // Mai vàng (trái) và đào hồng (phải) trong chậu
  blossomTree(d, -10.3, -0.3, 0xffd23f, 0xffb300, 7);
  blossomTree(d, 10.3, -0.3, 0xff8fb1, 0xffc1d6, 13);
  // Đèn lồng đỏ treo dưới xà (đung đưa)
  const lantern = new Parts();
  lantern.box(0x3a2a20, [0, -0.25, 0], [0.03, 0.5, 0.03]);
  lantern.add(unit.cyl(8), 0xe8b13a, [0, -0.55, 0], [0, 0, 0], [0.36, 0.12, 0.36]);
  lantern.add(unit.ico(1), 0xd4141f, [0, -0.98, 0], [0, 0, 0], [0.82, 0.72, 0.82]);
  for (let i = 0; i < 4; i++) lantern.box(0xa00d17, [0, -0.98, 0], [0.04, 0.7, 0.84], [0, (i * Math.PI) / 4, 0]);
  lantern.add(unit.cyl(8), 0xe8b13a, [0, -1.4, 0], [0, 0, 0], [0.32, 0.1, 0.32]);
  lantern.add(unit.cone(6), 0xd4141f, [0, -1.72, 0], [Math.PI, 0, 0], [0.16, 0.5, 0.16]);
  const ly = BEAM_Y - BEAM_H / 2 - 0.12;
  d.sways.push({
    geo: lantern.build()!, speed: 1.0,
    items: [-5.2, -2.6, 0, 2.6, 5.2].map((x, i) => ({ p: [x, ly + (i % 2 ? 0.25 : 0), 0] as V3, phase: i * 1.7, amp: 0.09 })),
  });
  beamBulbs(d, [0xffd34d, 0xff5040], 19);
  d.twinkle = "pulse";
  d.particles = "fireworks";
}

// ---------- Trung thu ----------
function designMidAutumn(d: Design) {
  const pal: Palette = { base: 0x4b4390, pillar: 0x2d2a6e, trim: 0xf2c14e, beam: 0x2d2a6e, cap: 0xf2c14e };
  frame(d, pal);
  // Trăng tròn mọc sau xà, quầng sáng, vài vết trăng; mây cách điệu hai bên.
  const my = BEAM_Y + BEAM_H / 2 + 1.0, mr = 1.95;
  d.glow.add(unit.cyl(28), 0xfff0b3, [0, my, 0], [Math.PI / 2, 0, 0], [mr * 2, 0.16, mr * 2]);
  for (const [x, y, r] of [[-0.6, 0.5, 0.42], [0.55, -0.35, 0.3], [0.2, 0.75, 0.2], [-0.35, -0.7, 0.24]] as const) {
    d.glow.add(unit.cyl(10), 0xf0d98a, [x, my + y, 0], [Math.PI / 2, 0, 0], [r * 2, 0.2, r * 2]);
  }
  d.glow.add(new THREE.TorusGeometry(mr + 0.28, 0.05, 4, 32), 0xfff6cf, [0, my, 0]);
  for (const sx of [-1, 1]) {
    for (const [dx, dy, r] of [[2.4, -0.7, 0.62], [3.1, -0.85, 0.5], [1.85, -0.95, 0.45], [2.8, -0.45, 0.42]] as const) {
      d.solid.add(unit.ico(1), 0xe9e4ff, [sx * dx, my + dy, 0.1], [0, 0, 0], [r * 2.2, r * 1.3, r * 1.2]);
    }
  }
  // Thỏ ngọc ngồi trên xà
  const rx = 3.9, ry = BEAM_Y + BEAM_H / 2 + 0.12;
  d.solid.add(unit.ico(1), 0xfafafa, [rx, ry + 0.38, 0], [0, 0, 0], [0.7, 0.72, 0.62]);
  d.solid.add(unit.ico(1), 0xfafafa, [rx - 0.12, ry + 0.9, 0], [0, 0, 0], [0.5, 0.46, 0.46]);
  for (const ez of [-0.09, 0.09]) {
    d.solid.add(unit.ico(0), 0xfafafa, [rx - 0.1, ry + 1.32, ez], [0, 0, 0.15], [0.14, 0.55, 0.12]);
    d.solid.add(unit.ico(0), 0xffb3c7, [rx - 0.13, ry + 1.32, ez * 1.25], [0, 0, 0.15], [0.07, 0.38, 0.06]);
  }
  d.solid.add(unit.ico(0), 0xffffff, [rx + 0.38, ry + 0.25, 0], [0, 0, 0], [0.22, 0.22, 0.22]);
  for (const ez of [-1, 1]) d.solid.add(unit.ico(0), 0x222222, [rx - 0.32, ry + 0.95, ez * 0.13], [0, 0, 0], [0.06, 0.06, 0.06]);
  // Tay treo đèn chìa ra hai bên cột
  for (const s of [-1, 1]) d.solid.box(0xf2c14e, [s * (PX + 1.25), 5.2, 0], [1.3, 0.1, 0.1]);
  planters(d, 0x4b4390, 0x3f9d63, 0xffd27a);
  // Đèn ông sao (đung đưa), màu theo instance
  const star = new Parts();
  star.box(0x333333, [0, -0.3, 0], [0.025, 0.6, 0.025]);
  star.add(starGeo(0.6, 0.2), 0xffffff, [0, -1.15, 0]);
  star.add(unit.cone(5), 0xffffff, [-0.22, -1.95, 0], [Math.PI, 0, 0.15], [0.1, 0.55, 0.1]);
  star.add(unit.cone(5), 0xffffff, [0.22, -1.95, 0], [Math.PI, 0, -0.15], [0.1, 0.55, 0.1]);
  const sy = BEAM_Y - BEAM_H / 2 - 0.12;
  const starColors = [0xff4d4d, 0xffd23f, 0xff7ab8, 0xff9a3c, 0xff4d4d];
  d.sways.push({
    geo: star.build()!, basic: true, speed: 0.9,
    items: [-4.4, -2.2, 0, 2.2, 4.4].map((x, i) => ({ p: [x, sy + (i % 2 ? 0.3 : 0), 0] as V3, phase: i * 1.1, amp: 0.13, c: starColors[i] })),
  });
  // Đèn lồng tròn nhiều màu (đung đưa)
  const lamp = new Parts();
  lamp.box(0x333333, [0, -0.2, 0], [0.025, 0.4, 0.025]);
  lamp.add(unit.cyl(8), 0xf2c14e, [0, -0.45, 0], [0, 0, 0], [0.32, 0.1, 0.32]);
  lamp.add(unit.ico(1), 0xffffff, [0, -0.85, 0], [0, 0, 0], [0.7, 0.75, 0.7]);
  lamp.add(unit.cyl(8), 0xf2c14e, [0, -1.24, 0], [0, 0, 0], [0.28, 0.08, 0.28]);
  lamp.add(unit.cone(6), 0xffffff, [0, -1.5, 0], [Math.PI, 0, 0], [0.12, 0.4, 0.12]);
  d.sways.push({
    geo: lamp.build()!, basic: true, speed: 1.1,
    items: [
      { p: [-(PX + 1.75), 5.15, 0], phase: 0.3, amp: 0.1, c: 0xff6b3d },
      { p: [PX + 1.75, 5.15, 0], phase: 2.1, amp: 0.1, c: 0x52c7ff },
      { p: [-6.0, sy, 0], phase: 1.2, amp: 0.08, c: 0x8cff7a },
      { p: [6.0, sy, 0], phase: 2.9, amp: 0.08, c: 0xff7ab8 },
    ],
  });
  beamBulbs(d, [0xffe08a, 0xffb347], 19);
  d.twinkle = "flicker";
  d.particles = "fireflies";
}

const DESIGNS: Record<GateTheme, (d: Design) => void> = {
  default: designDefault, christmas: designChristmas, tet: designTet, midautumn: designMidAutumn,
};

// ---------- Bảng tên + câu đối (1 mesh) ----------
function signGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const quad = (w: number, h: number, uv: ReturnType<typeof rectUv>, x: number, y: number, z: number, faceOut: boolean) => {
    const g = new THREE.PlaneGeometry(w, h);
    const a = g.attributes.uv as THREE.BufferAttribute;
    a.setXY(0, uv.u0, uv.v1); a.setXY(1, uv.u1, uv.v1); a.setXY(2, uv.u0, uv.v0); a.setXY(3, uv.u1, uv.v0);
    if (faceOut) g.rotateY(Math.PI); // mặt quay ra ngoài cổng (−z)
    g.translate(x, y, z);
    parts.push(g);
  };
  const title = rectUv(TITLE_RECT);
  const zf = BEAM_D / 2 + 0.03;
  quad(SIGN_W, SIGN_H, title, 0, BEAM_Y, zf, false); // nhìn từ trong chợ
  quad(SIGN_W, SIGN_H, title, 0, BEAM_Y, -zf, true); // nhìn từ ngoài vào
  const [a, b] = SCROLL_RECTS.map(rectUv);
  const zs = PW / 2 + 0.02;
  // Câu đối A luôn ở bên trái người nhìn: trong chợ nhìn ra (−z) thì trái là x âm; ngoài nhìn vào (+z) thì trái là x dương.
  quad(SCROLL_W, SCROLL_H, a, -PX, SCROLL_Y, zs, false);
  quad(SCROLL_W, SCROLL_H, b, PX, SCROLL_Y, zs, false);
  quad(SCROLL_W, SCROLL_H, a, PX, SCROLL_Y, -zs, true);
  quad(SCROLL_W, SCROLL_H, b, -PX, SCROLL_Y, -zs, true);
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

// ---------- Hạt: tuyết / đom đóm (shader), pháo hoa (shader) ----------
const DRIFT_VS = /* glsl */ `
  uniform float uTime, uSpeed, uHeight, uSize, uPx;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float sp = uSpeed * (0.6 + aSeed * 0.8);
    p.y = mod(position.y + uTime * sp, uHeight);
    p.x += sin(uTime * (0.5 + aSeed) + aSeed * 40.0) * 0.6;
    p.z += cos(uTime * (0.4 + aSeed * 0.7) + aSeed * 17.0) * 0.6;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(uSize * (0.7 + aSeed * 0.6) * uPx / -mv.z, 9.0 * uPx / 800.0);
    // mờ dần ở đỉnh và chân cột hạt; đom đóm còn nhấp nháy
    float edge = smoothstep(0.0, 1.5, p.y) * (1.0 - smoothstep(uHeight - 2.0, uHeight, p.y));
    vAlpha = edge;
  }`;
const DRIFT_FS = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTwinkle, uTime;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.15, d) * vAlpha;
    gl_FragColor = vec4(uColor, a);
  }`;

const FW_VS = /* glsl */ `
  uniform float uTime, uPx;
  attribute vec3 aDir;
  attribute vec3 aColor;
  attribute float aBurst;
  varying vec3 vColor;
  varying float vAlpha;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    float period = 3.4;
    float t = uTime + aBurst * 0.71;
    float cycle = floor(t / period);
    float age = t - cycle * period;
    float life = 1.9;
    float seed = cycle * 7.13 + aBurst * 3.7;
    vec3 center = vec3((hash(seed) - 0.5) * 20.0, 9.0 + hash(seed + 1.0) * 3.0, -2.0 - hash(seed + 2.0) * 5.0);
    float r = 2.6 + hash(seed + 3.0) * 1.6;
    vec3 p = center + aDir * r * (1.0 - exp(-age * 2.6)) + vec3(0.0, -0.9 * age * age, 0.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float alive = step(age, life);
    vAlpha = alive * (1.0 - age / life);
    vColor = aColor;
    gl_PointSize = alive * min(0.6 * uPx / -mv.z * (1.2 - age / life * 0.6), 11.0 * uPx / 800.0);
  }`;
const FW_FS = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5 || vAlpha <= 0.0) discard;
    gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.1, d));
  }`;

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

/** Points cập nhật uPx (đổi cỡ hạt theo chiều cao khung vẽ và góc nhìn camera) ngay trước khi vẽ. */
function attachPx(points: THREE.Points, mat: THREE.ShaderMaterial) {
  points.onBeforeRender = (renderer, _scene, camera) => {
    const cam = camera as THREE.PerspectiveCamera;
    mat.uniforms.uPx.value = renderer.getContext().drawingBufferHeight / (2 * Math.tan(((cam.fov ?? 55) * Math.PI) / 360));
  };
}

function driftParticles(kind: "snow" | "fireflies"): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const snow = kind === "snow";
  const n = snow ? 1100 : 260;
  const H = snow ? 14 : 9;
  const r = rng(snow ? 5 : 9);
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Tuyết rơi quanh cổng (rộng 34 m, sâu 18 m); đom đóm bay lên gần cổng.
    pos[i * 3] = (r() - 0.5) * (snow ? 34 : 24);
    pos[i * 3 + 1] = r() * H;
    pos[i * 3 + 2] = (r() - 0.5) * (snow ? 18 : 8);
    seed[i] = r();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, H / 2, 0), 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: DRIFT_VS, fragmentShader: DRIFT_FS, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uSpeed: { value: snow ? -1.1 : 0.45 }, uHeight: { value: H }, uSize: { value: snow ? 0.13 : 0.16 },
      uPx: { value: 600 }, uColor: { value: new THREE.Color(snow ? 0xffffff : 0xffd36b) }, uTwinkle: { value: snow ? 0 : 1 },
    },
  });
  const points = new THREE.Points(g, mat);
  attachPx(points, mat);
  return { points, mat };
}

function fireworks(): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const bursts = 5, per = 70, n = bursts * per;
  const r = rng(21);
  const dir = new Float32Array(n * 3), col = new Float32Array(n * 3), burst = new Float32Array(n), pos = new Float32Array(n * 3);
  const palette = [0xffb300, 0xff2a2a, 0xff3fa4, 0x1fd67a, 0x3f8cff];
  for (let b = 0; b < bursts; b++) {
    _c.setHex(palette[b % palette.length]);
    for (let k = 0; k < per; k++) {
      const i = b * per + k;
      // Hướng đều trên mặt cầu (Fibonacci) + nhiễu nhẹ.
      const y = 1 - (2 * (k + 0.5)) / per, rr = Math.sqrt(1 - y * y), a = k * 2.39996 + r() * 0.2;
      dir[i * 3] = Math.cos(a) * rr; dir[i * 3 + 1] = y; dir[i * 3 + 2] = Math.sin(a) * rr;
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
      burst[i] = b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aBurst", new THREE.BufferAttribute(burst, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10.5, -4.5), 16);
  const mat = new THREE.ShaderMaterial({
    vertexShader: FW_VS, fragmentShader: FW_FS, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 600 } },
  });
  const points = new THREE.Points(g, mat);
  attachPx(points, mat);
  return { points, mat };
}

// ---------- Cổng ----------
export interface Gate {
  group: THREE.Group;
  /** Gọi mỗi khung hình với thời gian (giây). */
  update(t: number): void;
  setQuality(q: "high" | "low"): void;
  dispose(): void;
  readonly theme: GateTheme;
  readonly title: string;
  /** Số mesh của cổng (= số draw call khi cả cổng trong khung hình, chất lượng Cao), số tam giác, số hạt. */
  readonly stats: { meshes: number; triangles: number; particles: number };
}

export function buildGate(settings: PublicSettings, quality: "high" | "low"): Gate {
  const theme = settings.gateTheme, title = settings.gateTitle;
  const d: Design = { solid: new Parts(), glow: new Parts(), bulbs: [], twinkle: "chase", sways: [], particles: null };
  DESIGNS[theme](d);

  const group = new THREE.Group();
  group.name = "gate";
  group.position.set(0, 0, GATE_Z);
  const solidGeo = d.solid.build();
  if (solidGeo) group.add(new THREE.Mesh(solidGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  const glowGeo = d.glow.build();
  if (glowGeo) group.add(new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ vertexColors: true })));
  group.add(new THREE.Mesh(signGeometry(), new THREE.MeshBasicMaterial({ map: gateTexture(theme, title) })));

  // Bóng đèn
  let bulbs: THREE.InstancedMesh | null = null;
  const bulbBase: THREE.Color[] = [];
  if (d.bulbs.length) {
    bulbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.14, 0), new THREE.MeshBasicMaterial(), d.bulbs.length);
    d.bulbs.forEach((b, i) => {
      const s = b.s ?? 1;
      bulbs!.setMatrixAt(i, _m.compose(_p.set(...b.p), _q.identity(), _s.set(s, s, s)));
      const c = new THREE.Color(b.c);
      bulbBase.push(c);
      bulbs!.setColorAt(i, c);
    });
    bulbs.computeBoundingSphere();
    group.add(bulbs);
  }

  // Đồ treo đung đưa
  const sways: { mesh: THREE.InstancedMesh; def: Sway }[] = [];
  for (const def of d.sways) {
    const mat = def.basic ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const mesh = new THREE.InstancedMesh(def.geo, mat, def.items.length);
    def.items.forEach((it, i) => mesh.setColorAt(i, _c.setHex(it.c ?? 0xffffff)));
    sways.push({ mesh, def });
    group.add(mesh);
  }
  const placeSways = (t: number) => {
    for (const { mesh, def } of sways) {
      const w = def.speed ?? 1;
      def.items.forEach((it, i) => {
        _e.set(Math.sin(t * w * 0.8 + it.phase * 1.7) * it.amp * 0.5, 0, Math.sin(t * w + it.phase) * it.amp);
        mesh.setMatrixAt(i, _m.compose(_p.set(...it.p), _q.setFromEuler(_e), _s.set(1, 1, 1)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  placeSways(0);
  for (const { mesh } of sways) mesh.computeBoundingSphere();

  // Hạt
  let particles: { points: THREE.Points; mat: THREE.ShaderMaterial } | null = null;
  if (d.particles === "fireworks") particles = fireworks();
  else if (d.particles) particles = driftParticles(d.particles);
  if (particles) group.add(particles.points);

  let q = quality;
  let lastTwinkle = -1;
  const twinkle = (t: number) => {
    if (!bulbs) return;
    const n = bulbBase.length;
    for (let i = 0; i < n; i++) {
      let k: number;
      switch (d.twinkle) {
        case "chase": k = 0.55 + 0.45 * Math.max(0, Math.sin(t * 3 - i * 0.55)); break;
        case "random": k = Math.sin(t * (1.3 + (i % 7) * 0.37) + i * 2.1) > 0.1 ? 1 : 0.5; break;
        case "pulse": k = 0.75 + 0.25 * Math.sin(t * 2.2 + (i % 2) * Math.PI); break;
        default: k = 0.75 + 0.25 * Math.sin(t * 5.3 + i * 1.9) * Math.sin(t * 2.1 + i);
      }
      bulbs.setColorAt(i, _c.copy(bulbBase[i]).multiplyScalar(k));
    }
    bulbs.instanceColor!.needsUpdate = true;
  };

  const setQuality = (next: "high" | "low") => {
    q = next;
    if (particles) particles.points.visible = q === "high";
  };
  setQuality(quality);

  let triangles = 0, particleCount = 0;
  for (const o of group.children) {
    const g = (o as THREE.Mesh).geometry;
    if ((o as THREE.Points).isPoints) { particleCount += g.attributes.position.count; continue; }
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    triangles += n * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1);
  }
  const stats = { meshes: group.children.length, triangles: Math.round(triangles), particles: particleCount };

  return {
    group, theme, title, stats,
    update(t: number) {
      // Đèn nháy ~15 lần/giây (Thấp: ~5 lần/giây); đồ treo mỗi khung hình (vài instance); hạt chỉ đổi uniform.
      const step = q === "high" ? 1 / 15 : 1 / 5;
      if (t - lastTwinkle >= step) { lastTwinkle = t; twinkle(t); }
      placeSways(t);
      if (particles) particles.mat.uniforms.uTime.value = t;
    },
    setQuality,
    dispose() {
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) { (mat as THREE.MeshBasicMaterial).map?.dispose(); mat.dispose(); }
      });
    },
  };
}
