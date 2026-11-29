import * as THREE from "three";

/**
 * Hoa văn áo / váy / quần bộ đồ (sọc, chấm bi, caro, hoa, sọc dọc) vẽ bằng shader từ UV, KHÔNG cần texture:
 * chỉ số hoa văn + màu hoa văn là thuộc tính theo instance. Dùng chung cho nhân vật hình hộp và chibi.
 */
export function withPattern<M extends THREE.Material>(m: M, cacheKey: string): M {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
attribute float aPat;
attribute vec3 aPatColor;
attribute vec2 pUv;
varying float vPat;
varying vec3 vPatColor;
varying vec2 vPUv;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vPat = aPat; vPatColor = aPatColor; vPUv = pUv;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
varying float vPat;
varying vec3 vPatColor;
varying vec2 vPUv;
float patMask(vec2 uv, float p) {
  if (p < 0.5) return 0.0;
  if (p < 1.5) return step(0.5, fract(uv.y * 5.0));                    // sọc
  vec2 g = fract(uv * 5.0) - 0.5;
  if (p < 2.5) return 1.0 - step(0.19, length(g));                      // chấm bi
  if (p < 3.5) { vec2 c = step(0.5, fract(uv * 4.0)); return abs(c.x - c.y) * 0.85; } // caro
  if (p > 4.5) return step(0.5, fract(uv.x * 6.0));                     // sọc dọc (đồ tù)
  float a = atan(g.y, g.x);                                             // hoa 5 cánh
  return 1.0 - step(0.15 + 0.11 * cos(5.0 * a), length(g));
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vPatColor, patMask(vPUv, vPat));`);
  };
  m.customProgramCacheKey = () => cacheKey;
  return m;
}

/** Thêm thuộc tính instance cho hoa văn vào geometry (đủ `capacity` instance). */
export function withPatternAttrs(geo: THREE.BufferGeometry, capacity: number) {
  geo.setAttribute("pUv", geo.attributes.uv);
  geo.setAttribute("aPat", new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  geo.setAttribute("aPatColor", new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
  return geo;
}

/** Ghi hoa văn cho instance `i`. */
export function setPattern(geo: THREE.BufferGeometry, i: number, pattern: number, color: THREE.Color) {
  const pat = geo.getAttribute("aPat") as THREE.InstancedBufferAttribute;
  const col = geo.getAttribute("aPatColor") as THREE.InstancedBufferAttribute;
  pat.setX(i, pattern);
  col.setXYZ(i, color.r, color.g, color.b);
  pat.needsUpdate = true;
  col.needsUpdate = true;
}
