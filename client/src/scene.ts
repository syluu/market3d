import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { AWNING_COLORS, GATE_Z, STREET_HALF_WIDTH, marketEndZ, stageZone, streetLength } from "../../shared/config.ts";
import { slotPosition, type Catalog, type CatalogStall, type CategoryId } from "../../shared/catalog.ts";
import { STALL_D, STALL_W, counterPlacements, menuBoardPlacement, pickAnchor, skipLegacyItemRand } from "./counterLayout.ts";
import { counterMaterial, counterModel } from "./counterModels.ts";
import { menuBoardGeometry, menuBoardTexture } from "./menuBoard.ts";
import { SEAT_TOP, seatPosition } from "../../shared/seat.ts";
import { instanceBox, type StallPicks } from "./picking.ts";
import {
  AWNING_LEN, AWNING_TILT, AWNING_WIDTH, AWNING_Y, FLAP_H, FLAP_Y, SIGN_BOARD, SIGN_H, SIGN_W, SIGN_Y,
  BULB_R, LANTERN_R, bulbPositions, flapX as flapXOf, lanternPositions, signBoardX, signX as signXOf,
} from "./stallLayout.ts";

/**
 * Dựng khu chợ low‑poly với số draw call tối thiểu:
 *  - Vật thể lặp lại (cột, quầy, mái, cây, đèn…) → InstancedMesh, mỗi loại 1 draw call.
 *  - Biển tên mọi ô → 1 texture atlas + 1 geometry gộp = 1 draw call.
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

/** Ô atlas cùng tỉ lệ với mặt biển SIGN_W × SIGN_H (4.2 × 0.9 m). */
const ATLAS_COLS = 4, CELL_W = 512, CELL_H = Math.round((CELL_W * SIGN_H) / SIGN_W);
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
    // Tên ở nửa trên (to, co lại nếu dài), mã ô ở dưới; cả hai nằm trong viền.
    let size = 56;
    do { g.font = `700 ${size}px "Be Vietnam Pro", system-ui, sans-serif`; size -= 2; }
    while (g.measureText(s.name).width > CELL_W - 50 && size > 20);
    g.fillText(s.name, x + CELL_W / 2, y + CELL_H * 0.42);
    g.font = `700 22px "Be Vietnam Pro", system-ui, sans-serif`;
    g.fillStyle = g.strokeStyle;
    g.fillText(s.code, x + CELL_W / 2, y + CELL_H - 23);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- Dựng cảnh ----------

export interface MarketScene {
  /** Các đối tượng chỉ để trang trí, tắt khi chất lượng thấp. */
  decor: THREE.Object3D[];
  slots: SlotView[];
  /** Nhóm chứa toàn bộ đối tượng của chợ, để gỡ cả khối khi dựng lại. */
  root: THREE.Group;
  /** Hộp va chạm (bảng menu + món trên quầy) của từng sạp có người thuê, để chọn bằng chuột/chạm. */
  pickables: StallPicks[];
  /** Đèn chung của cảnh (applyShowLight làm tối khi sân khấu có nhạc). */
  lights: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight };
  /** Dây đèn và lồng đèn (ambience.ts cho sáng lên buổi chiều / tối). */
  lamps: { bulbs: THREE.InstancedMesh; lanterns: THREE.InstancedMesh };
}

export async function buildMarket(scene: THREE.Scene, catalog: Catalog): Promise<MarketScene> {
  // Chờ font để chữ trên biển hiệu đúng kiểu.
  try { await document.fonts.load('700 40px "Be Vietnam Pro"'); } catch { /* bỏ qua */ }

  const rand = rng(42);
  const decor: THREE.Object3D[] = [];
  const root = new THREE.Group();
  scene.add(root);
  const slots = slotViews(catalog);
  const streetLen = streetLength(catalog.rows);
  const endZ = marketEndZ(catalog.rows);

  // Nền gạch: từ ngoài cổng (GATE_Z) tới hết khoảng trống sân khấu ở cuối chợ (stageZone), dư hai đầu cho sương mù.
  const groundZ0 = GATE_Z - 30, groundZ1 = stageZone(catalog.rows).maxZ + 20;
  const groundLen = groundZ1 - groundZ0;
  const tiles = tileTexture();
  tiles.repeat.set(60, groundLen / 2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, groundLen), new THREE.MeshLambertMaterial({ map: tiles }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, (groundZ0 + groundZ1) / 2);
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
  const pots: Xf[] = [], bushes: Xf[] = [];
  const stools: Xf[] = [];
  // Bước 4: bảng menu và đồ trên quầy chỉ có ở sạp có người thuê; mỗi loại sản phẩm một InstancedMesh.
  const menuBoards: (Xf & { stallId: number })[] = [];
  const goods = new Map<CategoryId, (Xf & { stallId: number; productId: number })[]>();
  const picks = new Map<number, StallPicks>();
  const bulbs: Xf[] = [], lanterns: Xf[] = [];
  const signGeos: THREE.BufferGeometry[] = [];

  const W = STALL_W; // bề ngang sạp theo trục z
  const D = STALL_D; // chiều sâu theo trục x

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
    // Ghế đẩu cho người bán (bước 5): có người bán mới có ghế; người ngồi ở đây khi ngồi trong sạp.
    if (st.stall?.seller) {
      const seat = seatPosition(st.slot);
      stools.push({ p: [seat.x, SEAT_TOP / 2, seat.z], s: [1, SEAT_TOP, 1] });
    }

    // Mái nghiêng: thấp ở phía lối đi.
    const tilt = s * AWNING_TILT;
    awnings.push({ p: [x, AWNING_Y, z], r: [0, 0, tilt], s: [AWNING_LEN, 1, AWNING_WIDTH] });
    stripes.push({ p: [x, AWNING_Y, z], r: [0, 0, tilt], s: [AWNING_LEN, 1, AWNING_WIDTH], c: st.awning });
    flaps.push({ p: [flapXOf(st), FLAP_Y, z], s: [0.05, FLAP_H, AWNING_WIDTH], c: st.awning });

    // Biển tên dựng trên mép trước mái: cao hơn diềm, dây đèn và lồng đèn nên không gì che chữ (stallLayout.ts).
    const signX = signXOf(st);
    boards.push({ p: [signBoardX(st), SIGN_Y, z], s: [SIGN_BOARD.d, SIGN_BOARD.h, SIGN_BOARD.w] });
    const sg = new THREE.PlaneGeometry(SIGN_W, SIGN_H);
    const cell = st.slot;
    const rowsN = atlasRows(slots.length);
    const u0 = (cell % ATLAS_COLS) / ATLAS_COLS, u1 = u0 + 1 / ATLAS_COLS;
    const v1 = 1 - Math.floor(cell / ATLAS_COLS) / rowsN, v0 = v1 - 1 / rowsN;
    const uv = sg.attributes.uv as THREE.BufferAttribute;
    uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
    sg.applyMatrix4(new THREE.Matrix4().makeRotationY(-s * Math.PI / 2));
    sg.translate(signX, SIGN_Y, z);
    signGeos.push(sg);

    // Hộp giả của bước 1–3 đã bỏ, nhưng vẫn gọi rand() đủ số lần như cũ để cây, chậu, đèn ở mọi ô không đổi chỗ.
    skipLegacyItemRand(rand);
    if (st.stall) {
      const stallId = st.stall.id;
      const a = pickAnchor(st);
      picks.set(stallId, { stallId, ax: a.x, az: a.z, items: [] });
      // Đồ trên quầy: mỗi món là một instance trong mesh của loại đó, theo thứ tự trong catalog (sort_order).
      for (const c of counterPlacements(st, st.stall.counter)) {
        let list = goods.get(c.category);
        if (!list) goods.set(c.category, (list = []));
        list.push({ p: c.p, r: c.r, s: c.s, c: 0xffffff, stallId, productId: c.productId });
      }
    }
    // Chậu cây ở một góc trước sạp (rand() gọi đúng thứ tự cũ để mọi ô giữ chỗ cũ)
    const potEnd = rand() < 0.5 ? -1 : 1;
    const potZ = z + potEnd * (W / 2 - 0.3);
    if (st.stall) {
      // Bảng menu (giá chữ A) ở góc quầy phía lối đi, đầu không có chậu cây.
      menuBoards.push({ ...menuBoardPlacement(st, potEnd === 1 ? -1 : 1), c: 0xffffff, stallId: st.stall.id });
    }
    pots.push({ p: [front - s * 0.45, 0.25, potZ] });
    bushes.push({ p: [front - s * 0.45, 0.75, potZ], r: [rand(), rand(), rand()], s: [1, 0.9 + rand() * 0.3, 1] });

    // Dây đèn dọc diềm + lồng đèn (đều thấp hơn mép dưới biển tên)
    for (const p of bulbPositions(st)) bulbs.push({ p });
    for (const p of lanternPositions(st)) lanterns.push({ p });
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
  add(instanced(new THREE.CylinderGeometry(0.22, 0.18, 1, 8), lambert(0x8a5a2b), stools)); // +1 draw call, luôn hiện
  add(instanced(awningGeo, lambert(0xf7f5f0), awnings));
  add(instanced(stripeGeo, lambert(0xffffff), stripes));
  add(instanced(box, lambert(0xffffff), flaps));
  add(instanced(box, lambert(0x1f2a3a), boards));
  // ---- Bảng menu + đồ trên quầy: chọn được bằng chuột/chạm ----
  // Không phải decor: vẫn hiện ở chất lượng Thấp vì người mua cần bấm vào.
  const m4 = new THREE.Matrix4();
  if (menuBoards.length) {
    // Giá vẽ (bảng + khung + chân) là một geometry, một texture → 1 draw call cho mọi bảng menu; hộp chọn gồm cả chân.
    const boardGeo = menuBoardGeometry();
    const boardMesh = add(instanced(boardGeo, new THREE.MeshLambertMaterial({ map: menuBoardTexture() }), menuBoards));
    menuBoards.forEach((b, i) => {
      boardMesh.getMatrixAt(i, m4);
      picks.get(b.stallId)!.items.push({
        kind: "menu", stallId: b.stallId, productId: null, box: instanceBox(boardGeo.boundingBox!, m4), mesh: boardMesh, index: i,
      });
    });
  }
  const goodsMat = counterMaterial(); // một vật liệu cho mọi loại; màu nằm trong màu đỉnh
  for (const [cat, list] of goods) {
    const geo = counterModel(cat);
    const mesh = add(instanced(geo, goodsMat, list));
    list.forEach((g, i) => {
      mesh.getMatrixAt(i, m4);
      picks.get(g.stallId)!.items.push({
        kind: "product", stallId: g.stallId, productId: g.productId, box: instanceBox(geo.boundingBox!, m4), mesh, index: i,
      });
    });
  }
  add(instanced(new THREE.CylinderGeometry(0.28, 0.2, 0.5, 7), lambert(0xc0623d), pots), true);
  add(instanced(new THREE.IcosahedronGeometry(0.55, 0), lambert(0x4caf6a), bushes), true);
  const bulbMesh = add(instanced(new THREE.SphereGeometry(BULB_R, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff1c9 }), bulbs), true);
  const lanternMesh = add(instanced(new THREE.IcosahedronGeometry(LANTERN_R, 1), new THREE.MeshBasicMaterial({ color: 0xffb98a }), lanterns), true);

  // Biển tên: 1 mesh, 1 texture atlas
  const signs = new THREE.Mesh(mergeGeometries(signGeos)!, new THREE.MeshBasicMaterial({ map: signAtlas(slots) }));
  root.add(signs);

  // ---- Cây xanh phía sau các sạp ----
  // Từ cổng chào (GATE_Z) tới cuối chợ (marketEndZ); sau đó để trống cho sân khấu. Mỗi bên một dãy số ngẫu nhiên riêng,
  // z tăng dần → chợ dài ra / ngắn lại chỉ thêm / bớt cây ở cuối, cây cũ giữ nguyên chỗ.
  const trunks: Xf[] = [], crowns: Xf[] = [];
  for (const s of [-1, 1]) {
    const tr = rng(s < 0 ? 7 : 11);
    for (let z = GATE_Z + 4; z <= endZ; z += 7 + tr() * 4) {
      const tx = s * (14 + tr() * 5);
      const h = 3 + tr() * 2;
      trunks.push({ p: [tx, h / 2, z], s: [1, h, 1] });
      for (let k = 0; k < 3; k++) {
        const r = 1.6 + tr() * 0.8;
        crowns.push({ p: [tx + (tr() - 0.5) * 1.6, h + 0.6 + k * 0.7, z + (tr() - 0.5) * 1.6], r: [tr(), tr(), tr()], s: [r, r * 0.85, r] });
      }
    }
  }
  add(instanced(new THREE.CylinderGeometry(0.22, 0.3, 1, 6), lambert(0x7a5236), trunks), true);
  add(instanced(new THREE.IcosahedronGeometry(1, 0), lambert(0x58b56d), crowns), true);

  // Cổng chào ở lối vào: client/src/gate.ts (dựng riêng theo catalog.settings, không nằm trong root).
  // Cuối chợ (sau marketEndZ) là sân khấu: client/src/stage.ts (dựng riêng theo số hàng, không nằm trong root).

  // ---- Ánh sáng (không bóng đổ realtime) ----
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb7c0c8, 2.2);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.6);
  sun.position.set(-20, 30, -10);
  root.add(sun);

  scene.background = new THREE.Color(SKY_DAY);
  scene.fog = new THREE.Fog(SKY_DAY, 45, 115);

  return { decor, slots, root, pickables: [...picks.values()], lights: { hemi, sun }, lamps: { bulbs: bulbMesh, lanterns: lanternMesh } };
}

export const SKY_DAY = 0xdfe7ee;
export const SKY_SHOW = 0x0f1026;
const _sky = new THREE.Color();
const _skyDay = new THREE.Color(SKY_DAY);
const _skyShow = new THREE.Color(SKY_SHOW);
/**
 * "Đêm nhạc": khi sân khấu đang bật nhạc và người chơi ở gần, trời và ánh sáng chung tối dần (k: 0 = ban ngày, 1 = tối
 * nhất) để chùm đèn, laze, màn hình nổi lên. Chỉ đổi màu nền / sương mù và cường độ 2 đèn — không tốn thêm draw call.
 */
export function applyShowLight(scene: THREE.Scene, m: MarketScene, k: number): void {
  _sky.copy(_skyDay).lerp(_skyShow, 0.9 * k);
  if (scene.background instanceof THREE.Color) scene.background.copy(_sky);
  if (scene.fog) scene.fog.color.copy(_sky);
  m.lights.hemi.intensity = 2.2 * (1 - 0.68 * k);
  m.lights.sun.intensity = 1.6 * (1 - 0.82 * k);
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
