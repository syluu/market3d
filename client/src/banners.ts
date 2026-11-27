import * as THREE from "three";
import {
  BANNER_CHOOSE, BANNER_H, BANNER_W, bannerSpots, chooseBanners, diffBanners,
  type BannerSlot, type BannerSpot, type ChooseOptions,
} from "./bannerLayout.ts";

export type TextureLoad = (url: string) => Promise<THREE.Texture>;

export interface BannerManagerOptions {
  /** Test truyền loader giả. Mặc định: TextureLoader, crossOrigin "anonymous". */
  load?: TextureLoad;
  /** Đồng hồ (ms). Mặc định performance.now. */
  now?: () => number;
  /** Lọc bất đẳng hướng cho texture (main.ts truyền min(4, max của GPU)). */
  anisotropy?: number;
  /** Khoảng cách giữa hai lần chọn lại (ms). */
  intervalMs?: number;
  /** Ảnh tải lỗi thì chờ chừng này (ms) mới thử lại. */
  retryMs?: number;
  choose?: ChooseOptions;
}

interface Entry { spot: BannerSpot; mesh: THREE.Mesh | null; texture: THREE.Texture | null }

let sharedLoader: THREE.TextureLoader | null = null;
const defaultLoad: TextureLoad = (url) => {
  sharedLoader ??= new THREE.TextureLoader().setCrossOrigin("anonymous");
  return sharedLoader.loadAsync(url);
};

/**
 * Banner quảng cáo trong chợ: chỉ tải banner của sạp gần (≤ 40 m), tối đa 8 cái, mỗi cái một mesh.
 * Mesh nằm thẳng trong scene (không trong market.root) để giữ nguyên qua các lần dựng lại chợ.
 */
export class BannerManager {
  private spots = new Map<string, BannerSpot>();
  /** Đang tải (mesh = null) hoặc đang hiện. */
  private live = new Map<string, Entry>();
  /** key → thời điểm được thử tải lại. */
  private retryAt = new Map<string, number>();
  private geo = new THREE.PlaneGeometry(BANNER_W, BANNER_H);
  private lastUpdate = -Infinity;
  private readonly load: TextureLoad;
  private readonly now: () => number;

  constructor(private scene: THREE.Scene, private opt: BannerManagerOptions = {}) {
    this.load = opt.load ?? defaultLoad;
    this.now = opt.now ?? (() => performance.now());
  }

  /** Gọi sau mỗi lần dựng chợ (catalog đổi). Banner không còn (đổi ảnh, đổi ô, bị gỡ) được gỡ ngay. */
  setSlots(slots: readonly BannerSlot[]): void {
    this.spots = new Map(bannerSpots(slots).map((s) => [s.key, s]));
    for (const key of [...this.live.keys()]) if (!this.spots.has(key)) this.drop(key);
    for (const key of [...this.retryAt.keys()]) if (!this.spots.has(key)) this.retryAt.delete(key);
    this.lastUpdate = -Infinity;
  }

  /** Gọi mỗi khung hình với vị trí người chơi; tự giới hạn 2 lần/giây. */
  update(px: number, pz: number): void {
    const now = this.now();
    if (now - this.lastUpdate < (this.opt.intervalMs ?? 500)) return;
    this.lastUpdate = now;
    const blocked = new Set<string>();
    for (const [k, t] of this.retryAt) {
      if (t > now) blocked.add(k);
      else this.retryAt.delete(k);
    }
    const want = chooseBanners([...this.spots.values()], px, pz, new Set(this.live.keys()), blocked, this.opt.choose ?? BANNER_CHOOSE);
    const { add, drop } = diffBanners(this.live.keys(), want);
    for (const k of drop) this.drop(k);
    for (const k of add) this.start(k);
  }

  /** Cho test và bảng đo: số banner đang hiện / đang tải, key đang giữ. */
  get stats(): { shown: number; loading: number; keys: string[]; waitingRetry: number } {
    let shown = 0;
    for (const e of this.live.values()) if (e.mesh) shown++;
    return { shown, loading: this.live.size - shown, keys: [...this.live.keys()], waitingRetry: this.retryAt.size };
  }

  dispose(): void {
    for (const key of [...this.live.keys()]) this.drop(key);
    this.spots.clear();
    this.retryAt.clear();
    this.geo.dispose();
  }

  private start(key: string): void {
    const spot = this.spots.get(key);
    if (!spot) return;
    const entry: Entry = { spot, mesh: null, texture: null };
    this.live.set(key, entry);
    this.load(spot.url).then(
      (tex) => {
        if (this.live.get(key) !== entry) { tex.dispose(); return; } // đã bị bỏ trong lúc tải
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = this.opt.anisotropy ?? 1;
        const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map: tex }));
        mesh.name = "banner";
        mesh.position.set(spot.x, spot.y, spot.z);
        mesh.rotation.y = spot.rotY;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        entry.texture = tex;
        entry.mesh = mesh;
        this.scene.add(mesh);
      },
      () => {
        // Ảnh lỗi (404, CORS, file hỏng): im lặng, nhường chỗ, thử lại sau.
        if (this.live.get(key) !== entry) return;
        this.live.delete(key);
        this.retryAt.set(key, this.now() + (this.opt.retryMs ?? 60_000));
      },
    );
  }

  private drop(key: string): void {
    const e = this.live.get(key);
    if (!e) return;
    this.live.delete(key);
    if (e.mesh) {
      this.scene.remove(e.mesh);
      (e.mesh.material as THREE.Material).dispose();
    }
    e.texture?.dispose();
  }
}
