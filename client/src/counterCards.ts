import * as THREE from "three";
import { chooseBanners, diffBanners, type ChooseOptions } from "./bannerLayout.ts";
import { CARD_CHOOSE, CARD_PX, CARD_SIZE, CARD_TILT, cardSpots, cellUv, coverCrop, type CardSlot, type CardSpot } from "./cardLayout.ts";

/** Ảnh đã tải xong (HTMLImageElement trong trình duyệt; test truyền vật giả có width/height). */
export type CardImage = CanvasImageSource & { width: number; height: number };
export type ImageLoad = (url: string) => Promise<CardImage>;
type Canvas2D = Pick<CanvasRenderingContext2D, "fillStyle" | "fillRect" | "drawImage" | "clearRect">;
export interface CardCanvas { width: number; height: number; getContext(type: "2d"): Canvas2D | null }

export interface CounterCardsOptions {
  /** Test truyền loader giả. Mặc định: <img crossOrigin="anonymous"> + decode() (giải mã ngoài luồng chính). */
  load?: ImageLoad;
  /** Test truyền canvas giả. Mặc định: document.createElement("canvas"). */
  canvas?: (w: number, h: number) => CardCanvas;
  now?: () => number;
  anisotropy?: number;
  /** Khoảng cách giữa hai lần chọn lại (ms). */
  intervalMs?: number;
  /** Ảnh tải lỗi thì chờ chừng này (ms) mới thử lại. */
  retryMs?: number;
  choose?: ChooseOptions;
}

interface Entry {
  spot: CardSpot;
  canvas: CardCanvas;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh | null;
  /** Ô đã vẽ ảnh. */
  drawn: Set<number>;
  /** Ô đang tải. */
  loading: Set<number>;
  /** Ô tải lỗi → thời điểm thử lại. */
  retryAt: Map<number, number>;
}

const defaultLoad: ImageLoad = async (url) => {
  const img = new Image();
  img.crossOrigin = "anonymous"; // ảnh ở Supabase Storage (CORS *) → canvas không bị "tainted", upload lên GPU được
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
};
const defaultCanvas = (w: number, h: number): CardCanvas => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c as unknown as CardCanvas;
};

/** Viền trắng quanh ảnh trong mỗi ô (px). */
const FRAME = 6;

/**
 * Thẻ ảnh sản phẩm trên quầy: chỉ sạp gần (≤ 15 m, giữ tới 18 m), tối đa 6 sạp. Mỗi sạp vẽ mọi ảnh vào MỘT canvas
 * atlas (1 texture) và MỘT mesh gộp các thẻ → 1 draw call mỗi sạp. Ảnh tải bất đồng bộ, không chặn khung hình;
 * ảnh lỗi thử lại sau 60 s; sạp ra khỏi tầm hoặc đổi món/ảnh thì giải phóng texture và geometry ngay.
 */
export class CounterCards {
  private spots = new Map<string, CardSpot>();
  private live = new Map<string, Entry>();
  private lastUpdate = -Infinity;
  private readonly load: ImageLoad;
  private readonly now: () => number;

  constructor(private scene: THREE.Scene, private opt: CounterCardsOptions = {}) {
    this.load = opt.load ?? defaultLoad;
    this.now = opt.now ?? (() => performance.now());
  }

  /** Gọi sau mỗi lần dựng chợ (catalog đổi). Thẻ của sạp đổi món/ảnh/ô hoặc bị gỡ được gỡ ngay. */
  setSlots(slots: readonly CardSlot[], imageBase: string): void {
    this.spots = new Map(cardSpots(slots, imageBase).map((s) => [s.key, s]));
    for (const key of [...this.live.keys()]) if (!this.spots.has(key)) this.drop(key);
    this.lastUpdate = -Infinity;
  }

  /** Gọi mỗi khung hình với vị trí người chơi; tự giới hạn 2 lần/giây. */
  update(px: number, pz: number): void {
    const now = this.now();
    if (now - this.lastUpdate < (this.opt.intervalMs ?? 500)) return;
    this.lastUpdate = now;
    const want = chooseBanners([...this.spots.values()], px, pz, new Set(this.live.keys()), new Set(), this.opt.choose ?? CARD_CHOOSE);
    const { add, drop } = diffBanners(this.live.keys(), want);
    for (const k of drop) this.drop(k);
    for (const k of add) this.start(k);
    // Thử lại ảnh lỗi đã hết thời gian chờ.
    for (const e of this.live.values()) {
      for (const [cell, t] of e.retryAt) if (t <= now) { e.retryAt.delete(cell); this.fetch(e, cell); }
    }
  }

  /** Cho test và bảng đo: số sạp đang có mesh, số ảnh đã vẽ / đang tải / chờ thử lại, số byte texture ước tính. */
  get stats(): { stalls: number; meshes: number; images: number; loading: number; waitingRetry: number; textureBytes: number } {
    let meshes = 0, images = 0, loading = 0, waitingRetry = 0, textureBytes = 0;
    for (const e of this.live.values()) {
      if (e.mesh) { meshes++; textureBytes += Math.ceil(e.canvas.width * e.canvas.height * 4 * (4 / 3)); }
      images += e.drawn.size; loading += e.loading.size; waitingRetry += e.retryAt.size;
    }
    return { stalls: this.live.size, meshes, images, loading, waitingRetry, textureBytes };
  }

  dispose(): void {
    for (const key of [...this.live.keys()]) this.drop(key);
    this.spots.clear();
  }

  private start(key: string): void {
    const spot = this.spots.get(key);
    if (!spot) return;
    const canvas = (this.opt.canvas ?? defaultCanvas)(spot.cells * CARD_PX, CARD_PX);
    const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.opt.anisotropy ?? 1;
    const e: Entry = { spot, canvas, texture, mesh: null, drawn: new Set(), loading: new Set(), retryAt: new Map() };
    this.live.set(key, e);
    for (let cell = 0; cell < spot.cells; cell++) this.fetch(e, cell);
  }

  private fetch(e: Entry, cell: number): void {
    e.loading.add(cell);
    this.load(e.spot.cards[cell].url).then(
      (img) => {
        if (this.live.get(e.spot.key) !== e) return; // đã bị gỡ trong lúc tải
        e.loading.delete(cell);
        this.draw(e, cell, img);
      },
      () => {
        if (this.live.get(e.spot.key) !== e) return;
        e.loading.delete(cell);
        e.retryAt.set(cell, this.now() + (this.opt.retryMs ?? 60_000));
      },
    );
  }

  private draw(e: Entry, cell: number, img: CardImage): void {
    const g = e.canvas.getContext("2d");
    if (!g) return;
    const x = cell * CARD_PX;
    g.fillStyle = "#ffffff";
    g.fillRect(x, 0, CARD_PX, CARD_PX);
    const [sx, sy, side] = coverCrop(img.width, img.height);
    g.drawImage(img, sx, sy, side, side, x + FRAME, FRAME, CARD_PX - FRAME * 2, CARD_PX - FRAME * 2);
    e.drawn.add(cell);
    e.texture.needsUpdate = true;
    this.rebuild(e);
  }

  /** Mesh chỉ gồm thẻ đã có ảnh (ảnh lỗi thì không hiện thẻ trống); dựng lại khi có thêm ảnh (≤ 5 tấm, rất rẻ). */
  private rebuild(e: Entry): void {
    const cells = [...e.drawn].sort((a, b) => a - b);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), eu = new THREE.Euler();
    const h = CARD_SIZE / 2;
    for (const cell of cells) {
      const c = e.spot.cards[cell];
      // Ngả ra sau quanh trục ngang của thẻ rồi quay mặt (+z) ra lối đi.
      m.compose(v.set(c.x, c.y, c.z), q.setFromEuler(eu.set(-CARD_TILT, c.rotY, 0, "YXZ")), new THREE.Vector3(1, 1, 1));
      const [u0, u1] = cellUv(cell, e.spot.cells);
      const base = pos.length / 3;
      for (const [lx, ly, u, vv] of [[-h, h, u0, 1], [h, h, u1, 1], [-h, -h, u0, 0], [h, -h, u1, 0]] as const) {
        v.set(lx, ly, 0).applyMatrix4(m);
        pos.push(v.x, v.y, v.z);
        uv.push(u, vv);
      }
      idx.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    if (e.mesh) {
      e.mesh.geometry.dispose();
      e.mesh.geometry = geo;
      return;
    }
    e.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: e.texture }));
    e.mesh.name = "counterCards";
    e.mesh.matrixAutoUpdate = false; // đỉnh đã ở toạ độ thế giới
    this.scene.add(e.mesh);
  }

  private drop(key: string): void {
    const e = this.live.get(key);
    if (!e) return;
    this.live.delete(key);
    if (e.mesh) {
      this.scene.remove(e.mesh);
      e.mesh.geometry.dispose();
      (e.mesh.material as THREE.Material).dispose();
    }
    e.texture.dispose();
    e.canvas.width = e.canvas.height = 0; // trả bộ nhớ canvas ngay, không chờ GC
  }
}
