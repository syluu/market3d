import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STREET_BANNER_COLORS, type StreetBanner, type StreetBanners } from "../../shared/settings.ts";
import { slideImageUrl } from "./stageScreen.ts";
import { bannerPlacements } from "./streetBannerLayout.ts";

/**
 * Băng rôn do admin đặt (tab Thông báo → Băng rôn), 5 chỗ cố định bật / tắt riêng: trên nóc sân khấu, hai bên sân trước
 * sân khấu (thay cờ phướn), trên nóc hai dãy sạp (cao hơn banner sạp). Mỗi tấm: một canvas vẽ nền + viền + ảnh + chữ →
 * CanvasTexture (ảnh tải sau thì vẽ lại), tấm lưng tối và chân đỡ.
 * Chi phí: mỗi tấm 1 mesh mặt + 1 mesh lưng; chân đỡ gộp chung 1 mesh. Texture rộng 2048 px (Cao) / 1280 px (Thấp),
 * cao theo tỉ lệ tấm (≤ ~2.3 MB GPU mỗi tấm kể cả mipmap).
 */

const FONT = '"Be Vietnam Pro", system-ui, sans-serif';

export interface StreetBannerView {
  group: THREE.Group;
  dispose(): void;
}

/** Bản ảnh vừa đủ: ảnh đã upload (`stage/x.webp`) dùng bản nhỏ `_s.webp` cho băng rôn ngang (ô ảnh chỉ ~200 px). */
function bannerImageUrl(image: string, imageBase: string, small: boolean): string | null {
  if (small && /^stage\/[0-9a-f-]+\.webp$/.test(image)) return slideImageUrl(image.replace(/\.webp$/, "_s.webp"), imageBase);
  return slideImageUrl(image, imageBase);
}

/** Cỡ chữ lớn nhất ≤ max sao cho dòng chữ vừa maxW. */
function fitFont(g: CanvasRenderingContext2D, text: string, weight: number, max: number, maxW: number): number {
  let size = max;
  for (; size > 10; size -= 2) {
    g.font = `${weight} ${size}px ${FONT}`;
    if (g.measureText(text).width <= maxW) break;
  }
  return size;
}

/** Vẽ băng rôn: nền màu, viền kép, ảnh (cắt vừa ô vuông / ô trên) và chữ căn giữa phần còn lại. */
export function drawBanner(c: HTMLCanvasElement, item: StreetBanner, img: HTMLImageElement | null) {
  const g = c.getContext("2d")!;
  const w = c.width, h = c.height;
  const col = STREET_BANNER_COLORS[item.color] ?? STREET_BANNER_COLORS[0];
  g.fillStyle = col.bg;
  g.fillRect(0, 0, w, h);
  const pad = Math.round(Math.min(w, h) * 0.07);
  g.strokeStyle = col.line;
  g.lineWidth = Math.max(3, Math.round(pad * 0.25));
  g.strokeRect(pad * 0.5, pad * 0.5, w - pad, h - pad);
  // Ô ảnh vuông bên trái, cao gần bằng băng rôn.
  let tx = pad * 1.4, tw = w - pad * 2.8;
  if (img && img.naturalWidth > 0) {
    const s = h - pad * 2.2;
    const x = pad * 1.4, y = (h - s) / 2;
    const r = img.naturalWidth / img.naturalHeight;
    const [sw, sh] = r > 1 ? [img.naturalHeight, img.naturalHeight] : [img.naturalWidth, img.naturalWidth];
    g.fillStyle = "#fff";
    g.fillRect(x - 4, y - 4, s + 8, s + 8);
    g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, s, s);
    tx = x + s + pad * 1.2;
    tw = w - tx - pad * 1.4;
  }
  const cx = tx + tw / 2;
  g.fillStyle = col.fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const title = item.title.toUpperCase();
  if (item.text) {
    const ts = fitFont(g, title, 800, Math.round(h * 0.4), tw);
    g.font = `800 ${ts}px ${FONT}`;
    if (title) g.fillText(title, cx, h * 0.4);
    const ss = fitFont(g, item.text, 600, Math.round(h * 0.2), tw);
    g.font = `600 ${ss}px ${FONT}`;
    g.fillText(item.text, cx, h * 0.76);
  } else if (title) {
    const ts = fitFont(g, title, 800, Math.round(h * 0.5), tw);
    g.font = `800 ${ts}px ${FONT}`;
    g.fillText(title, cx, h * 0.53);
  }
}

export function buildStreetBanners(
  cfg: StreetBanners, rows: number, imageBase: string, roofY: number, quality: "high" | "low",
): StreetBannerView {
  const group = new THREE.Group();
  group.name = "streetBanners";
  const disposables: { dispose(): void }[] = [];
  let alive = true;

  /** Canvas + texture của một tấm; ảnh tải xong thì vẽ lại. */
  const makeTexture = (item: StreetBanner, w: number, h: number, small: boolean): THREE.CanvasTexture => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    drawBanner(c, item, null);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    disposables.push(tex);
    const url = item.image ? bannerImageUrl(item.image, imageBase, small) : null;
    if (url) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => { if (!alive) return; drawBanner(c, item, img); tex.needsUpdate = true; };
      img.src = url;
    }
    return tex;
  };

  const dark = new THREE.MeshLambertMaterial({ color: 0x15171b });
  disposables.push(dark);
  const legParts: THREE.BufferGeometry[] = [];
  const texW = quality === "high" ? 2048 : 1280;
  for (const p of bannerPlacements(cfg, rows, roofY)) {
    const texH = Math.max(64, Math.round((texW * p.h) / p.w));
    // Ô ảnh vuông cao ~ bằng tấm: tấm thấp (≤ 220 px) chỉ cần bản ảnh nhỏ 400 px.
    const mat = new THREE.MeshBasicMaterial({ map: makeTexture(p.item, texW, texH, texH <= 220) });
    const plane = new THREE.PlaneGeometry(p.w, p.h);
    const backGeo = new THREE.BoxGeometry(p.w + 0.24, p.h + 0.24, 0.1);
    disposables.push(mat, plane, backGeo);
    const nx = Math.sin(p.rotY), nz = Math.cos(p.rotY); // hướng mặt trước
    const face = new THREE.Mesh(plane, mat);
    face.position.set(p.x + nx * 0.06, p.y, p.z + nz * 0.06);
    face.rotation.y = p.rotY;
    const back = new THREE.Mesh(backGeo, dark);
    back.position.set(p.x, p.y, p.z);
    back.rotation.y = p.rotY;
    back.castShadow = true;
    group.add(back, face);
    for (const l of p.legs) {
      const top = p.y - p.h / 2;
      legParts.push(new THREE.BoxGeometry(0.16, top - l.fromY + 0.1, 0.16).translate(l.x - nx * 0.12, (top + l.fromY) / 2, l.z - nz * 0.12));
    }
  }
  if (legParts.length) {
    const legs = mergeGeometries(legParts)!;
    for (const g of legParts) g.dispose();
    disposables.push(legs);
    const m = new THREE.Mesh(legs, dark);
    m.castShadow = true;
    group.add(m);
  }

  return {
    group,
    dispose() {
      alive = false;
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
