import * as THREE from "three";
import type { GateTheme } from "../../shared/settings.ts";

/**
 * Texture duy nhất của cổng chào (1 canvas): bảng tên lớn trên xà ngang và 2 câu đối dọc trên mặt cột.
 * Bảng tên và câu đối nằm chung một mesh, nên mọi chữ của cổng chỉ tốn 1 draw call.
 *
 *   ┌──────────────── 1024 × 150 (bảng tên, tỉ lệ 6.83 : 1) ────────────────┐
 *   ├── câu đối A (384 × 110, xoay ngang) ──┬── câu đối B (xoay ngang) ──┬ (trống) ┤
 *
 * Câu đối là dải dọc 110 × 384 nhưng được vẽ XOAY NGANG trong atlas (gate.ts xoay lại UV), nên atlas chỉ cao 280 thay vì
 * 560. Mọi số đo nhân với K (1.5) khi vẽ để chữ nét hơn: canvas 1536 × 420 ≈ 3.4 MB trên GPU kể cả mipmap
 * (trước đây 1536 × 840 ≈ 6.9 MB, phần lớn để trống).
 */
const K = 1.5;
export const ATLAS_W = 1024 * K, ATLAS_H = 280 * K;
/** Vùng trên atlas theo pixel (chưa nhân K): x, y, w, h. */
export const TITLE_RECT = { x: 0, y: 0, w: 1024, h: 150 } as const;
/** Kích thước một câu đối khi dựng (dọc): rộng × cao. */
export const SCROLL_SIZE = { w: 110, h: 384 } as const;
/** Vùng câu đối trên atlas (đã xoay ngang: w = SCROLL_SIZE.h, h = SCROLL_SIZE.w). */
export const SCROLL_RECTS = [{ x: 0, y: 165, w: 384, h: 110 }, { x: 400, y: 165, w: 384, h: 110 }] as const;

interface ThemeStyle {
  bg: [string, string];
  border: string;
  inner: string;
  title: string;
  sub: string;
  subtitle: string;
  scrollBg: string;
  scrollBorder: string;
  scrollText: string;
  scrolls: [string, string];
  motif: (g: CanvasRenderingContext2D, w: number, h: number) => void;
}

const FONT = '"Be Vietnam Pro", system-ui, sans-serif';

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function snowflake(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = "rgba(255,255,255,0.85)";
  g.lineWidth = r * 0.16;
  g.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(0, -r);
    g.moveTo(0, -r * 0.55); g.lineTo(-r * 0.25, -r * 0.8);
    g.moveTo(0, -r * 0.55); g.lineTo(r * 0.25, -r * 0.8);
    g.stroke();
  }
  g.restore();
}

function blossom(g: CanvasRenderingContext2D, x: number, y: number, r: number, petal: string) {
  g.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
    g.beginPath();
    g.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.48, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#c0392b";
  g.beginPath(); g.arc(x, y, r * 0.25, 0, Math.PI * 2); g.fill();
}

const STYLES: Record<GateTheme, ThemeStyle> = {
  default: {
    bg: ["#16233a", "#0e1726"], border: "#3fd0e6", inner: "rgba(63,208,230,0.35)", title: "#ffffff", sub: "#7fe6f5",
    subtitle: "CHÀO MỪNG QUÝ KHÁCH", scrollBg: "#16233a", scrollBorder: "#3fd0e6", scrollText: "#ffffff",
    scrolls: ["MUA SẮM VUI VẺ", "CHÀO MỪNG QUÝ KHÁCH"],
    motif: (g, w, h) => {
      g.fillStyle = "rgba(63,208,230,0.9)";
      for (const s of [-1, 1]) {
        const cx = w / 2 + s * w * 0.4;
        for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(cx + s * i * 22, h * 0.5, 6 - i * 1.5, 0, Math.PI * 2); g.fill(); }
      }
    },
  },
  christmas: {
    bg: ["#b3141f", "#7d0a12"], border: "#f4c64e", inner: "rgba(255,255,255,0.5)", title: "#ffffff", sub: "#ffe08a",
    subtitle: "GIÁNG SINH AN LÀNH", scrollBg: "#1e6b45", scrollBorder: "#f4c64e", scrollText: "#ffffff",
    scrolls: ["GIÁNG SINH AN LÀNH", "NĂM MỚI HẠNH PHÚC"],
    motif: (g, w, h) => {
      for (const [fx, fy, r] of [[0.07, 0.3, 20], [0.12, 0.72, 13], [0.93, 0.3, 20], [0.88, 0.72, 13], [0.03, 0.75, 9], [0.97, 0.75, 9]] as const) {
        snowflake(g, w * fx, h * fy, r * K);
      }
    },
  },
  tet: {
    bg: ["#c8102e", "#8e0b1f"], border: "#f5c542", inner: "rgba(245,197,66,0.55)", title: "#ffd75e", sub: "#fff1c1",
    subtitle: "CHÚC MỪNG NĂM MỚI", scrollBg: "#c8102e", scrollBorder: "#f5c542", scrollText: "#ffd75e",
    scrolls: ["AN KHANG THỊNH VƯỢNG", "VẠN SỰ NHƯ Ý"],
    motif: (g, w, h) => {
      for (const [fx, fy, r, c] of [
        [0.06, 0.34, 15, "#ffd23f"], [0.105, 0.68, 11, "#ff9ec0"], [0.04, 0.74, 8, "#ffd23f"],
        [0.94, 0.34, 15, "#ff9ec0"], [0.895, 0.68, 11, "#ffd23f"], [0.96, 0.74, 8, "#ff9ec0"],
      ] as const) blossom(g, w * fx, h * fy, r * K, c);
    },
  },
  midautumn: {
    bg: ["#232a66", "#141a45"], border: "#f2c14e", inner: "rgba(242,193,78,0.45)", title: "#ffe9a8", sub: "#ffd27a",
    subtitle: "VUI TẾT TRUNG THU", scrollBg: "#232a66", scrollBorder: "#f2c14e", scrollText: "#ffe9a8",
    scrolls: ["TRĂNG RẰM SÁNG TỎ", "ĐOÀN VIÊN ẤM ÁP"],
    motif: (g, w, h) => {
      for (const [fx, fy, r] of [[0.06, 0.3, 14], [0.11, 0.7, 9], [0.035, 0.72, 6], [0.94, 0.3, 14], [0.89, 0.7, 9], [0.965, 0.72, 6]] as const) {
        star(g, w * fx, h * fy, r * K, "#ffd75e");
      }
    },
  },
};

/** Chữ vừa với bề ngang maxW: giảm cỡ chữ cho tới khi vừa. */
function fitFont(g: CanvasRenderingContext2D, text: string, size: number, maxW: number, min: number): number {
  let s = size;
  do { g.font = `700 ${s}px ${FONT}`; s -= 2; } while (g.measureText(text).width > maxW && s > min);
  return s + 2;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Vẽ atlas của cổng cho một chủ đề và tên cổng. */
export function gateTexture(theme: GateTheme, title: string): THREE.CanvasTexture {
  const st = STYLES[theme];
  const c = document.createElement("canvas");
  c.width = ATLAS_W; c.height = ATLAS_H;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";

  // ---- Bảng tên ----
  const T = { x: TITLE_RECT.x * K, y: TITLE_RECT.y * K, w: TITLE_RECT.w * K, h: TITLE_RECT.h * K };
  const grad = g.createLinearGradient(0, T.y, 0, T.y + T.h);
  grad.addColorStop(0, st.bg[0]); grad.addColorStop(1, st.bg[1]);
  g.fillStyle = grad;
  g.fillRect(T.x, T.y, T.w, T.h);
  g.lineWidth = 9 * K;
  g.strokeStyle = st.border;
  roundRect(g, T.x + 7 * K, T.y + 7 * K, T.w - 14 * K, T.h - 14 * K, 14 * K);
  g.stroke();
  g.lineWidth = 2 * K;
  g.strokeStyle = st.inner;
  roundRect(g, T.x + 19 * K, T.y + 19 * K, T.w - 38 * K, T.h - 38 * K, 8 * K);
  g.stroke();
  st.motif(g, T.w, T.h);
  // Tên (to) + dòng phụ theo chủ đề (nhỏ, giãn chữ).
  g.fillStyle = st.title;
  g.shadowColor = "rgba(0,0,0,0.35)";
  g.shadowBlur = 6 * K;
  g.shadowOffsetY = 3 * K;
  fitFont(g, title, 78 * K, T.w * 0.74, 28 * K);
  g.fillText(title, T.x + T.w / 2, T.y + T.h * 0.44);
  g.shadowColor = "transparent";
  g.fillStyle = st.sub;
  g.font = `700 ${21 * K}px ${FONT}`;
  const sub = st.subtitle.split("").join(String.fromCharCode(8202)); // giãn chữ bằng hair space
  g.fillText(sub, T.x + T.w / 2, T.y + T.h * 0.8);

  // ---- Câu đối dọc: mỗi chữ một dòng; vẽ trong hệ toạ độ xoay −90° (đầu câu đối ở mép trái vùng atlas) ----
  SCROLL_RECTS.forEach((r, i) => {
    g.save();
    g.translate(r.x * K, (r.y + r.h) * K);
    g.rotate(-Math.PI / 2);
    const x = 0, y = 0, w = SCROLL_SIZE.w * K, h = SCROLL_SIZE.h * K;
    g.fillStyle = st.scrollBg;
    g.fillRect(x, y, w, h);
    g.lineWidth = 5 * K;
    g.strokeStyle = st.scrollBorder;
    g.strokeRect(x + 5 * K, y + 5 * K, w - 10 * K, h - 10 * K);
    const words = st.scrolls[i].split(" ");
    const lineH = Math.min(70 * K, (h - 40 * K) / words.length);
    g.fillStyle = st.scrollText;
    const y0 = y + h / 2 - (lineH * (words.length - 1)) / 2;
    words.forEach((word, k) => {
      fitFont(g, word, Math.min(40 * K, lineH * 0.7), w - 24 * K, 12 * K);
      g.fillText(word, x + w / 2, y0 + k * lineH);
    });
    g.restore();
  });

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** UV (0..1, gốc dưới-trái như three.js) của một vùng atlas tính bằng pixel chưa nhân K. */
export function rectUv(r: { x: number; y: number; w: number; h: number }) {
  const W = ATLAS_W / K, H = ATLAS_H / K;
  return { u0: r.x / W, u1: (r.x + r.w) / W, v0: 1 - (r.y + r.h) / H, v1: 1 - r.y / H };
}
