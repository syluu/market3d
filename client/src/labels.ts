import * as THREE from "three";

/**
 * Bảng tên & bong bóng chat bằng Sprite + CanvasTexture (không dùng thẻ HTML).
 * Chỉ một pool nhỏ được gán cho những người GẦN NHẤT → chi phí cố định dù chợ đông.
 */

function makeCanvasSprite(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.renderOrder = 10;
  sprite.visible = false;
  return { canvas, tex, sprite, ctx: canvas.getContext("2d")! };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

interface Slot { s: ReturnType<typeof makeCanvasSprite>; key: string | null }

export class NameLabels {
  private slots: Slot[] = [];
  constructor(scene: THREE.Scene, private max = 14, private radius = 22) {
    for (let i = 0; i < max; i++) {
      const s = makeCanvasSprite(256, 56);
      s.sprite.scale.set(1.9, 0.42, 1);
      scene.add(s.sprite);
      this.slots.push({ s, key: null });
    }
  }

  /** people: danh sách đã có khoảng cách; selfKey luôn được hiển thị. */
  update(people: { key: string; name: string; x: number; z: number; dist: number; self?: boolean }[]) {
    const near = people
      .filter((p) => p.self || p.dist < this.radius)
      .sort((a, b) => (a.self ? -1 : b.self ? 1 : a.dist - b.dist))
      .slice(0, this.max);
    const wanted = new Map(near.map((p) => [p.key, p]));

    // giữ slot của người vẫn còn gần (tránh vẽ lại canvas)
    for (const sl of this.slots) {
      if (sl.key && !wanted.has(sl.key)) { sl.key = null; sl.s.sprite.visible = false; }
    }
    for (const p of near) {
      let sl = this.slots.find((x) => x.key === p.key);
      if (!sl) {
        sl = this.slots.find((x) => x.key === null)!;
        sl.key = p.key;
        this.draw(sl, p.name, !!p.self);
      }
      sl.s.sprite.visible = true;
      sl.s.sprite.position.set(p.x, 2.25, p.z);
    }
  }

  private draw(sl: Slot, name: string, self: boolean) {
    const { ctx: g, canvas, tex } = sl.s;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.font = `600 26px "Be Vietnam Pro", system-ui, sans-serif`;
    const w = Math.min(canvas.width - 8, g.measureText(name).width + 28);
    const x = (canvas.width - w) / 2;
    roundRect(g, x, 8, w, 40, 20);
    g.fillStyle = self ? "rgba(58,160,255,0.95)" : "rgba(28,52,96,0.88)";
    g.fill();
    g.strokeStyle = "rgba(140,200,255,0.9)"; g.lineWidth = 2; g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(name, canvas.width / 2, 29, canvas.width - 30);
    tex.needsUpdate = true;
  }
}

interface Bubble { s: ReturnType<typeof makeCanvasSprite>; key: string | null; until: number }

export class ChatBubbles {
  private pool: Bubble[] = [];
  constructor(scene: THREE.Scene, size = 8) {
    for (let i = 0; i < size; i++) {
      const s = makeCanvasSprite(512, 96);
      s.sprite.scale.set(3.4, 0.64, 1);
      scene.add(s.sprite);
      this.pool.push({ s, key: null, until: 0 });
    }
  }

  show(key: string, text: string, now: number) {
    let b = this.pool.find((p) => p.key === key) ?? this.pool.find((p) => p.until < now) ?? this.pool.sort((a, c) => a.until - c.until)[0];
    b.key = key; b.until = now + 5000;
    const { ctx: g, canvas, tex } = b.s;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.font = `600 30px "Be Vietnam Pro", system-ui, sans-serif`;
    const t = text.length > 34 ? text.slice(0, 33) + "…" : text;
    const w = Math.min(canvas.width - 8, g.measureText(t).width + 36);
    roundRect(g, (canvas.width - w) / 2, 10, w, 60, 16);
    g.fillStyle = "#ffd75e"; g.fill();
    g.beginPath(); g.moveTo(canvas.width / 2 - 10, 70); g.lineTo(canvas.width / 2, 86); g.lineTo(canvas.width / 2 + 10, 70); g.fill();
    g.fillStyle = "#2a2116"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(t, canvas.width / 2, 41);
    tex.needsUpdate = true;
  }

  update(now: number, pos: (key: string) => { x: number; z: number } | null) {
    for (const b of this.pool) {
      if (!b.key || b.until < now) { b.s.sprite.visible = false; continue; }
      const p = pos(b.key);
      if (!p) { b.s.sprite.visible = false; continue; }
      b.s.sprite.visible = true;
      b.s.sprite.position.set(p.x, 2.9, p.z);
    }
  }
}
