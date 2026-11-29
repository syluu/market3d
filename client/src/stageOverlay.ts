import * as THREE from "three";
import { MIN_OVERLAY_PX, overlayFits, quadMatrix3d, type Pt } from "./stageOverlayMath.ts";

/**
 * Lớp phủ HTML cho màn hình LED của sân khấu: trình phát YouTube (nhạc sân khấu là link YouTube và admin bật "hiện video
 * trên màn hình") hoặc ảnh động GIF của slide hiện tại. Trình duyệt / YouTube tự phát, mình chỉ đặt phần tử cho trùng
 * đúng tứ giác màn hình trên ảnh (CSS matrix3d, mỗi khung hình) và đặt nó SAU canvas; sân khấu khoét màn hình trong suốt
 * (Stage.setScreenHole) nên người, giàn đèn đứng trước màn hình vẫn che video như thật. Không phải đẩy khung hình video
 * lên GPU như VideoTexture → gần như không tốn thêm gì.
 *
 * Trình phát YouTube nằm trong MỘT phần tử cố định (`ytHost`, không bao giờ chuyển chỗ trong DOM — chuyển iframe là nó tải
 * lại): ở chế độ "góc" phần tử được đặt trùng khung 200×200 của bảng "🎵 Nhạc sân khấu" (trên canvas, bấm được) như trước;
 * ở chế độ "màn hình" thì uốn vào màn hình, sau canvas, không bấm được.
 *
 * Điều khoản YouTube (trình phát ≥ 200×200 px): màn hình trên ảnh nhỏ hơn, có góc ở sau camera hoặc nằm ngoài khung nhìn
 * → video quay về khung góc (overlayFits).
 */

/** Cỡ phần tử trước khi uốn (16:9 như màn hình 17 × 9.56 m). */
const EL_W = 1280, EL_H = 720;

export interface OverlayInput {
  /** 4 góc màn hình (thế giới), null = không có sân khấu. */
  corners: readonly THREE.Vector3[] | null;
  /** Muốn đưa trình phát YouTube lên màn hình (cài đặt bật, đang có trình phát, không phải lúc đấu giá). */
  video: boolean;
  /** Slide hiện tại là GIF (và đang không có video). */
  gif: { url: string; title: string; caption: string } | null;
}

export interface OverlayResult {
  /** Màn hình cần khoét (đang có lớp phủ trên màn hình). */
  hole: boolean;
  /** Trình phát YouTube đang ở trên màn hình (bảng góc ẩn đi). */
  videoOnScreen: boolean;
}

export class StageOverlay {
  /** Chỗ gắn trình phát YouTube (StageAudio tạo iframe trong này). */
  readonly ytHost: HTMLDivElement;
  private readonly gifBox: HTMLDivElement;
  private readonly gifImg: HTMLImageElement;
  private readonly gifTitle: HTMLDivElement;
  private readonly v = new THREE.Vector3();
  private ytCss = "";
  private gifCss = "";
  private gifUrl = "";
  /** Cho test / bảng đo. */
  readonly stats = { video: false, gif: false, fits: false };

  /** `panelFrame`: khung 200×200 trong bảng "🎵 Nhạc sân khấu" — chỗ trình phát ở chế độ góc. */
  constructor(private readonly panelFrame: HTMLElement) {
    this.ytHost = document.createElement("div");
    this.ytHost.id = "ytHost";
    this.ytHost.className = "yt-host";
    this.gifBox = document.createElement("div");
    this.gifBox.className = "stage-gif hidden";
    this.gifImg = document.createElement("img");
    this.gifImg.alt = "";
    this.gifImg.decoding = "async";
    this.gifTitle = document.createElement("div");
    this.gifTitle.className = "stage-gif-title";
    this.gifBox.append(this.gifImg, this.gifTitle);
    document.body.append(this.ytHost, this.gifBox);
  }

  /** Mỗi khung hình, SAU khi đặt camera và TRƯỚC khi vẽ. `panelShown`: bảng góc đang hiện (để đặt trình phát vào khung). */
  update(camera: THREE.PerspectiveCamera, input: OverlayInput, panelShown: () => boolean): OverlayResult {
    const q = input.corners ? this.project(camera, input.corners) : null;
    // Video: lên màn hình khi ≥ 230 px, xuống khung góc khi < 200 px (khoảng đệm: đứng ở ranh giới không nhảy qua lại).
    // GIF không có điều kiện 200 px của YouTube → chỉ cần đủ thấy (≥ 40 px).
    const videoMin = this.stats.video ? MIN_OVERLAY_PX : MIN_OVERLAY_PX + 30;
    const fitsVideo = !!q && overlayFits(q, innerWidth, innerHeight, videoMin);
    const fits = !!q && overlayFits(q, innerWidth, innerHeight, 40);
    const matrix = fits ? quadMatrix3d(EL_W, EL_H, q as [Pt, Pt, Pt, Pt]) : null;
    const videoOnScreen = input.video && fitsVideo && !!matrix;
    const gifOnScreen = !videoOnScreen && !!input.gif && !!matrix;
    Object.assign(this.stats, { video: videoOnScreen, gif: gifOnScreen, fits });

    // Trình phát YouTube: trên màn hình, hoặc trùng khung 200×200 của bảng góc.
    let ytCss: string;
    if (videoOnScreen) ytCss = `screen|${matrix}`;
    else {
      const r = panelShown() ? this.panelFrame.getBoundingClientRect() : null;
      ytCss = r && r.width > 0 ? `panel|${Math.round(r.left)}|${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}` : "off";
    }
    if (ytCss !== this.ytCss) {
      this.ytCss = ytCss;
      const s = this.ytHost.style;
      const [mode, ...rest] = ytCss.split("|");
      this.ytHost.classList.toggle("on-screen", mode === "screen");
      this.ytHost.classList.toggle("off", mode === "off");
      if (mode === "screen") {
        Object.assign(s, { left: "0px", top: "0px", width: `${EL_W}px`, height: `${EL_H}px`, transform: rest.join("|") });
      } else if (mode === "panel") {
        const [l, t, w, h] = rest.map(Number);
        Object.assign(s, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px`, transform: "none" });
      }
    }

    // GIF: thẻ <img> uốn vào màn hình; ra xa / hết slide GIF thì bỏ src để trình duyệt thôi giải mã.
    const url = gifOnScreen ? input.gif!.url : "";
    if (url !== this.gifUrl) {
      this.gifUrl = url;
      if (url) this.gifImg.src = url; else this.gifImg.removeAttribute("src");
    }
    if (gifOnScreen) {
      const g = input.gif!;
      const text = g.title + (g.caption ? ` — ${g.caption}` : "");
      if (this.gifTitle.textContent !== text) this.gifTitle.textContent = text;
      this.gifTitle.classList.toggle("hidden", !text);
      if (matrix !== this.gifCss) { this.gifCss = matrix!; this.gifBox.style.transform = matrix!; }
    }
    this.gifBox.classList.toggle("hidden", !gifOnScreen);

    return { hole: videoOnScreen || gifOnScreen, videoOnScreen };
  }

  /** Góc màn hình → px trên màn hình; góc nào ở sau mặt phẳng gần của camera → null. */
  private project(camera: THREE.PerspectiveCamera, corners: readonly THREE.Vector3[]): (Pt | null)[] {
    camera.updateMatrixWorld();
    return corners.map((c) => {
      const v = this.v.copy(c).applyMatrix4(camera.matrixWorldInverse);
      if (v.z > -camera.near) return null;
      v.applyMatrix4(camera.projectionMatrix);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    });
  }
}
