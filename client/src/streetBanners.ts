import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STREET_BANNER_COLORS, type StreetBanner, type StreetBanners } from "../../shared/settings.ts";
import { slideImageUrl } from "./stageScreen.ts";
import { CLOTH_SAG, bannerPlacements, type BannerPlacement } from "./streetBannerLayout.ts";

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
  /** Mỗi khung hình (giây): vải bay theo gió. */
  update(t: number): void;
  dispose(): void;
}

/**
 * Vật liệu vải: MeshBasicMaterial (chữ luôn rõ, không phụ thuộc đèn) + vertex shader làm vải võng giữa các sào, gợn và bay
 * theo gió (mép trên buộc dây nên ít bay, mép dưới bay nhiều, chỗ buộc ở sào đứng yên), và tô sáng / tối theo độ dốc nếp vải
 * để nhìn ra nếp dù không có đèn. Toạ độ trong shader là toạ độ của tấm phẳng: x dọc băng rôn, y lên, z pháp tuyến.
 */
function clothMaterial(map: THREE.Texture, w: number, h: number, spans: number, seed: number) {
  const uniforms = {
    uTime: { value: 0 }, uW: { value: w }, uH: { value: h }, uSpans: { value: spans }, uSag: { value: CLOTH_SAG }, uSeed: { value: seed },
  };
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `uniform float uTime, uW, uH, uSpans, uSag, uSeed;\nvarying float vShade;\n${sh.vertexShader}`.replace(
      "#include <begin_vertex>",
      `vec3 transformed = vec3(position);
      float u = position.x / uW + 0.5;
      float v = position.y / uH + 0.5;
      float pin = abs(sin(3.14159265 * u * uSpans));
      transformed.y -= uSag * pin;
      float free = pin * (0.3 + 0.7 * (1.0 - v));
      float a1 = position.x * 0.9 - uTime * 1.7 + uSeed;
      float a2 = position.x * 2.1 + v * 2.4 - uTime * 2.6 + uSeed * 1.7;
      float a3 = position.x * 4.3 - uTime * 3.9 + uSeed * 0.6;
      // Gió đẩy vải phồng nhẹ ra phía trước + sóng chạy dọc băng rôn + gợn nhỏ ở mép dưới.
      transformed.z += free * (0.12 + 0.15 * sin(a1) + 0.05 * sin(a2) + 0.025 * (1.0 - v) * sin(a3));
      transformed.y += free * 0.02 * sin(a2);
      float slope = free * (0.135 * cos(a1) + 0.105 * cos(a2) + 0.1075 * (1.0 - v) * cos(a3));
      vShade = clamp(1.0 - slope * 2.6, 0.62, 1.15);`,
    );
    sh.fragmentShader = `varying float vShade;\n${sh.fragmentShader}`.replace(
      "#include <map_fragment>", "#include <map_fragment>\n  diffuseColor.rgb *= vShade;");
  };
  return { mat, uniforms };
}

/** Thanh mảnh nối hai điểm (dây buộc, dây căng): hộp dài dọc đoạn a→b. */
function segment(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(t, t, len);
  g.lookAt(new THREE.Vector3().subVectors(b, a));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** Sào tre + dây căng trên đầu (võng như mép vải) + dây buộc góc vải và các nút buộc dọc mép trên. */
function clothRigging(p: BannerPlacement): { poles: THREE.BufferGeometry[]; ropes: THREE.BufferGeometry[] } {
  const poles = p.poles!;
  const nx = Math.sin(p.rotY);
  const top = p.y + p.h / 2, bottom = p.y - p.h / 2;
  const back = -nx * 0.06; // sào, dây ở sau mặt vải một chút
  const z0 = poles[0].z, z1 = poles[poles.length - 1].z, spans = poles.length - 1;
  const sagAt = (z: number) => CLOTH_SAG * Math.abs(Math.sin((Math.PI * spans * (z - z0)) / (z1 - z0)));
  const ropeY = (z: number) => top + 0.1 - sagAt(z);
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const poleGeo: THREE.BufferGeometry[] = poles.map((q) => {
    const hgt = top + 0.4 - q.fromY;
    return new THREE.CylinderGeometry(0.045, 0.06, hgt, 6).translate(q.x + back, q.fromY + hgt / 2, q.z);
  });
  const ropes: THREE.BufferGeometry[] = [];
  const x = p.x + back;
  // Dây căng: nhiều đoạn ngắn theo đường võng.
  const n = 36;
  for (let i = 0; i < n; i++) {
    const za = z0 + ((z1 - z0) * i) / n, zb = z0 + ((z1 - z0) * (i + 1)) / n;
    ropes.push(segment(P(x, ropeY(za), za), P(x, ropeY(zb), zb), 0.025));
  }
  // Nút buộc mép trên vào dây, cách nhau ~1.3 m.
  const c0 = p.z - p.w / 2, c1 = p.z + p.w / 2;
  for (let z = c0 + 0.3; z < c1; z += 1.3) ropes.push(segment(P(p.x, top - sagAt(z), z), P(x, ropeY(z), z), 0.02));
  // Dây buộc bốn góc vải vào hai sào đầu.
  for (const [cz, pz] of [[c0, z0], [c1, z1]]) {
    ropes.push(segment(P(p.x, top - sagAt(cz), cz), P(x, ropeY(pz), pz), 0.02));
    ropes.push(segment(P(p.x, bottom - sagAt(cz), cz), P(x, bottom + 0.05, pz), 0.02));
  }
  return { poles: poleGeo, ropes };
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
  const clothUniforms: { uTime: { value: number } }[] = [];
  const poleParts: THREE.BufferGeometry[] = [], ropeParts: THREE.BufferGeometry[] = [];
  for (const p of bannerPlacements(cfg, rows, roofY)) {
    const texH = Math.max(64, Math.round((texW * p.h) / p.w));
    // Ô ảnh vuông cao ~ bằng tấm: tấm thấp (≤ 220 px) chỉ cần bản ảnh nhỏ 400 px.
    const map = makeTexture(p.item, texW, texH, texH <= 220);
    if (p.poles) {
      // Băng rôn vải: tấm chia lưới để uốn, không có tấm lưng cứng.
      const { mat: cm, uniforms } = clothMaterial(map, p.w, p.h, p.poles.length - 1, p.x > 0 ? 0 : 2.1);
      const geo = new THREE.PlaneGeometry(p.w, p.h, quality === "high" ? 64 : 32, quality === "high" ? 6 : 3);
      disposables.push(cm, geo);
      const cloth = new THREE.Mesh(geo, cm);
      cloth.position.set(p.x, p.y, p.z);
      cloth.rotation.y = p.rotY;
      cloth.frustumCulled = false; // đỉnh dời trong shader
      group.add(cloth);
      clothUniforms.push(uniforms);
      const r = clothRigging(p);
      poleParts.push(...r.poles);
      ropeParts.push(...r.ropes);
      continue;
    }
    const mat = new THREE.MeshBasicMaterial({ map });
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
  const addMerged = (parts: THREE.BufferGeometry[], mat: THREE.Material, shadow: boolean) => {
    if (!parts.length) return;
    // Box (có index) và Cylinder (có index) gộp được cùng nhau; thuộc tính position / normal / uv giống nhau.
    const g = mergeGeometries(parts)!;
    for (const x of parts) x.dispose();
    disposables.push(g);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow;
    group.add(m);
  };
  if (poleParts.length) {
    const bamboo = new THREE.MeshLambertMaterial({ color: 0xb08a55 });
    const rope = new THREE.MeshLambertMaterial({ color: 0xe8e2d0 });
    disposables.push(bamboo, rope);
    addMerged(poleParts, bamboo, true);
    addMerged(ropeParts, rope, false);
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
    update(t) { for (const u of clothUniforms) u.uTime.value = t; },
    dispose() {
      alive = false;
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
