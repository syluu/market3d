import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { slotPosition, type CounterItem } from "../../shared/catalog.ts";
import { CARD_PX } from "./cardLayout.ts";
import { CounterCards, type CardCanvas, type CardImage } from "./counterCards.ts";

/** Ô 0…n−1, mỗi ô một sạp id = ô + 1 với `k` món có ảnh. */
const slots = (n: number, k = 3, img = (i: number, j: number) => `stalls/${i + 1}/p${j}.webp`) =>
  Array.from({ length: n }, (_, i) => ({
    ...slotPosition(i),
    stall: { id: i + 1, counter: Array.from({ length: k }, (_, j): CounterItem => ({ productId: i * 10 + j, category: "phone", image: img(i, j) })) },
  }));
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const scene = new THREE.Scene();
  let t = 0, disposed = 0, hold = false;
  const fail = new Set<string>();
  const held: (() => void)[] = [];
  const calls: string[] = [];
  const draws: number[] = [];
  const canvases: CardCanvas[] = [];
  const load = (url: string): Promise<CardImage> => {
    calls.push(url);
    if (fail.has(url)) return Promise.reject(new Error("404"));
    const img = { width: 400, height: 300 } as unknown as CardImage;
    if (hold) return new Promise((resolve) => held.push(() => resolve(img)));
    return Promise.resolve(img);
  };
  const canvas = (w: number, h: number): CardCanvas => {
    const c: CardCanvas = {
      width: w, height: h,
      getContext: () => ({ fillStyle: "", fillRect: () => {}, clearRect: () => {}, drawImage: (...a: number[]) => { draws.push(a[5]); } }) as never,
    };
    canvases.push(c);
    return c;
  };
  const m = new CounterCards(scene, { load, canvas, now: () => t, retryMs: 60_000 });
  // Đếm texture bị dispose qua sự kiện của three.
  const origStart = (m as any).start.bind(m);
  (m as any).start = (key: string) => {
    origStart(key);
    (m as any).live.get(key)?.texture.addEventListener("dispose", () => { disposed++; });
  };
  return {
    m, calls, fail, held, draws, canvases,
    hold: (v: boolean) => { hold = v; },
    tick: (ms: number) => { t += ms; },
    disposed: () => disposed,
    meshes: () => scene.children.filter((o) => o.name === "counterCards") as THREE.Mesh[],
  };
}

describe("CounterCards", () => {
  it("chỉ sạp ≤ 15 m, tối đa 6 sạp; mỗi sạp 1 mesh + 1 atlas; ảnh _s; mỗi thẻ 2 tam giác", async () => {
    const s = setup();
    s.m.setSlots(slots(40), "https://img/");
    s.m.update(0, 6.5);
    await flush();
    // giữa quầy cách lối đi 7.5 m: ô 0…5 (z = 0, 6.5, 13) trong 15 m; ô 6, 7 (z = 19.5 → 15.01 m) thì không
    expect(s.meshes()).toHaveLength(6);
    expect(s.m.stats).toMatchObject({ stalls: 6, meshes: 6, images: 18, loading: 0 });
    expect(s.calls).toHaveLength(18);
    expect(s.calls.every((u) => u.startsWith("https://img/stalls/") && u.endsWith("_s.webp"))).toBe(true);
    expect(s.canvases[0]).toMatchObject({ width: 3 * CARD_PX, height: CARD_PX });
    const mesh = s.meshes()[0];
    expect(mesh.geometry.index!.count / 3).toBe(6);
    expect((mesh.material as THREE.MeshBasicMaterial).map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(s.m.stats.textureBytes).toBe(6 * Math.ceil(3 * CARD_PX * CARD_PX * 4 * (4 / 3)));
  });

  it("vẽ ảnh vào đúng ô atlas (cắt vuông, có viền)", async () => {
    const s = setup();
    s.m.setSlots(slots(1), "");
    s.m.update(0, 0); await flush();
    expect(s.draws.sort((a, b) => a - b)).toEqual([6, CARD_PX + 6, 2 * CARD_PX + 6]); // x đích của từng ô + viền 6 px
  });

  it("cập nhật tối đa 2 lần/giây; đi xa (> 18 m) thì gỡ mesh, dispose texture; quay lại thì tải lại", async () => {
    const s = setup();
    s.m.setSlots(slots(2), "");
    s.m.update(0, 0); await flush();
    expect(s.meshes()).toHaveLength(2);
    s.m.update(0, 17); await flush(); // chưa đủ 500 ms
    expect(s.meshes()).toHaveLength(2);
    s.tick(500); s.m.update(0, 16); await flush(); // 17.6 m: vẫn giữ (≤ 18 m)
    expect(s.meshes()).toHaveLength(2);
    s.tick(500); s.m.update(0, 17); await flush(); // 18.6 m: gỡ
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(2);
    expect(s.canvases.every((c) => c.width === 0)).toBe(true);
    s.tick(500); s.m.update(0, 14); await flush(); // đến gần lại nhưng 15.9 m > 15 m: chưa tải
    expect(s.meshes()).toHaveLength(0);
    s.tick(500); s.m.update(0, 0); await flush();
    expect(s.meshes()).toHaveLength(2);
  });

  it("catalog đổi ảnh của một sạp: gỡ atlas cũ, tải atlas mới; sạp khác giữ nguyên", async () => {
    const s = setup();
    s.m.setSlots(slots(2), "");
    s.m.update(0, 0); await flush();
    const before = s.meshes();
    s.m.setSlots(slots(2, 3, (i, j) => (i === 0 && j === 1 ? "new.webp" : `stalls/${i + 1}/p${j}.webp`)), "");
    expect(s.disposed()).toBe(1);
    s.m.update(0, 0); await flush();
    expect(s.meshes()).toHaveLength(2);
    expect(s.meshes()).toContain(before[1]);
    expect(s.calls.filter((u) => u === "new_s.webp")).toHaveLength(1);
  });

  it("ảnh lỗi: không hiện thẻ trống, thử lại sau 60 s; ảnh khác của sạp vẫn hiện", async () => {
    const s = setup();
    s.fail.add("stalls/1/p1_s.webp");
    s.m.setSlots(slots(1), "");
    s.m.update(0, 0); await flush();
    expect(s.m.stats).toMatchObject({ meshes: 1, images: 2, waitingRetry: 1 });
    expect(s.meshes()[0].geometry.index!.count / 3).toBe(4); // 2 thẻ
    s.tick(30_000); s.m.update(0, 0); await flush();
    expect(s.calls.filter((u) => u === "stalls/1/p1_s.webp")).toHaveLength(1);
    s.fail.clear();
    s.tick(30_000); s.m.update(0, 0); await flush();
    expect(s.m.stats).toMatchObject({ images: 3, waitingRetry: 0 });
    expect(s.meshes()[0].geometry.index!.count / 3).toBe(6);
  });

  it("ảnh về sau khi sạp đã bị gỡ: bỏ qua, không thêm mesh", async () => {
    const s = setup();
    s.hold(true);
    s.m.setSlots(slots(1), "");
    s.m.update(0, 0); await flush();
    expect(s.m.stats).toMatchObject({ stalls: 1, meshes: 0, loading: 3 });
    s.m.setSlots([], "");
    for (const r of s.held) r();
    await flush();
    expect(s.meshes()).toHaveLength(0);
    expect(s.m.stats.stalls).toBe(0);
  });

  it("sạp không có ảnh nào thì không tải gì", async () => {
    const s = setup();
    s.m.setSlots(slots(3, 2, () => null as unknown as string), "");
    s.m.update(0, 0); await flush();
    expect(s.calls).toHaveLength(0);
    expect(s.meshes()).toHaveLength(0);
  });
});
