import * as THREE from "three";

/**
 * Cộng sáng (như AdditiveBlending) nhưng KHÔNG ghi kênh alpha: chùm đèn, laze, bụi sáng đi qua chỗ màn hình sân khấu
 * được khoét trong suốt (video YouTube / GIF phía sau canvas, stageOverlay.ts) thì phát sáng chồng lên video thay vì làm
 * chỗ đó đục lại thành vệt tối. Ở mọi chỗ khác canvas vốn đục (alpha 1) nên trông y như AdditiveBlending.
 */
export function glowBlend<T extends THREE.Material>(m: T): T {
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}
