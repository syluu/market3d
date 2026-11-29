import * as THREE from "three";
import { REACTIONS } from "../../shared/emotes.ts";
import type { BubbleAnchor } from "./labels.ts";
import { LABEL_H } from "./stallLayout.ts";

/**
 * Bong bóng cảm xúc: emoji (❤️ 😂 …) bay lên từ trên nhãn tên rồi mờ dần, kiểu "thả tim" livestream.
 * Mỗi emoji vẽ sẵn một texture; một pool sprite nhỏ cố định (POOL), hết chỗ thì thay cái cũ nhất.
 * Vẽ đè lên cảnh như bong bóng chat (không depth test).
 */
const POOL = 24;
/** Thời gian bay (ms), độ cao bay lên (m) và kích thước emoji (m). */
const LIFE_MS = 1800;
const RISE = 1.3;
const SIZE = 0.55;

interface Float { sprite: THREE.Sprite; key: string | null; born: number; dx: number }

export class ReactionFloats {
  private pool: Float[] = [];
  private textures = new Map<number, THREE.Texture>();

  constructor(scene: THREE.Scene) {
    for (const r of REACTIONS) this.textures.set(r.id, emojiTexture(r.icon));
    for (let i = 0; i < POOL; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false, transparent: true, depthWrite: false, depthTest: false }));
      sprite.renderOrder = 12;
      sprite.visible = false;
      scene.add(sprite);
      this.pool.push({ sprite, key: null, born: 0, dx: 0 });
    }
  }

  /** Thả emoji `id` trên đầu người `key`. */
  spawn(key: string, id: number, now: number) {
    const tex = this.textures.get(id);
    if (!tex) return;
    const f = this.pool.find((x) => x.key === null) ?? this.pool.reduce((a, b) => (a.born <= b.born ? a : b));
    f.key = key;
    f.born = now;
    f.dx = (Math.random() - 0.5) * 0.5; // lệch ngang một chút để thả liên tục không chồng lên nhau
    f.sprite.material.map = tex;
    f.sprite.material.needsUpdate = true;
  }

  update(now: number, pos: (key: string) => BubbleAnchor | null, defaultLabelY: number) {
    for (const f of this.pool) {
      if (!f.key) continue;
      const age = (now - f.born) / LIFE_MS;
      const p = age < 1 ? pos(f.key) : null;
      if (!p) { f.key = null; f.sprite.visible = false; continue; }
      const ease = 1 - (1 - age) ** 2;
      const pop = Math.min(1, age * 8); // phóng ra trong ~0.2 s đầu
      const base = (p.labelY ?? defaultLabelY) + LABEL_H / 2 + 0.25;
      f.sprite.position.set(p.x + f.dx * ease, base + RISE * ease, p.z);
      f.sprite.scale.setScalar(SIZE * (0.4 + 0.6 * pop));
      f.sprite.material.opacity = age < 0.6 ? 1 : 1 - (age - 0.6) / 0.4;
      f.sprite.visible = true;
    }
  }
}

function emojiTexture(icon: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.font = `96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(icon, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
