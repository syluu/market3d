import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STREET_BANNER_COLORS, type StreetBanner, type StreetBanners } from "../../shared/settings.ts";
import { slideImageUrl } from "./stageScreen.ts";
import {
  POLE_H, POLE_X, STAGE_H, STAGE_W, STREET_H, STREET_W, STREET_Y, placeStageBanner, placeStreetBanners,
} from "./streetBannerLayout.ts";

/**
 * Băng rôn do admin đặt (tab Thông báo → Băng rôn): căng ngang lối đi chợ giữa hai cột (đọc được cả hai chiều đi) và
 * một tấm lớn trên nóc sân khấu. Mỗi băng rôn: một canvas vẽ nền + viền + ảnh + chữ → CanvasTexture; ảnh tải sau thì vẽ lại.
 * Chi phí: mỗi băng rôn ngang 2 mặt (2 draw call) + cột/dây gộp chung 1 draw call; texture 1536×212 (~1.7 MB GPU kể cả mipmap).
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

  /** Một tấm băng rôn: canvas + texture; ảnh tải xong thì vẽ lại. */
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

  // ---- Ngang lối đi: hai cột, dây căng, tấm vải hai mặt ----
  const placed = placeStreetBanners(cfg, rows);
  if (placed.length) {
    const metal = new THREE.MeshLambertMaterial({ color: 0x8d949c });
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, POLE_H, 8).translate(0, POLE_H / 2, 0);
    const capGeo = new THREE.SphereGeometry(0.14, 8, 6).translate(0, POLE_H + 0.08, 0);
    const cableGeo = new THREE.BoxGeometry(2 * POLE_X, 0.03, 0.03);
    const parts: THREE.BufferGeometry[] = [];
    for (const { z } of placed) {
      for (const s of [-1, 1]) {
        parts.push(poleGeo.clone().translate(s * POLE_X, 0, z), capGeo.clone().translate(s * POLE_X, 0, z));
      }
      parts.push(cableGeo.clone().translate(0, STREET_Y + STREET_H / 2 + 0.12, z));
      parts.push(cableGeo.clone().translate(0, STREET_Y - STREET_H / 2 - 0.05, z));
    }
    const merged = mergeGeometries(parts)!;
    for (const p of [...parts, poleGeo, capGeo, cableGeo]) p.dispose();
    const frame = new THREE.Mesh(merged, metal);
    frame.castShadow = true;
    group.add(frame);
    disposables.push(merged, metal);

    const plane = new THREE.PlaneGeometry(STREET_W, STREET_H);
    disposables.push(plane);
    const [cw, ch] = quality === "high" ? [1536, 212] : [1024, 141];
    for (const { item, z } of placed) {
      const mat = new THREE.MeshBasicMaterial({ map: makeTexture(item, cw, ch, true) });
      disposables.push(mat);
      // Mặt quay về cổng (người đi vào thấy) và mặt quay về sân khấu (người đi ra thấy): cùng texture, chữ đều đúng chiều.
      const front = new THREE.Mesh(plane, mat);
      front.position.set(0, STREET_Y, z - 0.012);
      front.rotation.y = Math.PI;
      const back = new THREE.Mesh(plane, mat);
      back.position.set(0, STREET_Y, z + 0.012);
      group.add(front, back);
    }
  }

  // ---- Trên nóc sân khấu: tấm lớn có khung đen và hai chân đứng trên mái ----
  const st = placeStageBanner(cfg, rows, roofY);
  if (st) {
    const [cw, ch] = quality === "high" ? [2048, 307] : [1280, 192];
    const mat = new THREE.MeshBasicMaterial({ map: makeTexture(st.item, cw, ch, false) });
    const plane = new THREE.PlaneGeometry(STAGE_W, STAGE_H);
    const face = new THREE.Mesh(plane, mat);
    face.position.set(st.x, st.y, st.z - 0.08);
    face.rotation.y = Math.PI;
    const dark = new THREE.MeshLambertMaterial({ color: 0x15171b });
    const backing = new THREE.Mesh(new THREE.BoxGeometry(STAGE_W + 0.3, STAGE_H + 0.3, 0.12), dark);
    backing.position.set(st.x, st.y, st.z);
    const legs = mergeGeometries([-1, 1].map((s) =>
      new THREE.BoxGeometry(0.25, st.y - STAGE_H / 2 - roofY + 0.1, 0.25).translate(st.x + s * STAGE_W * 0.35, (st.y - STAGE_H / 2 + roofY) / 2, st.z + 0.25)))!; // chân đứng trên mép trước mái
    const legMesh = new THREE.Mesh(legs, dark);
    group.add(face, backing, legMesh);
    disposables.push(mat, plane, dark, backing.geometry, legs);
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
