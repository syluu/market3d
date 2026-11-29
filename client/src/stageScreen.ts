import * as THREE from "three";
import type { StageSlide } from "../../shared/settings.ts";
import { slideIndex } from "./stageSync.ts";

/**
 * Màn hình LED lớn của sân khấu: vẽ "khung hình" hiện tại vào một canvas 1024 × 576 → một CanvasTexture.
 *
 * Nội dung tách khỏi cách vẽ qua `ScreenContent`: hiện có `SlideshowContent` (slide admin đặt, chạy vòng theo giờ
 * server); sau này chế độ đấu giá chỉ cần một ScreenContent khác trả về ảnh sản phẩm + tên + giá (badge) là dùng lại
 * được màn hình, texture, tải ảnh, giải phóng theo khoảng cách.
 *
 * Chi phí: chỉ vẽ lại canvas khi khung hình đổi (mỗi slide vài giây một lần, chuyển cảnh 6 lần vẽ trong ~0.4 s) hoặc
 * khi ảnh vừa tải xong. Texture ≈ 3.1 MB GPU (kể cả mipmap). Chỉ tải ảnh khi người chơi cách sân khấu ≤ LOAD_NEAR m,
 * chỉ ảnh của slide đang hiện và slide kế tiếp; ra xa hơn RELEASE_FAR m thì giải phóng texture, canvas và ảnh.
 */

export interface ScreenFrame {
  /** Đổi key = vẽ lại (kèm hiệu ứng chuyển cảnh). */
  key: string;
  title: string;
  caption: string;
  /** URL ảnh đầy đủ, null = khung chỉ có chữ. */
  imageUrl: string | null;
  /** Nhãn nhỏ góc trên (vd. "SÂN KHẤU", sau này "ĐANG ĐẤU GIÁ"). */
  badge: string;
  /** Chấm tiến trình: vị trí / tổng số (count ≤ 1 thì không vẽ). */
  index: number;
  count: number;
  /** Đổi redraw (key giữ nguyên) = vẽ lại không chuyển cảnh: giá, đồng hồ đấu giá đổi mỗi giây. */
  redraw?: string;
  /** Có = bố cục đấu giá (auction/screenContent.ts) thay cho bố cục slide. */
  auction?: AuctionScreen;
}

/** Nội dung màn hình ở chế độ đấu giá. */
export type AuctionScreen =
  | {
      mode: "live";
      price: string;
      /** "Giá khởi điểm" khi chưa ai trả, còn lại "Giá hiện tại" */
      priceLabel: string;
      clock: string;
      /** ≤ 60 s: đồng hồ đỏ */
      hot: boolean;
      /** ≤ 10 s: nhấp nháy (pha tắt) */
      blinkOff: boolean;
      /** "An vừa trả 1.250.000 đ" + các lượt trước (mờ hơn) */
      lastBid: { name: string; amount: string } | null;
      prevBids: string[];
      reserve: string;
    }
  | { mode: "result"; headline: string; detail: string; next: string }
  | { mode: "soon"; clock: string; startPrice: string };

export interface ScreenContent {
  /** Khung hình ở thời điểm nowMs (giờ server). */
  frameAt(nowMs: number): ScreenFrame;
  /** Ảnh nên có sẵn ở thời điểm nowMs (khung hiện tại + khung kế tiếp) để chuyển cảnh không bị trống. */
  prefetch(nowMs: number): string[];
}

/** URL ảnh slide: đường dẫn trong bucket (`stage/…`) ghép imageBase; URL http(s) giữ nguyên. */
export function slideImageUrl(image: string, imageBase: string): string | null {
  if (!image) return null;
  if (/^https?:\/\//i.test(image)) return image;
  return imageBase + image;
}

export class SlideshowContent implements ScreenContent {
  constructor(
    private readonly slides: readonly StageSlide[],
    private readonly seconds: number,
    private readonly imageBase: string,
    /** Khi chưa có slide nào: màn hình chào (tên chợ). */
    private readonly idleTitle: string,
  ) {}

  private frame(i: number): ScreenFrame {
    if (i < 0) return { key: "idle", title: this.idleTitle, caption: "Chào mừng bạn đến với sân khấu chợ", imageUrl: null, badge: "SÂN KHẤU", index: 0, count: 0 };
    const s = this.slides[i];
    const imageUrl = slideImageUrl(s.image, this.imageBase);
    return { key: `${i}|${s.image}|${s.title}|${s.caption}`, title: s.title, caption: s.caption, imageUrl, badge: "SÂN KHẤU", index: i, count: this.slides.length };
  }

  frameAt(nowMs: number): ScreenFrame {
    return this.frame(slideIndex(nowMs, this.slides.length, this.seconds));
  }

  prefetch(nowMs: number): string[] {
    const n = this.slides.length;
    if (!n) return [];
    const i = slideIndex(nowMs, n, this.seconds);
    const out = [this.frame(i).imageUrl, n > 1 ? this.frame((i + 1) % n).imageUrl : null];
    return out.filter((u): u is string => !!u);
  }
}

export const SCREEN_W = 1024, SCREEN_H = 576;
/** Trong bán kính này (m, tới mép trước sân khấu) mới vẽ màn hình và tải ảnh… */
export const LOAD_NEAR = 80;
/** …ra xa hơn chừng này thì giải phóng (khoảng chênh tránh tải đi tải lại ở ranh giới). */
export const RELEASE_FAR = 95;
const RETRY_MS = 60_000;
const FADE_STEPS = 6;

interface CachedImage { img: HTMLImageElement; state: "loading" | "ok" | "error"; retryAt: number }

export class StageScreen {
  private content: ScreenContent;
  private canvas: HTMLCanvasElement | null = null;
  private frameCanvas: HTMLCanvasElement | null = null;
  private tex: THREE.CanvasTexture | null = null;
  private images = new Map<string, CachedImage>();
  private shownKey = "";
  private current: ScreenFrame | null = null;
  private shownImageState = "";
  private shownRedraw = "";
  private fade = FADE_STEPS;
  private lastFadeT = 0;
  private pattern: CanvasPattern | null = null;
  private attach: (tex: THREE.Texture | null) => void = () => {};
  /** Cho test / bảng đo: số lần vẽ lại, ảnh đang giữ, texture có trên GPU không. */
  readonly stats = { redraws: 0, images: 0, active: false, failed: 0 };

  constructor(content: ScreenContent, private readonly anisotropy = 4) {
    this.content = content;
  }

  /** Sân khấu (dựng lại) cho hàm gắn texture vào vật liệu mặt màn hình. */
  setTarget(attach: (tex: THREE.Texture | null) => void) {
    this.attach = attach;
    attach(this.tex);
  }

  setContent(c: ScreenContent) {
    this.content = c;
    this.shownKey = ""; // vẽ lại ngay ở khung sau
  }

  get texture(): THREE.Texture | null { return this.tex; }

  /** Khung đang hiện (null khi ở xa, màn hình đã giải phóng): lớp phủ dùng để biết slide GIF / chế độ đấu giá. */
  get frame(): ScreenFrame | null { return this.tex ? this.current : null; }

  /** Mỗi khung hình (rẻ: chỉ so key; vẽ canvas khi có đổi). dist = khoảng cách người chơi tới sân khấu. */
  update(nowMs: number, dist: number) {
    if (!this.tex) {
      if (dist > LOAD_NEAR) return;
      this.activate();
    } else if (dist > RELEASE_FAR) {
      this.release();
      return;
    }
    // Tải trước ảnh của khung hiện tại và kế tiếp; bỏ ảnh không còn cần.
    const want = this.content.prefetch(nowMs);
    for (const url of want) this.ensureImage(url, nowMs);
    for (const [url, c] of this.images) if (!want.includes(url) && c.state !== "loading") this.images.delete(url);
    this.stats.images = this.images.size;

    const f = this.content.frameAt(nowMs);
    this.current = f;
    const imgState = f.imageUrl ? this.images.get(f.imageUrl)?.state ?? "none" : "none";
    const redraw = f.redraw ?? "";
    if (f.key !== this.shownKey) {
      this.shownKey = f.key;
      this.shownRedraw = redraw;
      this.shownImageState = imgState;
      this.drawFrame(f);
      this.fade = 1;
      this.lastFadeT = nowMs;
      this.blit();
    } else if (imgState !== this.shownImageState || redraw !== this.shownRedraw) {
      // Ảnh vừa tải xong / lỗi, hoặc giá / đồng hồ đấu giá đổi: vẽ lại khung (không chuyển cảnh; đang chuyển cảnh thì tiếp tục).
      this.shownImageState = imgState;
      this.shownRedraw = redraw;
      this.drawFrame(f);
      if (this.fade >= FADE_STEPS) this.blit();
    } else if (this.fade < FADE_STEPS && nowMs - this.lastFadeT >= 66) {
      this.fade++;
      this.lastFadeT = nowMs;
      this.blit();
    }
  }

  dispose() {
    this.release();
  }

  private activate() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = SCREEN_W; this.canvas.height = SCREEN_H;
    this.frameCanvas = document.createElement("canvas");
    this.frameCanvas.width = SCREEN_W; this.frameCanvas.height = SCREEN_H;
    const g = this.canvas.getContext("2d")!;
    g.fillStyle = "#05070b";
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = this.anisotropy;
    this.shownKey = "";
    this.stats.active = true;
    this.attach(this.tex);
  }

  private release() {
    if (!this.tex) return;
    this.attach(null);
    this.tex.dispose();
    this.tex = null;
    for (const c of [this.canvas, this.frameCanvas]) if (c) { c.width = 0; c.height = 0; }
    this.canvas = this.frameCanvas = null;
    this.pattern = null;
    for (const c of this.images.values()) c.img.src = "";
    this.images.clear();
    this.shownKey = "";
    this.stats.active = false;
    this.stats.images = 0;
  }

  private ensureImage(url: string, nowMs: number) {
    const c = this.images.get(url);
    if (c && (c.state !== "error" || nowMs < c.retryAt)) return;
    const img = new Image();
    img.crossOrigin = "anonymous"; // ảnh khác origin cần CORS, nếu không canvas bị "tainted" và không upload lên GPU được
    img.decoding = "async";
    const entry: CachedImage = { img, state: "loading", retryAt: 0 };
    this.images.set(url, entry);
    img.onload = () => {
      img.decode().catch(() => {}).finally(() => { if (this.images.get(url) === entry) entry.state = "ok"; });
    };
    img.onerror = () => {
      if (this.images.get(url) !== entry) return;
      entry.state = "error";
      entry.retryAt = nowMs + RETRY_MS;
      this.stats.failed++;
    };
    img.src = url;
  }

  /** Vẽ khung hình vào frameCanvas (bản đích của chuyển cảnh). */
  private drawFrame(f: ScreenFrame) {
    const g = this.frameCanvas!.getContext("2d")!;
    const W = SCREEN_W, H = SCREEN_H;
    this.stats.redraws++;
    // Nền: gradient tối, vài vệt sáng chéo.
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1030"); bg.addColorStop(0.55, "#16083a"); bg.addColorStop(1, "#04121f");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.save();
    g.globalAlpha = 0.18;
    for (let i = 0; i < 5; i++) {
      const x = ((i * 233 + f.index * 97) % (W + 300)) - 150;
      const grad = g.createLinearGradient(x, 0, x + 160, H);
      grad.addColorStop(0, "rgba(120,80,255,0)"); grad.addColorStop(0.5, i % 2 ? "rgba(255,80,200,1)" : "rgba(60,220,255,1)"); grad.addColorStop(1, "rgba(120,80,255,0)");
      g.fillStyle = grad;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 70, 0); g.lineTo(x + 230, H); g.lineTo(x + 160, H); g.closePath(); g.fill();
    }
    g.restore();

    if (f.auction) {
      this.drawAuction(g, f, f.auction);
      this.drawBadge(g, f);
      return;
    }
    const textOnly = !f.imageUrl;
    if (textOnly) {
      // Slide chỉ có chữ (và màn hình chờ): tiêu đề thật lớn giữa màn hình, chú thích bên dưới.
      g.save();
      g.textAlign = "center"; g.textBaseline = "middle";
      const size = f.key === "idle" ? 112 : 84;
      g.font = `800 ${size}px 'Be Vietnam Pro', system-ui, sans-serif`;
      g.shadowColor = "rgba(255,90,220,0.9)"; g.shadowBlur = 36;
      g.fillStyle = "#fff";
      fitText(g, f.title || f.caption, W / 2, H * (f.caption && f.title ? 0.42 : 0.5), W - 100, size);
      g.restore();
      if (f.caption && f.title) {
        g.fillStyle = "rgba(255,255,255,0.88)"; g.textAlign = "center"; g.textBaseline = "middle";
        g.font = "500 36px 'Be Vietnam Pro', system-ui, sans-serif";
        fitText(g, f.caption, W / 2, H * 0.62, W - 120, 36);
        const grad = g.createLinearGradient(W / 2 - 160, 0, W / 2 + 160, 0);
        grad.addColorStop(0, "rgba(255,60,190,0)"); grad.addColorStop(0.5, "rgba(255,60,190,1)"); grad.addColorStop(1, "rgba(60,120,255,0)");
        g.fillStyle = grad;
        g.fillRect(W / 2 - 160, H * 0.535, 320, 4);
      }
    } else {
      const hasText = !!(f.title || f.caption);
      const textH = hasText ? (f.caption && f.title ? 150 : 108) : 0;
      const img = this.images.get(f.imageUrl!);
      const ok = img?.state === "ok" && img.img.naturalWidth > 0;
      // Vùng ảnh: phía trên phần chữ, ảnh giữ tỉ lệ (letterbox), viền sáng.
      const area = { x: 36, y: 56, w: W - 72, h: H - 56 - textH - (hasText ? 18 : 40) };
      if (ok) {
        const iw = img!.img.naturalWidth, ih = img!.img.naturalHeight;
        const k = Math.min(area.w / iw, area.h / ih);
        const w = iw * k, h = ih * k, x = area.x + (area.w - w) / 2, y = area.y + (area.h - h) / 2;
        g.save();
        g.shadowColor = "rgba(90,200,255,0.75)"; g.shadowBlur = 28;
        g.fillStyle = "#000"; g.fillRect(x - 4, y - 4, w + 8, h + 8);
        g.restore();
        g.drawImage(img!.img, x, y, w, h);
      } else {
        // Ảnh đang tải / lỗi: khung mờ có chữ báo.
        g.save();
        g.strokeStyle = "rgba(160,190,255,0.35)"; g.lineWidth = 3; g.setLineDash([14, 10]);
        g.strokeRect(area.x + area.w * 0.25, area.y + 10, area.w * 0.5, area.h - 20);
        g.fillStyle = "rgba(160,190,255,0.5)"; g.font = "600 30px 'Be Vietnam Pro', system-ui, sans-serif"; g.textAlign = "center";
        g.fillText(img?.state === "error" ? "Không tải được ảnh" : "Đang tải ảnh…", W / 2, area.y + area.h / 2 + 10);
        g.restore();
      }
      if (hasText) {
        const y0 = H - textH - 18;
        const bar = g.createLinearGradient(0, y0, W, y0);
        bar.addColorStop(0, "rgba(255,60,190,0.92)"); bar.addColorStop(1, "rgba(60,120,255,0.92)");
        g.fillStyle = bar;
        roundRect(g, 28, y0, W - 56, textH, 18); g.fill();
        g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "alphabetic";
        g.font = "800 58px 'Be Vietnam Pro', system-ui, sans-serif";
        fitText(g, f.title || f.caption, 56, y0 + 70, W - 112, 58);
        if (f.caption && f.title) {
          g.globalAlpha = 0.92;
          g.font = "500 32px 'Be Vietnam Pro', system-ui, sans-serif";
          fitText(g, f.caption, 56, y0 + 122, W - 112, 32);
          g.globalAlpha = 1;
        }
      }
    }

    this.drawBadge(g, f);
  }

  /** Nhãn góc trên trái + chấm tiến trình (slide). */
  private drawBadge(g: CanvasRenderingContext2D, f: ScreenFrame) {
    const W = SCREEN_W;
    g.font = "700 22px 'Be Vietnam Pro', system-ui, sans-serif";
    const bw = g.measureText(f.badge).width + 30;
    g.fillStyle = "rgba(255,255,255,0.14)"; roundRect(g, 28, 14, bw, 32, 16); g.fill();
    g.fillStyle = f.auction ? "#ff4d4f" : "#ff5fd2"; g.beginPath(); g.arc(44, 30, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(f.badge, 56, 31);
    if (f.count > 1) {
      for (let i = 0; i < f.count; i++) {
        g.fillStyle = i === f.index ? "#ffffff" : "rgba(255,255,255,0.3)";
        g.beginPath(); g.arc(W - 40 - (f.count - 1 - i) * 22, 30, i === f.index ? 7 : 5, 0, Math.PI * 2); g.fill();
      }
    }
    g.textBaseline = "alphabetic";
  }

  /** Ảnh giữ tỉ lệ trong khung (viền sáng); chưa tải / lỗi thì khung chữ báo. */
  private drawImageIn(g: CanvasRenderingContext2D, url: string | null, area: { x: number; y: number; w: number; h: number }) {
    const img = url ? this.images.get(url) : undefined;
    if (img?.state === "ok" && img.img.naturalWidth > 0) {
      const iw = img.img.naturalWidth, ih = img.img.naturalHeight;
      const k = Math.min(area.w / iw, area.h / ih);
      const w = iw * k, h = ih * k, x = area.x + (area.w - w) / 2, y = area.y + (area.h - h) / 2;
      g.save();
      g.shadowColor = "rgba(90,200,255,0.75)"; g.shadowBlur = 24;
      g.fillStyle = "#000"; g.fillRect(x - 4, y - 4, w + 8, h + 8);
      g.restore();
      g.drawImage(img.img, x, y, w, h);
      return;
    }
    g.save();
    g.strokeStyle = "rgba(160,190,255,0.35)"; g.lineWidth = 3; g.setLineDash([14, 10]);
    g.strokeRect(area.x + 8, area.y + 8, area.w - 16, area.h - 16);
    g.fillStyle = "rgba(160,190,255,0.55)"; g.font = "600 28px 'Be Vietnam Pro', system-ui, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(!url ? "ĐẤU GIÁ" : img?.state === "error" ? "Không tải được ảnh" : "Đang tải ảnh…", area.x + area.w / 2, area.y + area.h / 2);
    g.restore();
  }

  /**
   * Bố cục đấu giá. Đang đấu: ảnh bên trái, tên + giá + đồng hồ bên phải, dải dưới "Người vừa trả + số tiền" và hai lượt trước.
   * Kết quả: người thắng thật lớn + món tiếp theo. Sắp mở: ảnh + tên + đếm ngược.
   */
  private drawAuction(g: CanvasRenderingContext2D, f: ScreenFrame, a: AuctionScreen) {
    const W = SCREEN_W, H = SCREEN_H;
    const font = (w: number, px: number) => `${w} ${px}px 'Be Vietnam Pro', system-ui, sans-serif`;
    const bottomBar = (y: number, h: number) => {
      const bar = g.createLinearGradient(0, y, W, y);
      bar.addColorStop(0, "rgba(255,60,80,0.92)"); bar.addColorStop(1, "rgba(255,150,40,0.92)");
      g.fillStyle = bar;
      roundRect(g, 28, y, W - 56, h, 18); g.fill();
    };
    g.textBaseline = "alphabetic";

    if (a.mode === "result") {
      g.save();
      g.textAlign = "center";
      g.shadowColor = "rgba(255,200,60,0.9)"; g.shadowBlur = 30;
      g.fillStyle = "#ffd75e"; g.font = font(800, 76);
      fitText(g, a.headline, W / 2, 200, W - 100, 76);
      g.restore();
      g.textAlign = "center"; g.fillStyle = "#fff"; g.font = font(600, 40);
      fitText(g, a.detail, W / 2, 272, W - 120, 40);
      bottomBar(390, 150);
      g.fillStyle = "#fff"; g.textAlign = "center"; g.font = font(700, 30);
      g.fillText(a.next ? "TIẾP THEO" : "", W / 2, 438);
      g.font = font(800, 44);
      fitText(g, a.next || "Cảm ơn mọi người đã tham gia!", W / 2, a.next ? 500 : 478, W - 120, 44);
      return;
    }

    // Đang đấu / sắp mở: ảnh bên trái, chữ bên phải.
    const imgArea = { x: 36, y: 62, w: 440, h: 330 };
    this.drawImageIn(g, f.imageUrl, imgArea);
    const x0 = 506, tw = W - x0 - 40;
    g.textAlign = "left"; g.fillStyle = "#fff"; g.font = font(800, 44);
    fitText(g, f.title, x0, 110, tw, 44);

    if (a.mode === "soon") {
      g.fillStyle = "rgba(255,255,255,0.75)"; g.font = font(600, 30);
      g.fillText("Bắt đầu sau", x0, 190);
      g.fillStyle = "#ffd75e"; g.font = font(800, 96);
      fitText(g, a.clock, x0, 290, tw, 96);
      g.fillStyle = "rgba(255,255,255,0.85)"; g.font = font(600, 30);
      fitText(g, a.startPrice, x0, 352, tw, 30);
      bottomBar(420, 120);
      g.fillStyle = "#fff"; g.textAlign = "center"; g.font = font(800, 44);
      fitText(g, "Lại gần sân khấu hoặc bấm bảng Đấu giá để tham gia!", W / 2, 494, W - 120, 44);
      return;
    }

    g.fillStyle = "rgba(255,255,255,0.75)"; g.font = font(600, 26);
    g.fillText(a.priceLabel, x0, 162);
    g.save();
    g.shadowColor = "rgba(255,215,94,0.8)"; g.shadowBlur = 22;
    g.fillStyle = "#ffd75e"; g.font = font(800, 72);
    fitText(g, a.price, x0, 236, tw, 72);
    g.restore();
    if (!a.blinkOff) {
      g.fillStyle = a.hot ? "#ff4d4f" : "#ffffff"; g.font = font(800, 64);
      g.fillText(a.clock, x0, 318);
    }
    if (a.reserve) {
      g.fillStyle = "rgba(255,255,255,0.75)"; g.font = font(600, 24);
      fitText(g, a.reserve, x0, 366, tw, 24);
    }
    bottomBar(414, 136);
    g.fillStyle = "#fff"; g.textAlign = "left";
    if (a.lastBid) {
      g.font = font(800, 46);
      fitText(g, `${a.lastBid.name} vừa trả ${a.lastBid.amount}`, 56, 472, W - 112, 46);
      g.globalAlpha = 0.8; g.font = font(500, 26);
      fitText(g, a.prevBids.join("   ·   "), 56, 524, W - 112, 26);
      g.globalAlpha = 1;
    } else {
      g.font = font(800, 44);
      fitText(g, "Chưa có ai trả giá — bạn sẽ là người đầu tiên?", 56, 494, W - 112, 44);
    }
  }

  /** Chép frameCanvas lên canvas màn hình (mờ dần khi chuyển cảnh) + lưới điểm LED, rồi upload texture. */
  private blit() {
    if (!this.canvas || !this.frameCanvas || !this.tex) return;
    const g = this.canvas.getContext("2d")!;
    // Vẽ đè liên tiếp với alpha 1/(N−k+1): sau bước cuối (alpha 1) đúng bằng khung mới; ở giữa trông như mờ dần.
    g.globalAlpha = this.fade >= FADE_STEPS ? 1 : 1 / (FADE_STEPS - this.fade + 1);
    g.drawImage(this.frameCanvas, 0, 0);
    g.globalAlpha = 1;
    if (this.fade >= FADE_STEPS) {
      this.pattern ??= ledPattern(g);
      if (this.pattern) { g.fillStyle = this.pattern; g.fillRect(0, 0, SCREEN_W, SCREEN_H); }
    }
    this.tex.needsUpdate = true;
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Chữ một dòng: thu nhỏ cỡ chữ cho vừa, quá ngắn nữa thì cắt "…". */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number) {
  let s = size;
  while (s > size * 0.62 && g.measureText(text).width > maxW) { s -= 2; g.font = g.font.replace(/\d+px/, `${s}px`); }
  let t = text;
  while (t.length > 1 && g.measureText(t).width > maxW) t = t.slice(0, -2) + "…";
  g.fillText(t, x, y);
}

/** Lưới điểm LED: ô 4 × 4 px tối nhẹ ở viền mỗi điểm (nhìn gần thấy "pixel", nhìn xa mipmap làm mịn). */
function ledPattern(g: CanvasRenderingContext2D): CanvasPattern | null {
  const c = document.createElement("canvas");
  c.width = c.height = 4;
  const p = c.getContext("2d")!;
  p.fillStyle = "rgba(0,0,0,0.28)";
  p.fillRect(0, 3, 4, 1);
  p.fillRect(3, 0, 1, 3);
  return g.createPattern(c, "repeat");
}
