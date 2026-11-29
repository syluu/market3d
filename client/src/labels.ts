import * as THREE from "three";
import { BUBBLE_H, BUBBLE_W, LABEL_H, LABEL_Y, bubbleYAbove } from "./stallLayout.ts";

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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false, map: tex, transparent: true, depthWrite: false }));
  sprite.renderOrder = 10;
  sprite.visible = false;
  return { canvas, tex, sprite, ctx: canvas.getContext("2d")! };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** self: chính mình · other: người khác · faded: người bán vắng (người ngồi tĩnh) · sign: bảng "Chủ sạp đang dạo chợ". */
export type LabelStyle = "self" | "other" | "faded" | "sign";

export interface LabelEntry {
  key: string;
  name: string;
  x: number;
  z: number;
  dist: number;
  self?: boolean;
  /** Độ cao tâm nhãn (mặc định LABEL_Y = 2.25 m, trên đầu người đứng). */
  y?: number;
  /** Hạ nhãn mặc định xuống chừng này (m): người ngồi bệt / nằm. Vẫn có depth test như người đứng. */
  drop?: number;
  /** Nâng cả nhãn lên chừng này (m): người đứng trên sân khấu. */
  lift?: number;
  style?: LabelStyle;
}


interface Slot { s: ReturnType<typeof makeCanvasSprite>; key: string | null; drawn: string }

export class NameLabels {
  private slots: Slot[] = [];
  /** Nền + viền quanh tên (cài đặt admin nameTagBox). Tắt: chỉ chữ có viền chữ tối. Bảng "đang dạo" (sign) luôn có nền. */
  private boxed = true;
  constructor(scene: THREE.Scene, private max = 14, private radius = 22) {
    for (let i = 0; i < max; i++) {
      const s = makeCanvasSprite(256, 56);
      s.sprite.scale.set(1.9, LABEL_H, 1);
      scene.add(s.sprite);
      this.slots.push({ s, key: null, drawn: "" });
    }
  }

  /** Bật / tắt nền + viền tên: vẽ lại mọi nhãn đang hiện ở lần update kế tiếp. */
  setBoxed(v: boolean) {
    if (v === this.boxed) return;
    this.boxed = v;
    for (const sl of this.slots) sl.drawn = "";
  }

  /** people: danh sách đã có khoảng cách; selfKey luôn được hiển thị. */
  update(people: LabelEntry[]) {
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
      if (!sl) { sl = this.slots.find((x) => x.key === null)!; sl.key = p.key; sl.drawn = ""; }
      const style: LabelStyle = p.style ?? (p.self ? "self" : "other");
      const sig = `${style}|${p.name}`;
      if (sl.drawn !== sig) { this.draw(sl, p.name, style); sl.drawn = sig; } // chữ đổi (vd. thêm "· Chủ sạp") → vẽ lại
      sl.s.sprite.visible = true;
      // Nhãn người ngồi và bảng "đang dạo" ở trong sạp, sau quầy, diềm mái và dây đèn: vẽ đè lên (bỏ depth test)
      // nên luôn thấy. Độ cao của chúng (seatedLabelY trong stallLayout.ts) tránh che chữ trên biển tên.
      sl.s.sprite.material.depthTest = p.y === undefined;
      sl.s.sprite.position.set(p.x, (p.y ?? LABEL_Y - (p.drop ?? 0)) + (p.lift ?? 0), p.z);
    }
  }

  private draw(sl: Slot, name: string, style: LabelStyle) {
    const { ctx: g, canvas, tex } = sl.s;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.font = `600 ${style === "sign" ? 22 : 26}px "Be Vietnam Pro", system-ui, sans-serif`;
    if (!this.boxed && style !== "sign") {
      // Không nền: chữ có viền tối mảnh để đọc được trên mọi nền (trời, mái sạp, sàn sáng). Mình: chữ xanh nhạt.
      g.textAlign = "center"; g.textBaseline = "middle";
      g.lineJoin = "round";
      g.lineWidth = 4;
      g.strokeStyle = style === "faded" ? "rgba(20,24,32,0.45)" : "rgba(12,16,26,0.85)";
      g.strokeText(name, canvas.width / 2, 29, canvas.width - 30);
      g.fillStyle = style === "self" ? "#9fd4ff" : style === "faded" ? "rgba(255,255,255,0.7)" : "#fff";
      g.fillText(name, canvas.width / 2, 29, canvas.width - 30);
      tex.needsUpdate = true;
      return;
    }
    const w = Math.min(canvas.width - 8, g.measureText(name).width + 28);
    const x = (canvas.width - w) / 2;
    roundRect(g, x, 8, w, 40, style === "sign" ? 8 : 20);
    g.fillStyle = { self: "rgba(58,160,255,0.95)", other: "rgba(28,52,96,0.88)", faded: "rgba(70,78,92,0.55)", sign: "rgba(242,179,61,0.95)" }[style];
    g.fill();
    g.strokeStyle = style === "sign" ? "rgba(120,80,20,0.9)" : style === "faded" ? "rgba(200,210,225,0.5)" : "rgba(140,200,255,0.9)";
    g.lineWidth = 2; g.stroke();
    g.fillStyle = style === "sign" ? "#3a2a10" : style === "faded" ? "rgba(255,255,255,0.75)" : "#fff";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(name, canvas.width / 2, 29, canvas.width - 30);
    tex.needsUpdate = true;
  }
}

interface Bubble { s: ReturnType<typeof makeCanvasSprite>; key: string | null; until: number }

/** Vị trí người đang chat; labelY = tâm nhãn tên của họ (bỏ trống = người đứng, LABEL_Y). */
export interface BubbleAnchor { x: number; z: number; labelY?: number }

/**
 * Bong bóng chat của MỌI người vẽ đè lên cảnh (không depth test, renderOrder trên nhãn tên): lời chat chỉ hiện 5 giây,
 * bị sạp, mái hay người khác che là mất luôn. Bong bóng nằm ngay trên nhãn tên, nên người ngồi trong sạp
 * (nhãn đã được đặt tránh biển tên) có bong bóng ngay trên nhãn, đè lên sạp.
 */

export class ChatBubbles {
  private pool: Bubble[] = [];
  constructor(scene: THREE.Scene, size = 8) {
    for (let i = 0; i < size; i++) {
      const s = makeCanvasSprite(512, 96);
      s.sprite.scale.set(BUBBLE_W, BUBBLE_H, 1);
      s.sprite.material.depthTest = false;
      s.sprite.renderOrder = 11;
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

  update(now: number, pos: (key: string) => BubbleAnchor | null) {
    for (const b of this.pool) {
      if (!b.key || b.until < now) { b.s.sprite.visible = false; continue; }
      const p = pos(b.key);
      if (!p) { b.s.sprite.visible = false; continue; }
      b.s.sprite.visible = true;
      b.s.sprite.position.set(p.x, bubbleYAbove(p.labelY ?? LABEL_Y), p.z);
    }
  }
}
