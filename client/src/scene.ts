import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { AWNING_COLORS, STALL_SPACING, STREET_HALF_WIDTH } from "../../shared/config.ts";
import { slotPosition, type Catalog, type CatalogStall } from "../../shared/catalog.ts";

/**
 * Dựng khu chợ low‑poly với số draw call tối thiểu:
 *  - Vật thể lặp lại (cột, quầy, mái, cây, đèn…) → InstancedMesh, mỗi loại 1 draw call.
 *  - Biển tên 24 sạp → 1 texture atlas + 1 geometry gộp = 1 draw call.
 *  - Không bóng đổ realtime; ánh sáng hemisphere + directional, vật liệu Lambert (rẻ).
 */

const WOOD = 0xb98a5a;
const WOOD_LIGHT = 0xdcc7a6;

type Xf = { p: [number, number, number]; r?: [number, number, number]; s?: [number, number, number]; c?: number };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, list: Xf[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => {
    _e.set(...(t.r ?? [0, 0, 0]));
    _q.setFromEuler(_e);
    _m.compose(_v.set(...t.p), _q, _s.set(...(t.s ?? [1, 1, 1])));
    mesh.setMatrixAt(i, _m);
    if (t.c !== undefined) mesh.setColorAt(i, _c.setHex(t.c));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

const lambert = (color: number, flat = true) => new THREE.MeshLambertMaterial({ color, flatShading: flat });

/** Hệ số ngẫu nhiên cố định theo seed để mọi client thấy cùng một khu chợ. */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** Một ô trong chợ: có sạp (stall) hoặc trống ("Cho thuê"). */
export interface SlotView {
  slot: number;
  code: string;
  x: number;
  z: number;
  side: -1 | 1;
  name: string;
  /** Màu mái (hex) */
  awning: number;
  stall: CatalogStall | null;
}

const VACANT_AWNING = 0xc9ccd1;

export function slotViews(catalog: Catalog): SlotView[] {
  const bySlot = new Map(catalog.stalls.map((s) => [s.slot, s]));
  const out: SlotView[] = [];
  for (let slot = 0; slot < catalog.rows * 2; slot++) {
    const p = slotPosition(slot);
    const st = bySlot.get(slot) ?? null;
    out.push({
      slot, code: p.code, x: p.x, z: p.z, side: p.side,
      name: st ? st.name : "CHO THUÊ",
      awning: st ? AWNING_COLORS[st.awningColor % AWNING_COLORS.length] : VACANT_AWNING,
      stall: st,
    });
  }
  return out;
}

// ---------- Texture vẽ bằng canvas ----------

function tileTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#eef0f2";
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "#d3d8dd";
  g.lineWidth = 3;
  g.strokeRect(0, 0, 128, 128);
  g.strokeStyle = "#e1e5e9";
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const ATLAS_COLS = 4, CELL_W = 512, CELL_H = 128;
const atlasRows = (n: number) => Math.ceil(n / ATLAS_COLS);

function signAtlas(slots: SlotView[]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = ATLAS_COLS * CELL_W;
  c.height = atlasRows(slots.length) * CELL_H;
  const g = c.getContext("2d")!;
  slots.forEach((s, i) => {
    const x = (i % ATLAS_COLS) * CELL_W, y = Math.floor(i / ATLAS_COLS) * CELL_H;
    g.fillStyle = s.stall ? "#1f2a3a" : "#5b6470";
    g.fillRect(x, y, CELL_W, CELL_H);
    g.strokeStyle = "#" + s.awning.toString(16).padStart(6, "0");
    g.lineWidth = 10;
    g.strokeRect(x + 6, y + 6, CELL_W - 12, CELL_H - 12);
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = 58;
    do { g.font = `700 ${size}px "Be Vietnam Pro", system-ui, sans-serif`; size -= 2; }
    while (g.measureText(s.name).width > CELL_W - 50 && size > 20);
    g.fillText(s.name, x + CELL_W / 2, y + CELL_H / 2 - 10);
    g.font = `600 22px "Be Vietnam Pro", system-ui, sans-serif`;
    g.fillStyle = g.strokeStyle;
    g.fillText(s.code, x + CELL_W / 2, y + CELL_H - 26);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function bannerTexture(text: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1f2a3a"; g.fillRect(0, 0, 1024, 160);
  g.strokeStyle = "#3aa0ff"; g.lineWidth = 10; g.strokeRect(8, 8, 1008, 144);
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `700 70px "Be Vietnam Pro", system-ui, sans-serif`;
  g.fillText(text, 512, 84);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- Dựng cảnh ----------

export interface MarketScene {
  /** Các đối tượng chỉ để trang trí, tắt khi chất lượng thấp. */
  decor: THREE.Object3D[];
  slots: SlotView[];
  /** Nhóm chứa toàn bộ đối tượng của chợ, để gỡ cả khối khi dựng lại. */
  root: THREE.Group;
}

export async function buildMarket(scene: THREE.Scene, catalog: Catalog): Promise<MarketScene> {
  // Chờ font để chữ trên biển hiệu đúng kiểu.
  try { await document.fonts.load('700 40px "Be Vietnam Pro"'); } catch { /* bỏ qua */ }

  const rand = rng(42);
  const decor: THREE.Object3D[] = [];
  const root = new THREE.Group();
  scene.add(root);
  const slots = slotViews(catalog);
  const streetLen = (catalog.rows - 1) * STALL_SPACING;

  // Nền gạch (dài theo dãy)
  const groundLen = streetLen + 90;
  const tiles = tileTexture();
  tiles.repeat.set(60, groundLen / 2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, groundLen), new THREE.MeshLambertMaterial({ map: tiles }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, streetLen / 2);
  root.add(ground);

  // Vạch xanh hai bên lối đi
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x8fd0f5 });
  for (const s of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.25, streetLen + 14), lineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(s * STREET_HALF_WIDTH, 0.01, streetLen / 2);
    root.add(line);
  }

  // ---- Sạp hàng ----
  const posts: Xf[] = [], counters: Xf[] = [], tops: Xf[] = [], shelves: Xf[] = [];
  const awnings: Xf[] = [], stripes: Xf[] = [], flaps: Xf[] = [], boards: Xf[] = [];
  const items: Xf[] = [], chalk: Xf[] = [], pots: Xf[] = [], bushes: Xf[] = [];
  const bulbs: Xf[] = [], lanterns: Xf[] = [];
  const signGeos: THREE.BufferGeometry[] = [];

  const W = 5.4; // bề ngang sạp theo trục z
  const D = 3.2; // chiều sâu theo trục x

  for (const st of slots) {
    const { x, z, side: s } = st;
    const front = x - s * (D / 2); // mép trước, hướng về lối đi
    const back = x + s * (D / 2);

    for (const dz of [-W / 2, W / 2]) {
      posts.push({ p: [front, 1.55, z + dz], s: [1, 3.1, 1] });
      posts.push({ p: [back, 1.85, z + dz], s: [1, 3.7, 1] });
    }
    counters.push({ p: [front + s * 0.5, 0.5, z], s: [0.9, 1, W - 0.4], c: WOOD });
    tops.push({ p: [front + s * 0.5, 1.03, z], s: [1.1, 0.07, W - 0.2] });
    shelves.push({ p: [back - s * 0.35, 0.8, z], s: [0.5, 1.6, W - 0.6] });

    // Mái nghiêng: thấp ở phía lối đi.
    const tilt = s * 0.2;
    const awningY = 3.3;
    awnings.push({ p: [x, awningY, z], r: [0, 0, tilt], s: [D + 0.8, 1, W + 0.5] });
    stripes.push({ p: [x, awningY, z], r: [0, 0, tilt], s: [D + 0.8, 1, W + 0.5], c: st.awning });
    const flapX = x - s * ((D + 0.8) / 2) * Math.cos(tilt);
    const flapY = awningY - ((D + 0.8) / 2) * Math.sin(Math.abs(tilt)) - 0.15;
    flaps.push({ p: [flapX, flapY, z], s: [0.05, 0.3, W + 0.5], c: st.awning });

    // Biển tên treo dưới mép mái
    const signX = front - s * 0.15;
    boards.push({ p: [signX + s * 0.04, 2.45, z], s: [0.06, 1.15, 4.4] });
    const sg = new THREE.PlaneGeometry(4.2, 1.05);
    const cell = st.slot;
    const rowsN = atlasRows(slots.length);
    const u0 = (cell % ATLAS_COLS) / ATLAS_COLS, u1 = u0 + 1 / ATLAS_COLS;
    const v1 = 1 - Math.floor(cell / ATLAS_COLS) / rowsN, v0 = v1 - 1 / rowsN;
    const uv = sg.attributes.uv as THREE.BufferAttribute;
    uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
    sg.applyMatrix4(new THREE.Matrix4().makeRotationY(-s * Math.PI / 2));
    sg.translate(signX, 2.45, z);
    signGeos.push(sg);

    // Hàng hóa trên quầy (bước 4 sẽ thay bằng mô hình theo loại sản phẩm).
    // Ô trống không bày hàng nhưng vẫn gọi rand() đủ số lần, đúng thứ tự cũ (laptop, iz, góc xoay, màu)
    // để cây, chậu, đèn ở các sạp khác không bị xáo khi một ô đổi trạng thái.
    const n = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const laptop = rand() < 0.4;
      const iz = z - W / 2 + 0.8 + (i + rand() * 0.5) * ((W - 1.6) / n);
      const ry = rand() * 0.6 - 0.3;
      const color = [0x2b2f36, 0xc8ccd2, 0x9fb7d9, 0xe7b9a5, 0x3a3f47][Math.floor(rand() * 5)];
      if (!st.stall) continue;
      items.push({
        p: [front + s * 0.5, laptop ? 1.12 : 1.14, iz],
        r: [0, ry, 0],
        s: laptop ? [0.5, 0.04, 0.7] : [0.16, 0.02, 0.3],
        c: color,
      });
    }
    // Bảng phấn chữ A trước sạp
    chalk.push({ p: [front - s * 0.7, 0.55, z + W / 2 - 0.6], r: [0, -s * Math.PI / 2, s * 0.12], s: [0.7, 1.1, 0.06] });
    // Chậu cây ở góc
    const potZ = z + (rand() < 0.5 ? -1 : 1) * (W / 2 - 0.3);
    pots.push({ p: [front - s * 0.45, 0.25, potZ] });
    bushes.push({ p: [front - s * 0.45, 0.75, potZ], r: [rand(), rand(), rand()], s: [1, 0.9 + rand() * 0.3, 1] });

    // Dây đèn dọc mép mái + lồng đèn
    for (let i = 0; i <= 8; i++) {
      const bz = z - W / 2 + (i / 8) * W;
      bulbs.push({ p: [flapX - s * 0.05, flapY - 0.2 - Math.sin((i / 8) * Math.PI) * 0.18, bz] });
    }
    for (const dz of [-1.2, 1.2]) lanterns.push({ p: [front + s * 0.4, 2.3, z + dz] });
  }

  const postGeo = new THREE.CylinderGeometry(0.08, 0.09, 1, 6);
  const box = new THREE.BoxGeometry(1, 1, 1);

  // Mái: tấm trắng + sọc màu (gộp các sọc thành một geometry) → 2 draw call cho 24 mái.
  const awningGeo = new THREE.BoxGeometry(1, 0.05, 1);
  const stripeParts: THREE.BufferGeometry[] = [];
  const nStripes = 7;
  for (let i = 0; i < nStripes; i++) {
    const g = new THREE.BoxGeometry(1.002, 0.06, 1 / (nStripes * 2));
    g.translate(0, 0.005, -0.5 + (i * 2 + 0.5) / (nStripes * 2));
    stripeParts.push(g);
  }
  const stripeGeo = mergeGeometries(stripeParts)!;

  const add = (m: THREE.InstancedMesh, isDecor = false) => { root.add(m); if (isDecor) decor.push(m); return m; };
  add(instanced(postGeo, lambert(WOOD), posts));
  add(instanced(box, lambert(0xffffff), counters));
  add(instanced(box, lambert(WOOD_LIGHT), tops));
  add(instanced(box, lambert(0xa47a4f), shelves));
  add(instanced(awningGeo, lambert(0xf7f5f0), awnings));
  add(instanced(stripeGeo, lambert(0xffffff), stripes));
  add(instanced(box, lambert(0xffffff), flaps));
  add(instanced(box, lambert(0x1f2a3a), boards));
  add(instanced(box, lambert(0xffffff), items), true);
  add(instanced(box, lambert(0x22262b), chalk), true);
  add(instanced(new THREE.CylinderGeometry(0.28, 0.2, 0.5, 7), lambert(0xc0623d), pots), true);
  add(instanced(new THREE.IcosahedronGeometry(0.55, 0), lambert(0x4caf6a), bushes), true);
  add(instanced(new THREE.SphereGeometry(0.06, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff1c9 }), bulbs), true);
  add(instanced(new THREE.IcosahedronGeometry(0.22, 1), new THREE.MeshBasicMaterial({ color: 0xffb98a }), lanterns), true);

  // Biển tên: 1 mesh, 1 texture atlas
  const signs = new THREE.Mesh(mergeGeometries(signGeos)!, new THREE.MeshBasicMaterial({ map: signAtlas(slots) }));
  root.add(signs);

  // ---- Cây xanh phía sau các sạp ----
  const trunks: Xf[] = [], crowns: Xf[] = [];
  for (const s of [-1, 1]) {
    for (let z = -6; z <= streetLen + 8; z += 7 + rand() * 4) {
      const tx = s * (14 + rand() * 5);
      const h = 3 + rand() * 2;
      trunks.push({ p: [tx, h / 2, z], s: [1, h, 1] });
      for (let k = 0; k < 3; k++) {
        const r = 1.6 + rand() * 0.8;
        crowns.push({ p: [tx + (rand() - 0.5) * 1.6, h + 0.6 + k * 0.7, z + (rand() - 0.5) * 1.6], r: [rand(), rand(), rand()], s: [r, r * 0.85, r] });
      }
    }
  }
  add(instanced(new THREE.CylinderGeometry(0.22, 0.3, 1, 6), lambert(0x7a5236), trunks), true);
  add(instanced(new THREE.IcosahedronGeometry(1, 0), lambert(0x58b56d), crowns), true);

  // ---- Cổng cuối dãy (người đi dọc lối đi sẽ nhìn thấy phía trước) ----
  // Đặt ngoài vùng đi được để camera không bao giờ chui qua băng rôn.
  const gateZ = streetLen + 9;
  const gate = new THREE.Group();
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.4, 0.3), lambert(WOOD));
    p.position.set(s * 5, 2.7, gateZ);
    gate.add(p);
  }
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.5), new THREE.MeshBasicMaterial({ map: bannerTexture("DÃY LAPTOP & ĐIỆN THOẠI") }));
  banner.position.set(0, 4.7, gateZ);
  banner.rotation.y = Math.PI; // mặt chữ quay về phía người đang đi tới (-z)
  gate.add(banner);
  root.add(gate);

  // ---- Ánh sáng (không bóng đổ realtime) ----
  root.add(new THREE.HemisphereLight(0xffffff, 0xb7c0c8, 2.2));
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.6);
  sun.position.set(-20, 30, -10);
  root.add(sun);

  scene.background = new THREE.Color(0xdfe7ee);
  scene.fog = new THREE.Fog(0xdfe7ee, 45, 115);

  return { decor, slots, root };
}

/** Gỡ cảnh chợ cũ khỏi scene và giải phóng GPU (geometry, material, texture). */
export function disposeMarket(scene: THREE.Scene, m: MarketScene): void {
  scene.remove(m.root);
  m.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // InstancedMesh.dispose() mới giải phóng buffer instanceMatrix/instanceColor trên GPU.
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

/** Ô gần nhất để hiển thị "Bạn đang ở". */
export function nearestStall(slots: SlotView[], x: number, z: number): SlotView {
  let best = slots[0], bd = Infinity;
  for (const s of slots) {
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
