import * as THREE from "three";
import { DONATION_GATE } from "../../shared/config.ts";
import { donationStageSpot } from "../../shared/stage.ts";
import { Parts, unit } from "./meshParts.ts";
import { slideImageUrl } from "./stageScreen.ts";
import { vietQrPayload } from "../../shared/vietqr.ts";
import { bankName } from "../../shared/orders.ts";
import type { Donation } from "../../shared/settings.ts";

/**
 * Điểm ủng hộ (chỉ dựng khi admin bật settings.donation):
 *  - cạnh sân khấu (donationStageSpot): bảng QR quyên góp lớn 2.4 × 3 m, sơn son viền vàng, mã QR in thẳng trên bảng;
 *  - đối diện bàn thờ Thần Tài ở đầu chợ (DONATION_GATE): hòm công đức lớn, bảng chữ trên cao.
 * Bấm vào bảng / hòm (thử tia với hộp bao) → popup ủng hộ (donations.ts).
 *
 * Chi phí: bảng QR 2 draw call (khung gộp màu đỉnh, mặt bảng), hòm 3 draw call (khối gộp, bảng chữ, chữ "CÔNG ĐỨC").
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

/** Bảng QR quyên góp cạnh sân khấu: mặt bảng (local) rộng QR_W, cao QR_H, mép dưới QR_BOTTOM; mặt trước +z. */
export const QR_W = 2.4, QR_H = 3.0, QR_BOTTOM = 0.7;
const QR_TOP = QR_BOTTOM + QR_H;
/** Hộp bao (local) bảng QR để bấm chọn. */
const QR_PICK_BOX = new THREE.Box3(new THREE.Vector3(-QR_W / 2 - 0.15, 0, -0.35), new THREE.Vector3(QR_W / 2 + 0.15, QR_TOP + 0.3, 0.35));

/** Khung bảng QR: hai cột son, chân đá, lưng bảng, mái nhỏ viền vàng (một geometry màu đỉnh). */
function qrBoardFrame(): THREE.BufferGeometry {
  const P = new Parts();
  const postX = QR_W / 2 + 0.09;
  for (const s of [-1, 1]) {
    P.box(STONE, [s * postX, 0.12, 0], [0.42, 0.24, 0.6]); // chân đá
    P.box(RED, [s * postX, (QR_TOP + 0.25) / 2, -0.02], [0.14, QR_TOP + 0.25, 0.14]); // cột
    P.add(unit.ico(1), GOLD, [s * postX, QR_TOP + 0.38, -0.02], [0, 0, 0], [0.18, 0.18, 0.18]); // núm vàng đầu cột
  }
  P.box(RED_DARK, [0, QR_BOTTOM + QR_H / 2, -0.06], [QR_W + 0.12, QR_H + 0.12, 0.08]); // lưng bảng
  P.box(GOLD, [0, QR_BOTTOM - 0.06, -0.02], [QR_W + 0.1, 0.06, 0.1]); // nẹp dưới
  P.box(RED, [0, QR_TOP + 0.16, -0.04], [QR_W + 0.6, 0.1, 0.36], [0.12, 0, 0]); // mái
  P.box(GOLD, [0, QR_TOP + 0.22, -0.04], [QR_W + 0.5, 0.04, 0.06]);
  return P.build()!;
}

/** Nội dung mã QR trên bảng: có tài khoản quỹ → VietQR không số tiền (người quét tự nhập); không → ảnh QR admin tải lên. */
export function boardQrPayload(d: Pick<Donation, "payment">): string | null {
  if (!d.payment) return null;
  return vietQrPayload({ bin: d.payment.bank, account: d.payment.account, content: "UNG HO QUY" });
}

/**
 * Tiêu đề trên bảng QR: tiêu đề admin đặt, bỏ chữ "Hòm công đức" (đó là tên cái hòm ở đầu chợ, bảng QR không phải hòm);
 * còn trống thì "QUỸ THIỆN NGUYỆN".
 */
export function qrBoardTitle(title: string): string {
  const t = title.replace(/h[òo]m\s+c[ôo]ng\s+đ[ứu]c/giu, "").replace(/^[\s\-–—:·|]+|[\s\-–—:·|]+$/g, "").trim();
  return (t || "Quỹ thiện nguyện").toUpperCase();
}

/** Mặt bảng QR: tiêu đề, ô trắng chứa mã QR (vẽ sau khi tạo / tải xong), dòng hướng dẫn. */
function qrBoardTexture(d: Donation, imageBase: string): { tex: THREE.CanvasTexture; cancel: () => void } {
  const W = 768, H = 960, Q = 540, qx = (W - Q) / 2, qy = 196;
  let cancelled = false;
  const tex = textTexture(W, H, (g) => {
    g.fillStyle = "#8e1016"; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#e8b13a"; g.lineWidth = 10; g.strokeRect(10, 10, W - 20, H - 20);
    g.lineWidth = 3; g.strokeRect(26, 26, W - 52, H - 52);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffd36b"; fitText(g, qrBoardTitle(d.title), W / 2, 92, W - 100, 64);
    g.fillStyle = "#ffe9b0"; fitText(g, "♥ QUÉT MÃ ĐỂ ỦNG HỘ ♥", W / 2, 158, W - 120, 34);
    g.fillStyle = "#fff"; g.fillRect(qx - 14, qy - 14, Q + 28, Q + 28);
    g.fillStyle = "#8e1016"; fitText(g, "Đang tải mã QR…", W / 2, qy + Q / 2, Q - 40, 30);
    g.fillStyle = "#ffe9b0"; fitText(g, d.payment ? `${bankName(d.payment.bank)} · ${d.payment.account}` : "Quét bằng app ngân hàng / ví điện tử", W / 2, qy + Q + 60, W - 100, 32);
    g.fillStyle = "#ffd36b"; fitText(g, "👆 Bấm vào bảng để ủng hộ có tên trên bảng vinh danh", W / 2, qy + Q + 118, W - 90, 28);
  });
  const cv = tex.image as HTMLCanvasElement;
  const put = (src: CanvasImageSource) => {
    if (cancelled) return;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(qx - 14, qy - 14, Q + 28, Q + 28);
    g.drawImage(src, qx, qy, Q, Q);
    tex.needsUpdate = true;
  };
  const fail = () => {
    if (cancelled) return;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(qx - 14, qy - 14, Q + 28, Q + 28);
    g.fillStyle = "#8e1016"; fitText(g, "Bấm vào bảng để xem mã QR", W / 2, qy + Q / 2, Q - 40, 34);
    tex.needsUpdate = true;
  };
  const payload = boardQrPayload(d);
  if (payload) {
    void import("qrcode").then(async ({ toCanvas }) => {
      const qc = document.createElement("canvas");
      await toCanvas(qc, payload, { width: Q, margin: 1, errorCorrectionLevel: "M" });
      put(qc);
    }).catch(fail);
  } else {
    const url = slideImageUrl(d.image, imageBase);
    if (!url) fail();
    else {
      const img = new Image();
      img.crossOrigin = "anonymous"; // ảnh khác origin cần CORS, nếu không texture không upload được
      img.onload = () => put(img);
      img.onerror = fail;
      img.src = url;
    }
  }
  return { tex, cancel: () => { cancelled = true; } };
}

/**
 * Dựng điểm ủng hộ: cạnh sân khấu là BẢNG QR lớn (thấy và quét được từ xa, bấm vào mở popup ủng hộ), đầu chợ đối diện bàn
 * thờ vẫn là hòm công đức.
 */
export function buildDonationBoxes(rows: number, d: Donation, imageBase: string): DonationBoxes {
  const geo = body();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const signTex = textTexture(512, 176, (g) => {
    g.fillStyle = "#8e1016"; g.fillRect(0, 0, 512, 176);
    g.strokeStyle = "#e8b13a"; g.lineWidth = 6; g.strokeRect(6, 6, 500, 164);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffd36b"; fitText(g, d.title.toUpperCase(), 256, 70, 470, 54);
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
  const place = (p: { x: number; z: number; yaw: number }) => {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.yaw;
    group.add(g);
    return g;
  };

  // Bảng QR cạnh sân khấu.
  const qrFrame = qrBoardFrame();
  const qr = qrBoardTexture(d, imageBase);
  const qrMat = new THREE.MeshBasicMaterial({ map: qr.tex });
  const qrGeo = new THREE.PlaneGeometry(QR_W, QR_H);
  const board = place(donationStageSpot(rows));
  const frameMesh = new THREE.Mesh(qrFrame, mat);
  frameMesh.castShadow = true;
  const face = new THREE.Mesh(qrGeo, qrMat);
  face.position.set(0, QR_BOTTOM + QR_H / 2, -0.015);
  board.add(frameMesh, face);

  // Hòm công đức đầu chợ.
  const box = place(DONATION_GATE);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  const sign = new THREE.Mesh(signGeo, signMat);
  sign.position.set(0, SIGN_Y, -0.24); // trước hai cột đỡ (cột không che chữ)
  const front = new THREE.Mesh(frontGeo, frontMat);
  front.position.set(0, 0.86, 0.492);
  box.add(m, sign, front);

  const targets: [THREE.Group, THREE.Box3][] = [[board, QR_PICK_BOX], [box, PICK_BOX]];
  const _box = new THREE.Box3();
  const _hit = new THREE.Vector3();
  return {
    group,
    hit(ray) {
      let best: number | null = null;
      for (const [g, local] of targets) {
        _box.copy(local).applyMatrix4(g.matrixWorld);
        if (!ray.intersectBox(_box, _hit)) continue;
        const dist = _hit.distanceTo(ray.origin);
        if (best === null || dist < best) best = dist;
      }
      return best;
    },
    dispose() {
      qr.cancel();
      group.removeFromParent();
      geo.dispose(); mat.dispose(); qrFrame.dispose();
      signGeo.dispose(); frontGeo.dispose(); qrGeo.dispose();
      signTex.dispose(); frontTex.dispose(); qr.tex.dispose();
      signMat.dispose(); frontMat.dispose(); qrMat.dispose();
    },
  };
}

/** Popup hòm công đức: ảnh QR (bấm mở ảnh gốc ở tab mới để lưu / quét) + thông điệp. */
