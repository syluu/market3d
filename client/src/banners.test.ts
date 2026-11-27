import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { slotPosition } from "../../shared/catalog.ts";
import { BannerManager } from "./banners.ts";

/** Ô 0…n−1, mỗi ô một sạp id = ô + 1, banner theo url(i). */
const slots = (n: number, url: (i: number) => string | null = (i) => `https://img/stalls/${i + 1}/banner/b.webp`) =>
  Array.from({ length: n }, (_, i) => ({ ...slotPosition(i), stall: { id: i + 1, bannerUrl: url(i) } }));
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const scene = new THREE.Scene();
  let t = 0, disposed = 0, hold = false;
  const fail = new Set<string>();
  const held: (() => void)[] = [];
  const calls: string[] = [];
  const load = (url: string): Promise<THREE.Texture> => {
    calls.push(url);
    if (fail.has(url)) return Promise.reject(new Error("404"));
    const tex = new THREE.Texture();
    tex.addEventListener("dispose", () => { disposed++; });
    if (hold) return new Promise((resolve) => held.push(() => resolve(tex)));
    return Promise.resolve(tex);
  };
  const m = new BannerManager(scene, { load, now: () => t, retryMs: 60_000 });
  return {
    m, calls, fail, held,
    hold: (v: boolean) => { hold = v; },
    tick: (ms: number) => { t += ms; },
    disposed: () => disposed,
    meshes: () => scene.children.filter((o) => o.name === "banner") as THREE.Mesh[],
  };
}

describe("BannerManager", () => {
  it("tải tối đa 8 banner gần nhất trong 40 m bằng ảnh _s; mỗi banner một mesh", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0);
    await flush();
    expect(s.meshes()).toHaveLength(8);
    expect(s.calls).toHaveLength(8);
    expect(s.calls.every((u) => u.endsWith("_s.webp"))).toBe(true);
    expect(s.m.stats).toMatchObject({ shown: 8, loading: 0 });
    const mat = s.meshes()[0].material as THREE.MeshBasicMaterial;
    expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("cập nhật tối đa 2 lần/giây; đi xa thì gỡ mesh và dispose texture", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0); await flush();
    s.m.update(0, 300); await flush(); // chưa đủ 500 ms: chưa làm gì
    expect(s.meshes()).toHaveLength(8);
    s.tick(500); s.m.update(0, 300); await flush();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(8);
    s.tick(500); s.m.update(0, 123.5); await flush(); // cuối dãy: 8 banner khác
    expect(s.meshes()).toHaveLength(8);
    expect(s.calls).toHaveLength(16);
  });

  it("ảnh lỗi: không mesh, không thử lại trong 60 s, nhường chỗ cho sạp kế tiếp; hết 60 s thì thử lại", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    const first = "https://img/stalls/1/banner/b_s.webp";
    s.fail.add(first);
    s.m.update(0, 0); await flush();
    expect(s.meshes()).toHaveLength(7);
    for (let i = 0; i < 5; i++) { s.tick(500); s.m.update(0, 0); await flush(); }
    expect(s.calls.filter((u) => u === first)).toHaveLength(1);
    expect(s.meshes()).toHaveLength(8); // sạp thứ 9 được tải thay
    s.fail.delete(first);
    s.tick(60_000); s.m.update(0, 0); await flush();
    expect(s.calls.filter((u) => u === first)).toHaveLength(2);
    expect(s.meshes()).toHaveLength(8);
    expect(s.m.stats.keys.some((k) => k.startsWith("1@"))).toBe(true);
  });

  it("bị bỏ trong lúc đang tải: texture về sau thì dispose ngay, không thêm mesh", async () => {
    const s = setup();
    s.hold(true);
    s.m.setSlots(slots(4));
    s.m.update(0, 0);
    expect(s.m.stats).toMatchObject({ shown: 0, loading: 4 });
    s.tick(500); s.m.update(0, 300);
    expect(s.m.stats.loading).toBe(0);
    for (const done of s.held) done();
    await flush();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(4);
  });

  it("catalog dựng lại: banner không đổi thì giữ; đổi ảnh thì gỡ ngay và tải bản mới; mất banner thì gỡ", async () => {
    const s = setup();
    s.m.setSlots(slots(2));
    s.m.update(0, 0); await flush();
    s.m.setSlots(slots(2));
    s.m.update(0, 0); await flush();
    expect(s.calls).toHaveLength(2);
    expect(s.disposed()).toBe(0);
    s.m.setSlots(slots(2, (i) => (i === 0 ? "https://img/stalls/1/banner/new.webp" : null)));
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(2);
    s.m.update(0, 0); await flush(); // setSlots cho cập nhật ngay, không chờ 500 ms
    expect(s.meshes()).toHaveLength(1);
    expect(s.calls.at(-1)).toBe("https://img/stalls/1/banner/new_s.webp");
  });

  it("dispose(): gỡ hết mesh và texture", async () => {
    const s = setup();
    s.m.setSlots(slots(40));
    s.m.update(0, 0); await flush();
    s.m.dispose();
    expect(s.meshes()).toHaveLength(0);
    expect(s.disposed()).toBe(8);
  });
});
