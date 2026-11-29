import * as THREE from "three";
import { DONATION_GATE } from "../../shared/config.ts";
import { donationStageSpot } from "../../shared/stage.ts";
import type { Donation } from "../../shared/settings.ts";
import { Parts, unit } from "./meshParts.ts";
import { h, openModal } from "./modal.ts";
import { slideImageUrl } from "./stageScreen.ts";

/**
 * Hòm công đức (chỉ dựng khi admin bật settings.donation): hai hòm lớn sơn son, viền vàng, bảng chữ trên cao —
 * một cái cạnh sân khấu (donationStageSpot), một cái đối diện bàn thờ Thần Tài ở đầu chợ (DONATION_GATE).
 * Bấm vào hòm (thử tia với hộp bao) → popup ảnh QR + thông điệp.
 *
 * Chi phí: 3 draw call mỗi hòm (khối gộp màu đỉnh, bảng chữ trên cao, chữ "CÔNG ĐỨC" mặt trước); geometry và
 * texture dùng chung cho cả hai hòm.
 */

const RED = 0xa3141c, RED_DARK = 0x7a0d12, GOLD = 0xe8b13a, GOLD_DARK = 0xb8862a, STONE = 0x6d6560;
/** Mặt trên thân hòm. */
const TOP = 1.45;
/** Bảng chữ trên cao (tâm). */
const SIGN_Y = 2.55;
/** Hộp bao (local) để bấm chọn: rộng hơn hòm một chút cho dễ bấm. */
const PICK_BOX = new THREE.Box3(new THREE.Vector3(-0.95, 0, -0.7), new THREE.Vector3(0.95, SIGN_Y + 0.5, 0.7));

export interface DonationBoxes {
  group: THREE.Group;
  /** Tia (thế giới) trúng một trong hai hòm thì trả khoảng cách, không thì null. */
  hit(ray: THREE.Ray): number | null;
  dispose(): void;
}

function body(): THREE.BufferGeometry {
  const P = new Parts();
  P.box(STONE, [0, 0.08, 0], [1.6, 0.16, 1.2]); // bệ
  P.box(RED, [0, 0.16 + (TOP - 0.16) / 2, 0], [1.35, TOP - 0.16, 0.95]); // thân
  for (const y of [0.24, TOP - 0.05]) P.box(GOLD, [0, y, 0], [1.41, 0.1, 1.01]); // đai vàng trên / dưới
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(GOLD_DARK, [sx * 0.68, 0.16 + (TOP - 0.16) / 2, sz * 0.48], [0.07, TOP - 0.16, 0.07]); // nẹp góc
  // Nắp: mặt đỏ thẫm, khe bỏ tiền màu tối, viền vàng quanh khe
  P.box(RED_DARK, [0, TOP + 0.04, 0], [1.45, 0.08, 1.05]);
  P.box(GOLD, [0, TOP + 0.085, 0], [0.7, 0.02, 0.18]);
  P.box(0x16100e, [0, TOP + 0.095, 0], [0.56, 0.02, 0.07]);
  // Khung chữ mặt trước (chữ là mesh riêng) và ổ khóa nhỏ
  P.box(GOLD, [0, 0.86, 0.48], [1.08, 0.58, 0.02]);
  P.add(unit.cyl(12), GOLD, [0, 0.42, 0.485], [Math.PI / 2, 0, 0], [0.16, 0.03, 0.16]);
  // Hai cột vàng đỡ bảng chữ trên cao, mái nhỏ trên bảng
  for (const s of [-1, 1]) {
    P.add(unit.cyl(8), GOLD_DARK, [s * 0.62, (TOP + SIGN_Y) / 2 + 0.05, -0.3], [0, 0, 0], [0.07, SIGN_Y - TOP + 0.1, 0.07]);
    P.add(unit.ico(1), GOLD, [s * 0.88, SIGN_Y + 0.38, -0.3], [0, 0, 0], [0.12, 0.12, 0.12]);
  }
  P.box(RED_DARK, [0, SIGN_Y, -0.32], [1.75, 0.62, 0.06]); // lưng bảng
  P.box(RED, [0, SIGN_Y + 0.38, -0.3], [1.9, 0.08, 0.2], [0.15, 0, 0]); // mái bảng
  P.box(GOLD, [0, SIGN_Y + 0.43, -0.3], [1.8, 0.04, 0.05]);
  return P.build()!;
}

function textTexture(w: number, hgt: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = hgt;
  draw(cv.getContext("2d")!);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Chữ vừa khung: giảm cỡ chữ tới khi lọt bề ngang. */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number) {
  let s = size;
  do g.font = `700 ${s}px 'Be Vietnam Pro', system-ui, sans-serif`; while (g.measureText(text).width > maxW && (s -= 2) > 12);
  g.fillText(text, x, y);
}

export function buildDonationBoxes(rows: number, title: string): DonationBoxes {
  const geo = body();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const signTex = textTexture(512, 176, (g) => {
    g.fillStyle = "#8e1016"; g.fillRect(0, 0, 512, 176);
    g.strokeStyle = "#e8b13a"; g.lineWidth = 6; g.strokeRect(6, 6, 500, 164);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffd36b"; fitText(g, title.toUpperCase(), 256, 70, 470, 54);
    g.fillStyle = "#ffe9b0"; fitText(g, "Bấm vào hòm để xem mã QR ủng hộ", 256, 134, 470, 26);
  });
  const frontTex = textTexture(256, 128, (g) => {
    g.fillStyle = "#8e1016"; g.fillRect(0, 0, 256, 128);
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffd36b";
    fitText(g, "CÔNG ĐỨC", 128, 50, 236, 48);
    g.font = "700 30px 'Be Vietnam Pro', system-ui, sans-serif"; g.fillText("♥", 128, 98);
  });
  // Chữ tự sáng nhẹ để buổi tối vẫn đọc được.
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const frontMat = new THREE.MeshBasicMaterial({ map: frontTex });
  const signGeo = new THREE.PlaneGeometry(1.66, 0.57);
  const frontGeo = new THREE.PlaneGeometry(1.0, 0.5);

  const group = new THREE.Group();
  group.name = "donation";
  const spots = [donationStageSpot(rows), DONATION_GATE];
  const boxes = spots.map((p) => {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.yaw;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, SIGN_Y, -0.24); // trước hai cột đỡ (cột không che chữ)
    const front = new THREE.Mesh(frontGeo, frontMat);
    front.position.set(0, 0.86, 0.492);
    g.add(m, sign, front);
    group.add(g);
    return g;
  });

  const _box = new THREE.Box3();
  const _hit = new THREE.Vector3();
  return {
    group,
    hit(ray) {
      let best: number | null = null;
      for (const b of boxes) {
        _box.copy(PICK_BOX).applyMatrix4(b.matrixWorld);
        if (!ray.intersectBox(_box, _hit)) continue;
        const d = _hit.distanceTo(ray.origin);
        if (best === null || d < best) best = d;
      }
      return best;
    },
    dispose() {
      group.removeFromParent();
      geo.dispose(); mat.dispose();
      signGeo.dispose(); frontGeo.dispose();
      signTex.dispose(); frontTex.dispose();
      signMat.dispose(); frontMat.dispose();
    },
  };
}

/** Popup hòm công đức: ảnh QR (bấm mở ảnh gốc ở tab mới để lưu / quét) + thông điệp. */
export function openDonationPopup(d: Donation, imageBase: string) {
  const m = openModal(d.title);
  const url = slideImageUrl(d.image, imageBase);
  m.body.classList.add("donation");
  if (url) {
    m.body.append(h("a", { href: url, target: "_blank", rel: "noopener", class: "donation-qr", title: "Mở ảnh gốc" },
      h("img", { src: url, alt: "Mã QR ủng hộ" })));
  }
  if (d.message) m.body.append(h("p", { class: "donation-msg" }, d.message));
  m.body.append(h("p", { class: "muted donation-note" }, "Quét mã QR bằng app ngân hàng / ví điện tử để ủng hộ. Xin cảm ơn tấm lòng của bạn!"));
}
