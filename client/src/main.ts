// Bắt lỗi khởi động: phải import ĐẦU TIÊN để lắng nghe lỗi trước khi các module khác chạy (bootGuard.ts).
import { BootError, WEBGL_MSG, bootDone, watchContextLoss, webglAvailable } from "./bootGuard.ts";
import * as THREE from "three";
import {
  INTERP_DELAY_MS, JOIN_AUTH_REJECTED, JOIN_REPLACED, LOOK_KEYS, MSG_REPLACED, NAME_MAX_LEN, NO_STALL, POSE_INCENSE, POSE_SIT, POSE_STAND,
  POS_SCALE, PURCHASE_SOUND_RADIUS, ROOM_NAME, SEND_HZ, SERVER_PORT, WALK_SPEED,
  ALTAR_NOOK, ALTAR_Z, ENTRANCE_PATH, GATE_Z, boundsForRows, clamp, spawnCamYaw, isDancePose, type ChatMsg, type CorrectMsg, type DanceMsg, type EmoteMsg, type Look, type PongMsg, type PurchaseMsg,
} from "../../shared/config.ts";
import {
  EMOTES, EMOTE_CHEER, EMOTE_COOLDOWN_MS, EMOTE_KEYS, EMOTE_LAUGH, REACTIONS, REACT_COOLDOWN_MS, emoteById, emoteFromCommand, isRestPose, type Emote,
} from "../../shared/emotes.ts";
import { INCENSE_CENTER, INCENSE_RANGE, INCENSE_SLOTS } from "../../shared/incense.ts";
import { buildIncenseFx } from "./incenseFx.ts";
import { ReactionFloats } from "./reactions.ts";
import { playAuctionStart, playCashRegister } from "./sfx.ts";
import { createJoystick } from "./joystick.ts";
import { labelDrop } from "./emotePose.ts";
import { buildMarket, disposeMarket, nearestStall, type SlotView } from "./scene.ts";
import { Ambience } from "./ambience.ts";
import { buildGate, type Gate } from "./gate.ts";
import { buildAltar } from "./altar.ts";
import { mountAnnounce } from "./announce.ts";
import { buildDonationBoxes, type DonationBoxes } from "./donationBox.ts";
import { mountTicker } from "./ticker.ts";
import { applyDonationMsg, donationBoard, honorSlide, loadDonationBoard, mountDonationBoard, onBoardChange, openDonationPopup, tickerText } from "./donations.ts";
import type { DonationMsg } from "../../shared/donations.ts";
import { api, ApiError, getConfig, loadCatalog } from "./api.ts";
import { clampWalk, detour, donationStageSpot, groundHeight, nextWaypoint, stageCameraClip, stageLayout, walkArea } from "../../shared/stage.ts";
import { mountEvents } from "./events.ts";
import { createRingToss } from "./ringToss.ts";
import { createShootingGallery } from "./shootingGallery.ts";
import type { TossBoard, TossLaneMsg, TossResMsg } from "../../shared/ringToss.ts";
import type { MarketEvent } from "../../shared/events.ts";
import type { AvatarStyle, PublicSettings } from "../../shared/settings.ts";
import { buildStage, TRUSS_Y, type Stage } from "./stage.ts";
import { buildStreetBanners, type StreetBannerView } from "./streetBanners.ts";
import { SlideshowContent, StageScreen } from "./stageScreen.ts";
import { StageAudio } from "./stageMusic.ts";
import { beatAt, newBeatState } from "./stageSync.ts";
import { accessToken, authEnabled, inAppBrowser, initAuth, loginName, onAuthChange, signIn, signOut } from "./auth.ts";
import { loginConfigured, slotPosition, type Catalog, type MeView, type StallDetail } from "../../shared/catalog.ts";
import { AvatarSystem, type Avatar } from "./avatars.ts";
import { ChatBubbles, NameLabels, type LabelEntry } from "./labels.ts";
import { loadLook, loadName, openCustomizer, saveLook, saveName } from "./customizer.ts";
import { pickNearest, setHighlight, type Pickable } from "./picking.ts";
import { openStallPopup, setProductActions, setStockSource, stallPopupOpen } from "./stallPopup.ts";
import { stockOf } from "./stockCache.ts";
import { StallDetailCache } from "./stallData.ts";
import { BannerManager } from "./banners.ts";
import { CounterCards } from "./counterCards.ts";
import { CAM_PIVOT_Y, LABEL_Y, SEATED_LABEL_Y, clipCameraToRoofs, seatedCamYaw, seatedLabelY } from "./stallLayout.ts";
import {
  PITCH_PER_PX, SEATED_CAM_MIN_HEIGHT, CAM_MIN_HEIGHT, ZOOM_STORAGE_KEY, clampPitch, followCamOffset, parseZoom, pinchZoom,
  pitchedCam, wheelZoom, zoomStep,
} from "./cameraZoom.ts";
import { onUiLockChange, uiLocked } from "./uiLock.ts";
import { dashboardMeChanged, showSellerOrders, toggleDashboard, type DashMode } from "./dashboard.ts";
import { showShout } from "./shout.ts";
import type { ShoutMsg } from "../../shared/shout.ts";
import { clearToasts, configureOrderToasts, dismissToast, noticeToToast, showToast } from "./orderToast.ts";
import { staffTitle } from "../../shared/admin.ts";
import { ORDERS_REFRESH, type OrderNoticeMsg } from "../../shared/notify.ts";
import { staffApi } from "./orders/api.ts";
import { SIT_RANGE, counterFrontMid, seatYawForX } from "../../shared/seat.ts";
import { SellerSeats, seatPlan, sellerLabel } from "./sellerSeats.ts";
import { createTarotTent } from "./tarotTent.ts";
import type { TarotAiReply, TarotQuotaView } from "../../shared/tarotAi.ts";
import { cartCount, clearCart, onCartChange, setOrderGate } from "./cart.ts";
import { buyButton } from "./buyButton.ts";
import { openCheckout } from "./checkout.ts";
import { openMyOrders } from "./myOrders.ts";
import { applyUserNotice, mountBuyerNotices, syncBuyerNotices } from "./buyerNotices.ts";
import type { UserNotice } from "../../shared/userNotice.ts";
import { applyAuctionMessage, auctionState, loadAuction, loadWon, onAuctionEvent, onWonChange, unpaidWonCount, vnd } from "./auction/store.ts";
import { configureAuctionUi } from "./auction/lotModal.ts";
import { mountAuctionBoard, mountQuickBid, resultLine } from "./auction/board.ts";
import { openWinModal } from "./auction/payment.ts";
import { AuctionScreenContent } from "./auction/screenContent.ts";
import type { AuctionMessage } from "../../shared/auction.ts";
import { mountPhoto } from "./photo/photo.ts";
import { RentButton } from "./rent.ts";
import { avoidPeople } from "./crowd.ts";
import { PICK_FAR, atStall, chooseViewSpot, faceStallYaw, preSpot, type XZ } from "./stallApproach.ts";
import { StageOverlay } from "./stageOverlay.ts";
import { isGifUrl } from "./stageOverlayMath.ts";
import { selfieCamera, selfieZoomForAspect, shotPixelRatio, turnToward } from "./photo/shot.ts";
import {
  QUALITY_LABEL, SlowWatch, detailOf, gpuName, hintedThisSession, loadQuality, lowerQuality, nextQuality, pixelRatioCap, saveQuality,
  showLowQualityHint, type Quality,
} from "./quality.ts";
import { openTutorial, tutorialDone } from "./tutorial.ts";
import { openStallDirectory, stallByCode, stallEntries } from "./stallDirectory.ts";

/** Chép Look từ schema (đối tượng có getter) sang object thường. */
function toLook(src: any): Look {
  const l = {} as Look;
  for (const k of LOOK_KEYS) l[k] = src[k] ?? 0;
  return l;
}

// ---------- Đếm byte mạng: bọc WebSocket trước khi nạp SDK ----------
const net = { bytesIn: 0 };
{
  const Native = window.WebSocket;
  class CountingWS extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener("message", (e) => {
        const d = e.data;
        net.bytesIn += d instanceof ArrayBuffer ? d.byteLength : d?.size ?? String(d).length;
      });
    }
  }
  (window as any).WebSocket = CountingWS;
}
const { Client, Callbacks, Predict } = await import("@colyseus/sdk");

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/**
 * Địa chỉ server:
 *  - VITE_SERVER_URL nếu được đặt lúc build (client và server ở hai nơi khác nhau);
 *  - dev (Vite cổng 5173): server Colyseus ở cổng 2567 cùng máy;
 *  - production (Render): client được chính server phục vụ → cùng domain, wss://.
 */
const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? (() => {
  const wsProto = location.protocol === "https:" ? "wss" : "ws";
  return location.port === "5173"
    ? `${wsProto}://${location.hostname}:${SERVER_PORT}`
    : `${wsProto}://${location.host}`;
})();

// ---------- Renderer & cảnh ----------
// alpha: chỗ màn hình sân khấu được khoét trong suốt để thấy lớp phủ HTML (video YouTube / GIF) đặt sau canvas.
// Không có WebGL (tắt tăng tốc phần cứng, máy / trình duyệt cũ): báo lỗi rõ ràng thay vì đứng mãi ở "Đang tải…".
const renderer = (() => {
  if (!webglAvailable()) throw new BootError(WEBGL_MSG);
  try { return new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", alpha: true }); }
  catch (e) { throw new BootError(WEBGL_MSG, e); }
})();
watchContextLoss(renderer.domElement);
/** Card đồ hoạ (tên trình duyệt cho đọc): chọn mức chất lượng mặc định, hiện trong bảng Độ mượt. */
const gpu = gpuName(renderer.getContext());
/** Chất lượng người dùng đã chọn lần trước (quality.ts); chưa chọn thì theo card đồ hoạ (card tích hợp → Vừa). */
let { quality, auto: qualityAuto } = loadQuality(gpu);
/**
 * Tỉ lệ điểm ảnh: Cao ≤ 1.5, Vừa ≤ 1, Thấp 0.85 — nhưng không vẽ quá MAX_DRAW_PIXELS điểm ảnh. Màn hình rất lớn (2560 px trở lên)
 * ở 1.5× là ~7 triệu điểm ảnh, cộng các bộ đệm hậu kỳ (glow, viền tối) đủ làm GPU tích hợp của laptop nghẽn.
 */
const MAX_DRAW_PIXELS = 2_400_000;
const pixelRatioFor = (q: Quality) => {
  const want = Math.min(devicePixelRatio, pixelRatioCap(q));
  return Math.min(want, Math.sqrt(MAX_DRAW_PIXELS / Math.max(1, innerWidth * innerHeight)));
};
const applyQuality = () => {
  renderer.setPixelRatio(pixelRatioFor(quality));
  ambience?.setSize(innerWidth, innerHeight);
  const detail = detailOf(quality); // Vừa giữ nguyên mô hình / texture như Cao
  for (const o of market.decor) o.visible = detail === "high";
  gate?.setQuality(detail);
  altar.setQuality(detail);
  stage?.setQuality(detail);
  // Thấp: nhân vật hình hộp. Vừa và Thấp: bỏ bóng đổ và hậu kỳ (ambience.ts).
  avatars?.setStyle(avatarStyleFor(catalog.settings));
  ambience?.setQuality(quality);
  if (streetBannersJson) applyStreetBanners(catalog.settings, catalog.rows); // độ nét texture theo chất lượng
  $("qText").textContent = QUALITY_LABEL[quality];
  $("qBtn").classList.toggle("low", quality === "low");
  // Bảng Độ mượt: mức đang dùng (tự chọn hay người dùng chọn), di chuột xem tên card đồ hoạ.
  $("pQuality").textContent = QUALITY_LABEL[quality] + (qualityAuto ? " · tự chọn" : "");
  $("pQuality").title = gpu ? `Card đồ hoạ: ${gpu}` : "Trình duyệt không cho đọc tên card đồ hoạ";
  $("qBtn").title = "Chất lượng hình ảnh — Cao: đủ hiệu ứng ánh sáng · Vừa: bỏ glow và bóng đổ · Thấp: nhẹ nhất. Bấm để đổi."
    + (qualityAuto && quality !== "high" ? `\nĐang tự chọn ${QUALITY_LABEL[quality]} theo card đồ hoạ của máy.` : "");
};
renderer.setSize(innerWidth, innerHeight);
$("app").appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 140);
const appConfig = await getConfig();
let catalog = await loadCatalog();
/** Cờ "sạp nhận đặt hàng online" theo catalog hiện tại (cart.ts setOrderGate). */
function acceptsOrdersOf(stallId: number): boolean | undefined {
  return catalog.stalls.find((s) => s.id === stallId)?.acceptsOrders;
}
/** Phần catalog dựng chợ (sạp, số hàng) và phần cài đặt (cổng…) so riêng: đổi chủ đề cổng không dựng lại chợ.
 *  Cờ acceptsOrders (người bán khai / xóa tài khoản nhận tiền) không đổi gì trong cảnh 3D → không tính vào. */
const marketKey = (c: Catalog) => JSON.stringify({ rows: c.rows, stalls: c.stalls.map(({ acceptsOrders: _, ...s }) => s) });
let catalogJson = marketKey(catalog);
/** Cổng chỉ dựng lại khi chủ đề / chữ cổng đổi (bật nhạc, đổi slide không đụng tới cổng). */
const gateKey = (s: PublicSettings) => JSON.stringify([s.gateTheme, s.gateTitle]);
const slidesKey = (s: PublicSettings) => JSON.stringify([s.stageSlides, s.stageSlideSeconds, s.gateTitle, s.donation.enabled]);
let gateJson = gateKey(catalog.settings);
let slidesJson = slidesKey(catalog.settings);
/** Vùng đi = lối đi chợ + sân trước + bậc + sàn sân khấu (shared/stage.ts), như server. */
let walk = walkArea(catalog.rows);
let market = await buildMarket(scene, catalog);
/** Cổng chào ở lối vào (gate.ts): dựng lại riêng khi admin đổi chủ đề / tên cổng. buildMarket đã chờ font. */
let gate: Gate | null = buildGate(catalog.settings, detailOf(quality));
scene.add(gate.group);
/** Bàn thờ Thần Tài – Ông Địa gần cổng (altar.ts): dựng một lần, không phụ thuộc cài đặt hay số hàng. */
const altar = buildAltar(detailOf(quality));
scene.add(altar.group);
/** Thắp hương: nén hương trên tay, hương cắm trong bát, Thần Tài hiện + tiền bay (incenseFx.ts). */
const incenseFx = buildIncenseFx(scene);
/** Sân khấu cuối chợ (stage.ts): dựng lại khi số hàng đổi (sân khấu lùi theo cuối chợ). */
let stage: Stage | null = buildStage(catalog.rows, detailOf(quality));
scene.add(stage.group);
/** Ánh sáng theo giờ + hiệu ứng không khí (ambience.ts); admin bật/tắt từng hiệu ứng trong Cài đặt. */
const ambience = new Ambience(renderer, scene, camera);
ambience.attach(market);
ambience.shadowFlags(gate.group);
ambience.shadowFlags(altar.group);
ambience.shadowFlags(stage.group);
ambience.setEffects(catalog.settings.effects);
/** Bảng QR + hòm công đức (donationBox.ts): chỉ có khi admin bật; dựng lại khi bật/tắt, đổi tiêu đề / QR / tài khoản hoặc số hàng (sân khấu lùi). */
let donation: DonationBoxes | null = null;
let donationJson = "";
function applyDonation(s: PublicSettings, rows: number) {
  const d = s.donation;
  const key = d.enabled ? JSON.stringify([d.title, d.image, d.payment, rows]) : "";
  if (key === donationJson) return;
  donationJson = key;
  donation?.dispose();
  donation = null;
  if (!key) return;
  donation = buildDonationBoxes(rows, d, appConfig.imageBaseUrl);
  scene.add(donation.group);
  ambience.shadowFlags(donation.group);
}
applyDonation(catalog.settings, catalog.rows);
/** Băng rôn ngang lối đi / trên nóc sân khấu (streetBanners.ts): dựng lại khi admin đổi, chợ đổi số hàng hoặc đổi chất lượng. */
let streetBanners: StreetBannerView | null = null;
let streetBannersJson = "";
function applyStreetBanners(s: PublicSettings, rows: number) {
  // Băng rôn sân trước treo trên hàng cột cờ: bên nào có băng rôn thì ẩn cờ bên đó (sân khấu có thể vừa dựng lại).
  stage?.setPlazaFlags(!s.streetBanners.plazaLeft.enabled, !s.streetBanners.plazaRight.enabled);
  const key = JSON.stringify([s.streetBanners, rows, detailOf(quality)]);
  if (key === streetBannersJson) return;
  streetBannersJson = key;
  streetBanners?.dispose();
  streetBanners = null;
  if (!Object.values(s.streetBanners).some((b) => b.enabled)) return;
  streetBanners = buildStreetBanners(s.streetBanners, rows, appConfig.imageBaseUrl, TRUSS_Y + 0.58, detailOf(quality));
  scene.add(streetBanners.group);
  ambience.shadowFlags(streetBanners.group);
}
applyStreetBanners(catalog.settings, catalog.rows);
/** Bảng "Độ mượt" góc trên phải: admin ẩn / hiện cho mọi người (vẫn đo FPS khi ẩn). */
const applyPerfBox = (s: PublicSettings) => $("perf").classList.toggle("hidden", !s.showPerf);
/** Nền + viền tên trên đầu nhân vật (cài đặt admin): labels tạo ở dưới, nên gọi lại sau khi tạo. */
const applyNameTags = (s: PublicSettings) => labels?.setBoxed(s.nameTagBox);
applyPerfBox(catalog.settings);
/** Box thông báo / quảng cáo góc trên phải (announce.ts), dưới bảng Độ mượt, trên bảng đấu giá. */
const announce = mountAnnounce($("rightCol"), appConfig.imageBaseUrl);
/** Ủng hộ quỹ (donations.ts): bảng vinh danh ở cột phải, popup hòm công đức; tải bảng khi hòm công đức bật. */
const donateCtx = { myName: () => meInfo?.displayName ?? null, signIn: () => { void signIn(); } };
const openDonate = () => openDonationPopup(catalog.settings.donation, appConfig.imageBaseUrl, donateCtx);
const donationHud = mountDonationBoard($("rightCol"), openDonate);
/** Chữ chạy trên thanh trên cùng: lặp liên tục 10 lượt ủng hộ gần nhất (ẩn khi hòm công đức tắt / chưa có ai). */
const ticker = mountTicker($("ticker"));
const refreshTicker = (restart = false) =>
  ticker.set(catalog.settings.donation.enabled ? tickerText(donationBoard()) : null, restart);
onBoardChange(() => refreshTicker());
/** Tải lại bảng khi vừa bật hòm hoặc admin đổi mục tiêu / ẩn hiện số tiền (server lọc theo cài đặt). */
let donationBoardKey = "";
function applyDonationHud(s: PublicSettings) {
  donationHud.setEnabled(s.donation.enabled);
  if (!s.donation.enabled) ticker.set(null);
  const key = s.donation.enabled ? JSON.stringify([s.donation.goal, s.donation.showTotal, s.donation.showAmounts]) : "";
  if (key && key !== donationBoardKey) void loadDonationBoard();
  donationBoardKey = key;
}
// Gọi sau khi donationHud / ticker đã tạo (gọi sớm hơn → lỗi TDZ / undefined, cả trang không chạy).
applyDonationHud(catalog.settings);
announce.set(catalog.settings.announcements);
/** Tên chợ trên thanh trên cùng (và tab trình duyệt) theo chữ trên cổng chào; chữ cuối tô màu nhấn như logo "CHỢ 3D". */
function applyBrand(s: PublicSettings) {
  const words = s.gateTitle.trim().split(/\s+/);
  const last = words.length > 1 ? words.pop()! : "";
  const el = $("brand");
  el.replaceChildren(words.join(" ") + (last ? " " : ""));
  if (last) { const sp = document.createElement("span"); sp.textContent = last; el.append(sp); }
  document.title = s.gateTitle;
}
applyBrand(catalog.settings);
/** Kiểu nhân vật admin chọn; máy chất lượng "Thấp" luôn dùng hình hộp (nhẹ hơn). */
function avatarStyleFor(s: PublicSettings): AvatarStyle {
  return detailOf(quality) === "high" ? s.avatarStyle : "box";
}
/** Slide sân khấu: slide admin + slide "Cảm ơn các nhà hảo tâm" khi hòm công đức bật và đã có người ủng hộ. */
function slideshowFor(s: PublicSettings) {
  const honor = s.donation.enabled ? honorSlide(donationBoard()) : null;
  return new SlideshowContent(honor ? [...s.stageSlides, honor] : s.stageSlides, s.stageSlideSeconds, appConfig.imageBaseUrl, s.gateTitle);
}
/** Màn hình LED: vẽ slide hiện tại vào canvas; chỉ khi ở gần sân khấu (stageScreen.ts). */
/** Có món đấu giá (đang đấu / vừa chốt / sắp mở) thì màn hình sang chế độ đấu giá, còn lại là slide (auction/screenContent.ts). */
const screenContent = new AuctionScreenContent(slideshowFor(catalog.settings), auctionState, appConfig.imageBaseUrl);
const stageScreen = new StageScreen(screenContent, Math.min(4, renderer.capabilities.getMaxAnisotropy()));
// Bảng vinh danh đổi → slide cảm ơn trên màn hình LED đổi theo.
onBoardChange(() => { screenContent.setSlides(slideshowFor(catalog.settings)); stageScreen.setContent(screenContent); });
stageScreen.setTarget((t) => stage?.setScreenTexture(t));
/** Lớp phủ màn hình sân khấu: video YouTube / slide GIF (stageOverlay.ts). */
const stageOverlay = new StageOverlay($("ytFrame"));
/** StageAudio muốn hiện bảng "🎵 Nhạc sân khấu" (đã có trình phát YouTube). */
let ytPanelWanted = false;
const MUTE_KEY = "cho3d-stage-mute";
let stageMuted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();
/** Nhạc sân khấu (stageMusic.ts): phát khi admin bật, to/nhỏ theo khoảng cách, đồng bộ theo giờ server. */
const stageAudio = new StageAudio({
  now: () => serverNow(),
  imageBase: appConfig.imageBaseUrl, // bài trong thư viện nhạc (stage-audio/…) nằm trong bucket public-images
  onBlocked: (b) => $("musicHint").classList.toggle("hidden", !b),
  onFailed: (_url, reason) => note(`Không phát được nhạc sân khấu: ${reason}.`),
  // Link YouTube: trình phát chính thức hiện trong bảng nhỏ ở góc (điều khoản YouTube: phải nhìn thấy được, ≥ 200×200).
  // "Thu gọn" = tắt tiếng (gỡ trình phát); còn nút nhỏ "🎵 Mở nhạc sân khấu" khi đang trong tầm nghe để mở lại.
  // Trình phát nằm trong stageOverlay.ytHost: ở khung góc như trước, hoặc trên màn hình LED khi admin bật "video trên
  // màn hình" (stageOverlay.ts). Bảng góc chỉ hiện khi có trình phát và video KHÔNG ở trên màn hình (frame()).
  youtube: {
    mount: stageOverlay.ytHost,
    onPanel: (v) => { ytPanelWanted = v; },
    onChip: (v) => $("ytChip").classList.toggle("hidden", !v),
  },
});
let ytPanelShown = false;
function showYtPanel(v: boolean) {
  if (v === ytPanelShown) return;
  ytPanelShown = v;
  $("ytPanel").classList.toggle("hidden", !v);
}
stageAudio.setMuted(stageMuted);
let musicStartMs = NaN;
function applyMusic(s: PublicSettings) {
  stageAudio.setMusic(s.stageMusic);
  musicStartMs = s.stageMusic.playing && s.stageMusic.startedAt ? Date.parse(s.stageMusic.startedAt) : NaN;
  $("muteBtn").classList.toggle("hidden", !Number.isFinite(musicStartMs));
  renderMuteBtn();
}
function renderMuteBtn() {
  $("muteBtn").textContent = stageMuted ? "🔇" : "🔊";
  $("muteBtn").title = stageMuted ? "Bật tiếng nhạc sân khấu" : "Tắt tiếng nhạc sân khấu";
  $("muteBtn").setAttribute("aria-pressed", String(stageMuted));
}
function toggleStageMute() {
  stageMuted = !stageMuted;
  try { localStorage.setItem(MUTE_KEY, stageMuted ? "1" : "0"); } catch { /* chế độ riêng tư */ }
  stageAudio.setMuted(stageMuted);
  renderMuteBtn();
}
$("muteBtn").addEventListener("click", toggleStageMute);
// Bảng trình phát YouTube: "Thu gọn" chính là tắt tiếng (gỡ trình phát, bảng ẩn đi, nhớ trong localStorage như nút 🔇);
// nút "🎵 Mở nhạc sân khấu" bật tiếng lại → tạo lại trình phát, tua tới vị trí chung.
$("ytCollapse").addEventListener("click", () => { if (!stageMuted) toggleStageMute(); });
$("ytChip").addEventListener("click", () => { if (stageMuted) toggleStageMute(); });
$("musicHint").addEventListener("click", () => stageAudio.resume());
applyMusic(catalog.settings);
const beatState = newBeatState();
const avatars = new AvatarSystem(scene, avatarStyleFor(catalog.settings));
avatars.groundAt = (x, z) => (stage ? groundHeight(stage.layout, x, z) : 0);
const groundAt = (x: number, z: number) => (stage ? groundHeight(stage.layout, x, z) : 0);
const labels = new NameLabels(scene);
applyNameTags(catalog.settings);
const bubbles = new ChatBubbles(scene);
const reactions = new ReactionFloats(scene);
/** 😂 bay lên cùng động tác "Cười". */
const LAUGH_REACTION = 2;
const sellerSeats = new SellerSeats(avatars);
/** Lều xem bói Tarot ở đầu chợ (tarotTent.ts): thầy Tarot ngồi trong lều, đứng trước bàn thì mở bảng xem bài. */
const tarot = createTarotTent({
  scene, camera, avatars,
  ai: {
    enabled: () => catalog.settings.tarotAi,
    read: (req, signal) => api<TarotAiReply & { left: number }>("/api/tarot/reading", { method: "POST", body: JSON.stringify(req), signal }),
    quota: () => api<TarotQuotaView>("/api/tarot/quota"),
  },
  pos: () => (me ? my : null),
  canPlay: () => !!me && !!room && !sitting && !customizing && !selfie && !uiLocked() && me.pose !== POSE_INCENSE && !incensePending,
  walkTo: (x, z) => { approach = null; arrivedAt = null; moveTarget = { x, z }; return moveTarget; },
  arrived: () => arrivedAt,
  target: () => moveTarget,
  clearArrived: () => { arrivedAt = null; },
  face: (yaw) => { if (me) me.yaw = yaw; },
  setCamYaw: (yaw) => { camYaw = yaw; },
});
applyQuality();
/** Chi tiết sạp cho popup: tải khi bấm lần đầu, giữ theo version của sạp trong catalog. */
const stallCache = new StallDetailCache((id) => api<StallDetail>(`/api/stalls/${id}`, { auth: false }));
/**
 * Banner quảng cáo trên vách sau sạp: chỉ tải ở sạp gần (≤ 40 m), tối đa 8 cái.
 * Mesh không nằm trong market.root nên disposeMarket không gỡ; setSlots sau mỗi lần dựng chợ.
 */
const banners = new BannerManager(scene, { anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()) });
banners.setSlots(market.slots);
/**
 * Thẻ ảnh sản phẩm trên đồ bày ở quầy: chỉ sạp ≤ 15 m, tối đa 6 sạp; mỗi sạp 1 atlas + 1 mesh.
 * Cũng nằm ngoài market.root; setSlots sau mỗi lần dựng chợ (đổi ảnh/món → atlas cũ được giải phóng).
 */
const cards = new CounterCards(scene, { anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()) });
cards.setSlots(market.slots, appConfig.imageBaseUrl);
(window as any).__cards = { get stats() { return cards.stats; } };
// Cho test tự động: số banner đang hiện/đang tải và số texture đang ở trên GPU.
(window as any).__banners = {
  get stats() { return banners.stats; },
  get textures() { return renderer.info.memory.textures; },
};

// ---------- Catalog đổi (admin sửa sạp) → dựng lại chợ ----------
let catalogTimer = 0;
/** Trễ ngẫu nhiên 0.4–1s để hàng trăm người không cùng gọi /api/stalls một lúc. */
function scheduleCatalogReload() {
  clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(() => {
    // Chạy lần lượt: lần sau tải /api/stalls sau khi lần trước xong → bản mới nhất luôn thắng,
    // và không bao giờ có hai cảnh chợ được dựng cùng lúc.
    catalogChain = catalogChain.then(reloadCatalog).catch((e) => console.warn("[catalog] Dựng lại chợ lỗi:", e));
  }, 400 + Math.random() * 600);
}
let catalogChain: Promise<void> = Promise.resolve();
async function reloadCatalog() {
  const next = await loadCatalog();
  if (JSON.stringify(next.settings) !== JSON.stringify(catalog.settings)) {
    // Đổi cài đặt: chỉ dựng lại phần liên quan (cổng / nội dung màn hình / nhạc); chợ giữ nguyên.
    if (gateKey(next.settings) !== gateJson) {
      gate?.dispose();
      gate = buildGate(next.settings, detailOf(quality));
      scene.add(gate.group);
      ambience.shadowFlags(gate.group);
      gateJson = gateKey(next.settings);
    }
    if (slidesKey(next.settings) !== slidesJson) {
      screenContent.setSlides(slideshowFor(next.settings));
      stageScreen.setContent(screenContent);
      slidesJson = slidesKey(next.settings);
    }
    applyMusic(next.settings);
    avatars.setStyle(avatarStyleFor(next.settings));
    ambience.setEffects(next.settings.effects);
    applyPerfBox(next.settings);
    applyDonationHud(next.settings);
    applyNameTags(next.settings);
    announce.set(next.settings.announcements);
    eventsHud.set(next.settings.events);
    applyBrand(next.settings);
    catalog = { ...catalog, settings: next.settings };
  }
  applyDonation(catalog.settings, catalog.rows);
  applyStreetBanners(catalog.settings, catalog.rows);
  const json = marketKey(next);
  if (json === catalogJson) { catalog = { ...catalog, stalls: next.stalls }; setOrderGate(acceptsOrdersOf); return; }
  const old = market;
  market = await buildMarket(scene, next);
  ambience.attach(market);
  if (!stage || stage.rows !== next.rows) {
    // Chợ dài ra / ngắn lại: sân khấu lùi theo cuối chợ.
    stage?.dispose();
    stage = buildStage(next.rows, detailOf(quality));
    scene.add(stage.group);
    ambience.shadowFlags(stage.group);
    stageScreen.setTarget((t) => stage?.setScreenTexture(t));
  }
  banners.setSlots(market.slots); // banner đổi ảnh / bị gỡ → gỡ ngay; banner không đổi → giữ nguyên
  cards.setSlots(market.slots, appConfig.imageBaseUrl);
  rentBtn.reset(); // ô vừa có sạp / thêm hàng: hỏi lại số người đăng ký
  disposeMarket(scene, old);
  catalog = next;
  catalogJson = json;
  setOrderGate(acceptsOrdersOf);
  stallCache.prune(next.stalls); // sạp đổi version hoặc bị gỡ → lần bấm sau tải lại
  forgetHover();
  approach = null; // vật đang đi tới thuộc cảnh cũ
  walk = walkArea(next.rows);
  applyDonation(catalog.settings, next.rows);
  applyStreetBanners(catalog.settings, next.rows);
  applyQuality();
  lastWhere = "";
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  if (viewShift) { viewShift = 0; camera.clearViewOffset(); } // kích thước đổi: khung hình dịch tính lại ở khung sau
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatioFor(quality)); // giữ trần số điểm ảnh khi đổi kích thước cửa sổ
  renderer.setSize(innerWidth, innerHeight);
  ambience.setSize(innerWidth, innerHeight);
});

// ---------- Trạng thái người chơi ----------
interface Remote {
  key: string; name: string; state: any; avatar: Avatar;
  /** Tới lúc này thì đặt thẳng vị trí (vừa ngồi/đứng: nhảy qua quầy, không được nội suy xuyên quầy). */
  snapUntil: number;
}
const remotes = new Map<string, Remote>();
let room: any = null;
let predict: any = null;
let myKey = "";
let myName = "";
let me: Avatar | null = null;
const my = { x: 0, z: 0 };
/**
 * Lịch sự kiện (events.ts): ô "Sắp diễn ra" ở cột phải, nhắc bằng chữ chạy + khung chat, dòng lịch trên thẻ vào chợ.
 * Phải tạo SAU khi khai báo `room` / `me`: set() chạy ngay inMarket() → đọc `me` sớm hơn là lỗi TDZ, cả trang không chạy
 * (chỉ lộ ra ở `npm run dev`; bản build gộp file đổi let thành var nên không lỗi).
 */
const eventsHud = mountEvents($("rightCol"), {
  ticker, note: (t) => note(t), inMarket: () => !!me && !!room, go: (ev) => goToEvent(ev), joinLine: $("joinEvents"),
});
eventsHud.set(catalog.settings.events);
const _sfxRight = new THREE.Vector3();
let lastSent = { x: NaN, z: NaN, t: 0 };
let pingMs = NaN;
/**
 * Giờ server − giờ máy này (ms), ước lượng từ ping có RTT thấp nhất gần đây (giờ server ≈ lúc nhận − RTT/2).
 * Dùng cho nhịp nhảy chung: mọi máy tính cùng một phách dù bấm nhảy lúc nào.
 */
let clockOffset = 0;
const clockSamples: { rtt: number; offset: number }[] = [];
function onPong(m: PongMsg) {
  const now = performance.now();
  pingMs = now - m.t;
  clockSamples.push({ rtt: pingMs, offset: m.s - (Date.now() - pingMs / 2) });
  if (clockSamples.length > 10) clockSamples.shift();
  clockOffset = clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
}
/** Giờ server ước lượng (ms): nhịp nhảy của mỗi người tính từ mốc Player.dance theo giờ này. */
const serverNow = () => Date.now() + clockOffset;

// ---------- Người bán: ngồi trong sạp ----------
/** Sạp của mình theo server (Player.stall); NO_STALL = không có sạp. */
let myStall = NO_STALL;
/** Đang ngồi: đổi khi nhận "correct" kèm pose (server quyết định). */
let sitting = false;
let lastSeatReq = 0;
let lastCorrectT = 0;
const MOVE_KEYS = ["w", "s", "a", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];

function setSitting(v: boolean) {
  // Vừa ngồi xuống: camera ra lối đi nhìn vào người bán (thấy mình, quầy và biển tên).
  // Sau đó kéo để xoay (vd. ra sau lưng nhìn ra lối đi) / cuộn để zoom như khi đứng; đứng dậy thì giữ nguyên hướng.
  if (v && !sitting) camYaw = seatedCamYaw(my.x);
  sitting = v;
  if (me) avatars.setPose(me, v ? POSE_SIT : POSE_STAND, seatYawForX(my.x));
  renderSeatBtn();
}
/** Gửi sit/stand, tối đa 1 lần mỗi 0.4 s (giữ phím đi thì không gửi dồn). */
function requestSeat(kind: "sit" | "stand") {
  const now = performance.now();
  if (!room || now - lastSeatReq < 400) return;
  lastSeatReq = now;
  // Đang đi tới điểm vừa chạm mà bấm "Ngồi": bỏ điểm đến, nếu không frame sau sẽ gửi "stand" ngay.
  if (kind === "sit") moveTarget = null;
  room.send(kind);
}
/** Đứng cách mép trước quầy sạp mình ≤ 3 m (server cho tới 3.5 m). */
function canSitHere(): boolean {
  if (sitting || myStall < 0 || !me) return false;
  const slot = catalog.stalls.find((s) => s.id === myStall)?.slot;
  if (slot === undefined) return false;
  const c = counterFrontMid(slot);
  return Math.hypot(my.x - c.x, my.z - c.z) <= SIT_RANGE;
}
let seatBtnState = "";
function renderSeatBtn() {
  const s = !me || customizing ? "" : sitting ? "stand" : canSitHere() ? "sit" : "";
  if (s === seatBtnState) return;
  seatBtnState = s;
  $("seatBtn").classList.toggle("hidden", !s);
  $("seatBtn").textContent = s === "stand" ? "Đứng dậy (E)" : "Ngồi vào sạp (E)";
}
$("seatBtn").addEventListener("click", () => requestSeat(sitting ? "stand" : "sit"));

// ---------- Thắp hương ở bàn thờ Thần Tài (shared/incense.ts) ----------
/** Server đã giữ chỗ quỳ, đang tự đi tới (target = moveTarget lúc bắt đầu đi; đổi đích đến là thôi). */
let incensePending: { slot: number; target: XZ } | null = null;
let lastIncenseReq = 0;
/** Đứng gần bàn thờ, không ngồi, không đang thắp hương / đang đi tới chỗ quỳ. */
function canIncense(): boolean {
  return !!me && !!room && !sitting && !customizing && me.pose !== POSE_INCENSE && !incensePending &&
    Math.hypot(my.x - INCENSE_CENTER.x, my.z - INCENSE_CENTER.z) <= INCENSE_RANGE;
}
let incenseBtnShown = false;
function renderIncenseBtn() {
  const v = canIncense();
  if (v === incenseBtnShown) return;
  incenseBtnShown = v;
  $("incenseBtn").classList.toggle("hidden", !v);
}
function requestIncense() {
  const now = performance.now();
  if (!room || !canIncense() || now - lastIncenseReq < 800) return;
  lastIncenseReq = now;
  room.send("incense");
}
$("incenseBtn").addEventListener("click", requestIncense);
/** Server giữ cho chỗ quỳ số `slot` (cạnh người đang quỳ, theo hàng): tự đi tới đó. */
function onIncenseSlot(slot: number) {
  const s = INCENSE_SLOTS[slot];
  if (!s || !me || sitting) return;
  approach = null;
  arrivedAt = null;
  moveTarget = { x: s.x, z: s.z };
  incensePending = { slot, target: moveTarget };
  renderIncenseBtn();
}
/** Mỗi khung hình sau khi di chuyển: tới chỗ quỳ thì bắt đầu thắp hương (server xác nhận bằng Player.pose / Player.dance). */
function updateIncense(now: number) {
  const p = incensePending;
  if (!p) return;
  if (arrivedAt === p.target) {
    incensePending = null;
    arrivedAt = null;
    if (!room || !me || sitting) return;
    // Server tự đặt vào đúng chỗ quỳ khi nhận "incenseGo": không gửi "move" (có thể bị chặn tốc độ nếu còn cách xa).
    my.x = p.target.x; my.z = p.target.z;
    lastSent = { x: my.x, z: my.z, t: now };
    room.send("incenseGo");
    avatars.setPose(me, POSE_INCENSE);
    me.danceAt = serverNow();
    lastLocalPoseT = now;
    camYaw = -Math.PI / 2; // camera ra sau lưng, nhìn vào bàn thờ
  } else if (moveTarget !== p.target) incensePending = null;
}

/**
 * 4 lần/giây: theo dõi sạp của mình (admin có thể gán/gỡ lúc đang chơi), tự sửa tư thế nếu lỡ mất "correct",
 * cập nhật người ngồi tĩnh theo presence và theo người bán thật đang thấy, cập nhật nút Ngồi.
 */
let lastSeatTick = 0;
function seatTick(now: number) {
  // Ngay sau khi vào phòng, state có thể chưa có players (chưa nhận bản state đầu tiên): lỗi ở đây sẽ làm dừng cả vòng lặp vẽ.
  const st = room?.state.players?.get(myKey);
  if (st) {
    if (st.stall !== myStall) {
      myStall = st.stall;
      syncMeWithStall();
    }
    if ((st.pose === POSE_SIT) !== sitting && now - lastCorrectT > 1000) {
      my.x = st.x / POS_SCALE; my.z = st.z / POS_SCALE;
      setSitting(st.pose === POSE_SIT);
    }
    // Ngồi bệt / nằm: client đổi ngay khi bấm, server xác nhận sau; lệch quá 1 s thì theo server.
    if (me && !sitting && st.pose !== POSE_SIT && now - lastLocalPoseT > 1000) {
      if (st.pose !== me.pose) avatars.setPose(me, st.pose);
      // Mốc nhịp nhảy / mốc bắt đầu thắp hương do server quyết định.
      if (isDancePose(st.pose) || st.pose === POSE_INCENSE) me.danceAt = st.dance ?? me.danceAt;
    }
  }
  const seatedInView = new Set<number>();
  for (const r of remotes.values()) if (r.state.pose === POSE_SIT && r.state.stall >= 0) seatedInView.add(r.state.stall);
  if (sitting && myStall >= 0) seatedInView.add(myStall);
  const presence = room?.state?.presence;
  sellerSeats.sync(seatPlan({ stalls: catalog.stalls, presence: (id) => presence?.get(String(id)) ?? 0, seatedInView }));
  renderSeatBtn();
  renderIncenseBtn();
}

// ---------- Trang phục ----------
let customizing = false;
let previewYaw = 0;
/** Chiều cao nhân vật tính cả tai / mũ / tóc búi (m) và phần vùng trống nhân vật chiếm khi chọn trang phục trên màn hẹp. */
const CZ_AVATAR_H = 1.9, CZ_FIT_FRAC = 0.78;
/** Vùng màn hình còn trống giữa thanh trên cùng và bảng chọn trang phục (px), null nếu bảng chưa hiện. */
function customizerFreeBand(): { top: number; h: number } | null {
  const panel = $("customizer");
  if (panel.classList.contains("hidden")) return null;
  const top = $("brand").closest(".topbar")!.getBoundingClientRect().bottom + 4;
  const bottom = panel.getBoundingClientRect().top - 4;
  return bottom - top > 60 ? { top, h: bottom - top } : null;
}
/** Dịch khung hình lên (px > 0) bằng view offset của camera; 0 = bỏ dịch. Chỉ cập nhật khi đổi. */
let viewShift = 0;
function setViewShift(px: number) {
  if (px === viewShift && (px === 0 || camera.view?.enabled)) return;
  viewShift = px;
  if (px === 0) camera.clearViewOffset();
  else camera.setViewOffset(innerWidth, innerHeight, 0, px, innerWidth, innerHeight);
}
/** Trang phục đã xác nhận (đã lưu + gửi server). null = người dùng mới. Đăng nhập rồi thì lấy bản trong DB. */
let confirmedLook: Look | null = loadLook();

function startCustomize(firstTime: boolean) {
  if (!me || customizing) return;
  customizing = true;
  keys.clear();
  moveTarget = null;
  previewYaw = camYaw + Math.PI; // quay mặt về phía camera
  const before = { ...me.look };
  openCustomizer($("customizer"), {
    initial: before,
    firstTime,
    onChange: (l) => me && avatars.setLook(me, l),
    onDone: (l) => {
      customizing = false;
      confirmedLook = l;
      saveLook(l);
      room?.send("look", l); // gửi 1 lần, ~10 byte
      if (meInfo) saveLookToAccount(l);
    },
    onCancel: () => {
      customizing = false;
      if (me) avatars.setLook(me, confirmedLook ?? before);
    },
  });
}
$("outfitBtn").addEventListener("click", () => startCustomize(false));

// ---------- Đăng nhập ----------
/** Người đang đăng nhập (null = chưa đăng nhập hoặc chưa cấu hình Supabase). */
let meInfo: MeView | null = null;
/** Lỗi khi hỏi /api/me (tài khoản bị khóa, email trùng, server lỗi…) → hiện trên thẻ vào chợ. */
let meError = "";
/** /api/me trả 403 (bị khóa) hoặc 409 (email gắn với tài khoản khác): đăng nhập lại cũng không vào được → mời đăng xuất. */
let meBlocked = false;

async function loadMe() {
  meError = "";
  meBlocked = false;
  if (!(await accessToken())) { meInfo = null; return; }
  try {
    meInfo = await api<MeView>("/api/me");
  } catch (e) {
    meInfo = null;
    meError = (e as Error).message;
    meBlocked = e instanceof ApiError && (e.status === 403 || e.status === 409);
  }
}

/** Sạp của mình trong room vừa đổi (được duyệt thuê sạp, admin gán / gỡ): tải lại tài khoản → hiện / ẩn nút Quản lý sạp. */
function syncMeWithStall() {
  if (meInfo) void loadMe().then(renderUserBox);
}

function renderUserBox() {
  $("loginBtn").classList.toggle("hidden", !authEnabled() || meInfo !== null || meBlocked);
  $("loginBtn").textContent = `Đăng nhập ${loginName()}`;
  $("userBox").classList.toggle("hidden", meInfo === null);
  $("logoutBtn").classList.toggle("hidden", meInfo === null);
  renderMenuHead();
  $("sellerLink").classList.toggle("hidden", meInfo?.stallId == null);
  $("adminLink").classList.toggle("hidden", !meInfo?.staff);
  $("adminLinkText").textContent = staffTitle(meInfo?.staff); // cộng tác viên: "Quản lý chợ"
  dashboardMeChanged(meInfo); // ngăn kéo đang mở: theo quyền mới (mất quyền thì tự đóng)
  syncWon(); // món đấu giá đã thắng (giỏ hàng) theo tài khoản
  void summarizeOpenOrders();
  syncBuyerNotices(); // chip "Đơn chờ" theo tài khoản
}

// ---------- Popup báo đơn cho chủ sạp (orderToast.ts) ----------
// Tin "order" của room: có đơn mới / người mua báo đã chuyển khoản. Bấm popup → ngăn kéo Quản lý sạp, tab Đơn hàng.
configureOrderToasts(() => {
  if (!meInfo) return;
  showSellerOrders(meInfo, appConfig.imageBaseUrl, appConfig.supabaseAnonKey)
    .catch((e) => { console.warn("[dashboard] Không tải được:", e); location.href = "/seller/"; });
});

/** Sạp đã báo tóm tắt đơn đang mở (mỗi lần vào chợ / đổi tài khoản một lần). */
let summarizedFor = "";

/** Chủ sạp vừa vào chợ: còn đơn người mua đã báo chuyển khoản (hoặc đang chờ chuyển) thì hiện một popup tóm tắt. */
async function summarizeOpenOrders() {
  const key = meInfo?.stallId != null ? `${meInfo.id}:${meInfo.stallId}` : "";
  if (key === summarizedFor) return;
  summarizedFor = key;
  if (!key) { clearToasts(); return; }
  try {
    const open = await staffApi("/api/seller").orders({ status: "open" });
    if (summarizedFor !== key) return;
    const claimed = open.filter((o) => o.status === "claimed").length;
    const pending = open.length - claimed;
    if (!open.length) return;
    showToast(claimed
      ? { key: "summary", tone: "paid", title: `💸 ${claimed} đơn chờ bạn xác nhận chuyển khoản`,
        body: (pending ? `Thêm ${pending} đơn đang chờ người mua chuyển khoản. ` : "") + "Bấm để xem đơn hàng." }
      : { key: "summary", tone: "new", title: `🛒 ${pending} đơn đang chờ người mua chuyển khoản`, body: "Bấm để xem đơn hàng." });
  } catch (e) { console.warn("[orders] Không tải được đơn đang mở:", e); }
}

// ---------- Menu tài khoản (bấm avatar trên thanh trên cùng) ----------
/** Đầu menu: tên tài khoản; khách thì tên đã nhập khi vào chợ. */
function renderMenuHead() {
  $("menuName").textContent = meInfo?.displayName ?? (myName || "Khách");
  $("menuEmail").textContent = meInfo?.email ?? (authEnabled() ? "Chưa đăng nhập" : "");
}
function setMenuOpen(open: boolean) {
  $("userMenu").classList.toggle("hidden", !open);
  $("meBadge").setAttribute("aria-expanded", String(open));
  if (open) ($("userMenu").querySelector("button:not(.hidden):not(:disabled)") as HTMLButtonElement | null)?.focus();
}
const menuOpen = () => !$("userMenu").classList.contains("hidden");
$("meBadge").addEventListener("click", () => setMenuOpen(!menuOpen()));
// Chọn một mục (handler riêng của mục vẫn chạy) → đóng menu.
$("userMenu").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("button")) setMenuOpen(false); });
// Bấm ra ngoài / Esc → đóng.
addEventListener("pointerdown", (e) => {
  if (menuOpen() && !(e.target as HTMLElement).closest(".me-wrap")) setMenuOpen(false);
}, true);
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menuOpen()) { setMenuOpen(false); $("meBadge").focus(); }
});
renderMenuHead();

/** Quản trị / quản lý sạp mở ở ngăn kéo bên phải, không rời chợ (dashboard.ts). Trang /admin/, /seller/ vẫn còn. */
function openDash(mode: DashMode) {
  if (!meInfo) return;
  toggleDashboard(mode, meInfo, appConfig.imageBaseUrl, appConfig.supabaseAnonKey)
    .catch((e) => { console.warn("[dashboard] Không tải được:", e); location.href = mode === "admin" ? "/admin/" : "/seller/"; });
}
$("sellerLink").addEventListener("click", () => openDash("seller"));
$("adminLink").addEventListener("click", () => openDash("admin"));

/** Trang phục theo tài khoản: lưu nền, lỗi thì chỉ cảnh báo (localStorage vẫn giữ bản sao). */
function saveLookToAccount(look: Look) {
  api<MeView>("/api/me", { method: "PATCH", body: JSON.stringify({ look }) })
    .then((m) => { if (meInfo) meInfo.look = m.look; })
    .catch((e) => console.warn("[me] Không lưu được trang phục:", e));
}

/** Ghi một dòng thông báo vào khung chat. */
function note(text: string) {
  const div = document.createElement("div");
  div.className = "note";
  div.textContent = text;
  pushChatLine(div);
}

/**
 * Khung chat giữ CHAT_HISTORY dòng gần nhất (dòng cũ mờ dần như trước; đang gõ chat thì hiện lại cả lịch sử, cuộn được).
 * Đang xem ở cuối thì tự cuộn xuống dòng mới; đang cuộn lên đọc lại thì không kéo xuống.
 */
const CHAT_HISTORY = 50;
function pushChatLine(div: HTMLElement) {
  const log = $("chatLog");
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  log.append(div);
  while (log.children.length > CHAT_HISTORY) log.firstElementChild!.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}
/** "Ẩn tin người này" (theo phiên trong chợ, mất khi tải lại trang): bấm tên trong khung chat để ẩn / hiện lại. */
const mutedChat = new Set<string>();
// Thôi gõ chat: về cuối lịch sử để dòng mới (đang hiện) không bị khuất ở dưới.
$("chatInput").addEventListener("blur", () => { const log = $("chatLog"); log.scrollTop = log.scrollHeight; });
// Bấm vào khung chat không làm ô chat mất focus (lịch sử chỉ hiện khi đang gõ chat).
$("chatLog").addEventListener("mousedown", (e) => e.preventDefault());
$("chatLog").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("b[data-from]");
  const from = b?.dataset.from;
  if (!b || !from || from === myKey) return;
  const who = (b.textContent ?? "").replace(/:$/, "");
  if (mutedChat.has(from)) { mutedChat.delete(from); note(`Đã hiện lại tin của ${who}`); return; }
  if (!confirm(`Ẩn tin của ${who}?\n\nChỉ ẩn ở máy bạn, tới khi tải lại trang. Bấm lại tên này để hiện lại.`)) return;
  mutedChat.add(from);
  note(`Đã ẩn tin của ${who}`);
});

$("loginBtn").addEventListener("click", () => { void signIn(); });
$("joinLoginBtn").addEventListener("click", () => { void signIn(); });
// Đăng xuất: tải lại trang → về màn hình đăng nhập (cách đơn giản và chắc chắn đúng nhất).
$("logoutBtn").addEventListener("click", async () => { clearCart(); await signOut(); location.reload(); });
$("joinLogoutBtn").addEventListener("click", async () => { clearCart(); await signOut(); location.reload(); });
// ---------- Mua hàng ----------
const renderCartBtn = () => {
  const n = cartCount() + unpaidWonCount(); // món đấu giá đã thắng, chưa thanh toán cũng nằm trong giỏ
  $("cartBtn").textContent = `Giỏ (${n})`;
  $("cartBtn").classList.toggle("hidden", n === 0);
};
onCartChange(renderCartBtn);
onWonChange(renderCartBtn);
// Người mua: chip "🧾 Đơn chờ (N)" cạnh nút Giỏ + nhắc món đấu giá đã thắng chưa thanh toán (buyerNotices.ts).
mountBuyerNotices({ meId: () => meInfo?.id ?? null, anchor: $("cartBtn") });
renderCartBtn();

// ---------- Đấu giá ----------
// Bảng góc phải (mọi nơi trong chợ), popup món, thanh trả nhanh + thông báo chat khi đứng gần sân khấu (auction/*).
configureAuctionUi({ imageBase: appConfig.imageBaseUrl, meId: () => meInfo?.id ?? null, signIn: () => { void signIn(); } });

// ---------- Thuê sạp: nút "Thuê sạp" dưới biển tên ô trống khi đứng gần (rent.ts) ----------
const rentBtn = new RentButton({
  me: () => meInfo,
  login: () => { void signIn(); },
  blocked: () => !me || customizing || uiLocked() || document.body.classList.contains("photo-mode"),
});
const vacantSlots = () => market.slots.filter((s) => !s.stall);
mountAuctionBoard($("rightCol"));
const quickBid = mountQuickBid();
/** Đứng ở sân trước / trên sân khấu: thấy thanh trả nhanh và thông báo đấu giá trong khung chat. */
let nearStage = false;
/** Thông báo "Đang đấu giá" tự tắt sau chừng này (ms). */
const AUCTION_TOAST_MS = 20_000;
void loadAuction();
onAuctionEvent((e, s) => {
  const meId = meInfo?.id ?? null;
  if (e.type === "end" || e.type === "cancel") {
    const l = s.lastResult;
    if (l && l.id === e.lotId) {
      if (nearStage) note(resultLine(l, meId));
      if (l.result === "sold" && meId && l.winner?.id === meId) { void loadWon(true); openWinModal(l); }
    }
  }
  // Bắt đầu một món: mọi người trong chợ đều nghe tiếng chiêng và thấy thông báo (bấm → đi ra sân khấu).
  if (e.type === "start") {
    playAuctionStart();
    note(`🔨 Bắt đầu đấu giá: ${e.title}${nearStage ? "" : " — ra sân khấu để trả giá"}`);
    if (!nearStage) {
      const key = "auction-" + e.lotId;
      showToast({
        key, tone: "auction", title: `🔨 Đang đấu giá: ${e.title}`, body: "Bấm để đi tới sân khấu tham gia trả giá",
        open: () => goToEvent({ place: "stage", stall: "" }),
      });
      setTimeout(() => dismissToast(key), AUCTION_TOAST_MS);
    }
    return;
  }
  if (!nearStage) return;
  if (e.type === "bid") note(`🔨 ${e.name} trả ${vnd(e.amount)}${e.extended ? " · ⏱ cộng thêm giờ" : ""}`);
});
/** Món đã thắng của mình: tải khi đăng nhập / đổi tài khoản. */
let wonFor: string | null = null;
function syncWon() {
  const id = meInfo?.id ?? null;
  if (id === wonFor) return;
  wonFor = id;
  void loadWon(id !== null);
}
$("cartBtn").addEventListener("click", () => openCheckout());
$("ordersBtn").addEventListener("click", () => { void openMyOrders(); });
// Chân popup sản phẩm: "Còn N" + Thêm vào giỏ + Mua ngay (thay nút "Mua – Sắp có" của bước 4).
setStockSource(stockOf);
// Sạp chưa nhận đặt hàng online (cờ trong catalog hiện tại) → nút mua thành dòng báo, giỏ không cho đặt.
setOrderGate(acceptsOrdersOf);
setProductActions((stall, product) => buyButton({ id: stall.id, name: stall.name },
  { id: product.id, name: product.name, price: product.price }));

// ---------- Thẻ "Vào chợ" ----------
/**
 * guest: chưa cấu hình Supabase → tự nhập tên như trước.
 * checking: đang kiểm tra đăng nhập · login: cần đăng nhập Google
 * blocked: tài khoản bị khóa / email trùng → chỉ cho đăng xuất
 * confirm: đã đăng nhập lần đầu → hỏi có đổi tên không · joining: đang vào phòng.
 * replaced: tài khoản này vừa vào chợ ở tab khác → mời vào lại ở tab này.
 */
type JoinView = "guest" | "checking" | "login" | "blocked" | "confirm" | "joining" | "replaced";
let joinView: JoinView = "checking";

function showJoin(view: JoinView, err = "") {
  joinView = view;
  $("join").classList.remove("hidden");
  const status: Partial<Record<JoinView, string>> = {
    checking: "Đang kiểm tra đăng nhập…",
    // Webview Zalo / Facebook…: Google chặn đăng nhập ở đây → nút bên dưới mở hướng dẫn mở bằng Chrome / Safari (auth.ts).
    login: inAppBrowser() ? `Google không cho đăng nhập trong ${inAppBrowser()!.app} — hãy mở chợ bằng Chrome / Safari.` : `Đăng nhập bằng ${loginName()} để vào chợ`,
    blocked: "Tài khoản này không vào được chợ",
    joining: "Đang vào chợ…",
    replaced: MSG_REPLACED,
  };
  $("joinStatus").textContent = status[view] ?? "";
  $("joinStatus").classList.toggle("hidden", !status[view]);
  $("joinIntro").classList.toggle("hidden", view !== "guest");
  const askName = view === "guest" || view === "confirm";
  $("nameChoice").classList.toggle("hidden", view !== "confirm");
  $("nameWarn").classList.toggle("hidden", view !== "confirm");
  renderNameChoice();
  $("joinBtn").textContent = view === "confirm" ? "Vào chợ" : view === "replaced" ? "Vào chợ ở tab này" : "Đi dạo";
  $("joinBtn").classList.toggle("hidden", !askName && view !== "replaced");
  $("joinLoginBtn").classList.toggle("hidden", view !== "login");
  $("joinLoginBtn").textContent = inAppBrowser() ? "Mở bằng Chrome / Safari" : `Đăng nhập ${loginName()}`;
  $("nameSource").textContent = loginName() === "SSO" ? "tài khoản công ty" : "Google";
  $("joinLogoutBtn").classList.toggle("hidden", view !== "blocked");
  $("joinErr").textContent = err;
  if (view === "guest") $("nameInput").focus();
}

/**
 * Lần đầu đăng nhập: chọn "Dùng tên Google" (không có ô nhập) hoặc "Tự đặt tên khác" (hiện ô nhập). Khách (không đăng nhập)
 * chỉ có ô nhập như trước.
 */
function nameMode(): string {
  return (document.querySelector('input[name="nameMode"]:checked') as HTMLInputElement | null)?.value ?? "google";
}
function renderNameChoice() {
  const custom = joinView === "confirm" && nameMode() === "custom";
  const show = joinView === "guest" || custom;
  $("nameInput").classList.toggle("hidden", !show);
  ($("nameInput") as HTMLInputElement).required = show;
  if (custom) $("nameInput").focus();
}
for (const r of document.querySelectorAll('input[name="nameMode"]')) r.addEventListener("change", renderNameChoice);

/** Đã biết trạng thái đăng nhập → chưa đăng nhập: nút Google; lần đầu: hỏi tên; còn lại: vào luôn. */
function proceedLoggedIn() {
  if (joined || joinView === "joining") return;
  if (!meInfo) { showJoin(meBlocked ? "blocked" : "login", meError); return; }
  if (meInfo.look) confirmedLook = meInfo.look;
  else if (confirmedLook) saveLookToAccount(confirmedLook); // trang phục chọn trước khi có tài khoản
  if (!meInfo.nameConfirmed) {
    $("googleName").textContent = meInfo.displayName;
    ($("nameInput") as HTMLInputElement).value = "";
    showJoin("confirm");
    return;
  }
  void startJoin();
}

/** Chờ khởi tạo đăng nhập (tối đa 8 giây, quá thì coi như chưa đăng nhập). */
async function bootJoin() {
  if (!loginConfigured(appConfig)) { bootGuest(); return; }
  showJoin("checking");
  const ready = initAuth(appConfig).catch((e) => console.warn("[auth] Khởi tạo đăng nhập lỗi:", e));
  const late = await Promise.race([ready.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), 8000))]);
  if (!authEnabled()) { bootGuest(); return; }
  if (!late) await loadMe();
  renderUserBox();
  proceedLoggedIn();
  void ready.then(async () => {
    if (late) { await loadMe(); renderUserBox(); proceedLoggedIn(); }
    onAuthChange(async (event) => {
      // Đăng xuất (kể cả ở tab khác) khi đang trong chợ → tải lại trang.
      if (event === "SIGNED_OUT" && joined) { location.reload(); return; }
      await loadMe();
      renderUserBox();
      if (!joined && (joinView === "login" || joinView === "checking")) proceedLoggedIn();
    });
  });
}

/** Chưa cấu hình Supabase: như trước — nhập tên (hoặc ?name=... để vào thẳng, tiện cho test tự động). */
function bootGuest() {
  renderUserBox();
  const qsName = new URLSearchParams(location.search).get("name");
  showJoin("guest");
  if (qsName) { guestName = qsName; void startJoin(); return; }
  ($("nameInput") as HTMLInputElement).value = loadName();
}

$("joinForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (joinView === "replaced") { void startJoin(); return; } // vào lại ở tab này (tab kia sẽ bị ngắt)
  const name = ($("nameInput") as HTMLInputElement).value.replace(/\s+/g, " ").trim().slice(0, NAME_MAX_LEN);
  if (joinView === "guest") { if (name) { guestName = name; void startJoin(); } return; }
  if (joinView !== "confirm" || !meInfo) return;
  // Lần đầu: giữ tên Google hoặc tự đặt tên — chọn một lần, server khóa luôn (không đổi được nữa).
  let body: { confirmName: true } | { displayName: string };
  if (nameMode() === "custom") {
    if (!name) { $("joinErr").textContent = "Nhập tên bạn muốn dùng"; return; }
    if (!confirm(`Dùng tên "${name}" trong chợ?\n\nTên chỉ chọn được một lần, sau khi vào chợ sẽ không đổi được nữa.`)) return;
    body = name === meInfo.displayName ? { confirmName: true } : { displayName: name };
  } else body = { confirmName: true };
  ($("joinBtn") as HTMLButtonElement).disabled = true;
  try {
    meInfo = await api<MeView>("/api/me", { method: "PATCH", body: JSON.stringify(body) });
    renderUserBox();
    void startJoin();
  } catch (err) {
    $("joinErr").textContent = `Không lưu được tên: ${(err as Error).message}`;
  } finally {
    ($("joinBtn") as HTMLButtonElement).disabled = false;
  }
});

// ---------- Vào phòng ----------
let joined = false; // đã từng vào thành công → nếu mất phòng thì tự vào lại
/** Tên khách tự nhập (chỉ dùng khi không đăng nhập). */
let guestName = "";

/** Server từ chối vì đăng nhập (chưa đăng nhập / phiên hỏng / bị khóa) → không thử lại. */
const isAuthRejection = (e: unknown) => (e as { code?: unknown } | null)?.code === JOIN_AUTH_REJECTED;

async function join() {
  const name = meInfo?.displayName ?? guestName;
  myName = name;
  if (!meInfo) saveName(name);
  const client = new Client(SERVER_URL);
  // Người cũ gửi kèm trang phục đã lưu; người mới để server chọn ngẫu nhiên rồi mở bảng chọn.
  // Khi vào lại sau sự cố, gửi kèm vị trí cũ để không bị đưa về đầu dãy.
  const opts: Record<string, unknown> = { name };
  // Token lấy mới mỗi lần vào (supabase-js / keycloak-js tự làm mới token sắp hết hạn).
  if (authEnabled()) {
    const token = await accessToken();
    if (token) opts.token = token;
  }
  // Chỉ khi chạy Vite dev: ?devToken=… để thử người bán với server demo (npm run demo:presence).
  // Bản build bỏ hẳn nhánh này; server thật vẫn kiểm tra token như JWT bình thường.
  if (import.meta.env.DEV && !opts.token) {
    const dt = new URLSearchParams(location.search).get("devToken");
    if (dt) opts.token = dt;
  }
  if (confirmedLook) opts.look = confirmedLook;
  if (joined) { opts.x = my.x; opts.z = my.z; }
  room = await client.joinOrCreate(ROOM_NAME, opts);
  joined = true;
  // Vào lại phòng (server khởi động lại): sạp có thể đã đổi trong lúc mất kết nối.
  if (opts.x !== undefined) scheduleCatalogReload();
  // Vào chợ lần đầu: xuất hiện ngoài cổng (randomSpawn) → camera nhìn về giữa cổng, hơi ngẩng lên (đặt khi có vị trí, onAdd).
  const firstJoin = opts.x === undefined;
  myKey = room.sessionId;
  $("meBadge").textContent = name.slice(0, 1).toUpperCase();
  renderMenuHead();
  ($("outfitBtn") as HTMLButtonElement).disabled = false;
  setConn("ok", "Đã kết nối");

  // Nội suy người khác bằng Predict của Colyseus 0.18 (mode lerp, trễ ~1.5 tick).
  try {
    predict = Predict.get(room, { mode: "lerp", delay: INTERP_DELAY_MS });
    predict.attachAll("players", { fields: ["x", "z"] });
  } catch (e) {
    console.warn("Predict không khả dụng, dùng giá trị thô:", e);
    predict = null;
  }

  const cb: any = Callbacks.get(room);
  cb.onAdd("players", (p: any, key: string) => {
    const a = avatars.add(p.x / POS_SCALE, p.z / POS_SCALE, toLook(p.look));
    if (key === myKey) {
      me = a;
      my.x = p.x / POS_SCALE;
      my.z = p.z / POS_SCALE;
      if (firstJoin) { camYaw = spawnCamYaw(my.x, my.z); camPitch = SPAWN_CAM_PITCH; }
      // Tên do server quyết định (người đăng nhập: tên trong DB).
      myName = p.name || myName;
      myStall = p.stall ?? NO_STALL;
      // Vào lại sau khi mất kết nối (điện thoại chuyển app, server khởi động lại…) đúng lúc được duyệt thuê sạp / bị gỡ sạp:
      // seatTick không thấy "đổi sạp" nữa nên phải so ngay với tài khoản đang giữ.
      if (meInfo && (meInfo.stallId ?? NO_STALL) !== myStall) syncMeWithStall();
      sitting = false;
      // Lần đầu vào chợ (chưa lưu trang phục) → mở bảng chọn ngay.
      if (!confirmedLook) startCustomize(true);
    } else {
      remotes.set(key, { key, name: p.name, state: p, avatar: a, snapUntil: 0 });
    }
    // Đổi tên hiển thị (chính mình hoặc người khác): nhãn trên đầu vẽ lại theo tên mới.
    cb.listen(p, "name", (n: string) => {
      if (!n) return;
      if (key === myKey) myName = n;
      else { const r = remotes.get(key); if (r) r.name = n; }
    });
    // Người khác đổi trang phục: chỉ các trường uint8 thay đổi được gửi tới.
    cb.onChange(p.look, () => {
      if (key === myKey && customizing) return; // đang xem trước cục bộ
      avatars.setLook(a, toLook(p.look));
    });
  });
  // Với AOI, onRemove cũng xảy ra khi người đó đi ra khỏi tầm nhìn (không chỉ khi thoát).
  cb.onRemove("players", (_p: any, key: string) => {
    const r = remotes.get(key);
    if (r) { avatars.remove(r.avatar); remotes.delete(key); }
  });
  // Tổng số người trong chợ do server gửi (không phụ thuộc tầm nhìn).
  cb.listen("online", (n: number) => { $("ccu").textContent = String(n); });

  room.onMessage("correct", (m: CorrectMsg) => {
    my.x = m.x; my.z = m.z;
    lastCorrectT = performance.now();
    if (m.pose !== undefined) setSitting(m.pose === POSE_SIT); // ngồi/đứng: vị trí và tư thế đổi cùng lúc
  });
  room.onMessage("sitDenied", (reason: string) => note(reason));
  room.onMessage("incenseSlot", (slot: number) => onIncenseSlot(slot));
  room.onMessage("incenseDenied", (reason: string) => note(reason));
  room.onMessage("tossLane", (m: TossLaneMsg) => ringToss.onLane(m));
  room.onMessage("tossDenied", (reason: string) => ringToss.onDenied(reason));
  room.onMessage("tossRes", (m: TossResMsg) => ringToss.onResult(m));
  room.onMessage("tossBoard", (b: TossBoard) => ringToss.setBoard(b));
  room.onMessage("pong", onPong);
  room.onMessage("catalog", () => scheduleCatalogReload());
  // Đấu giá: server gửi trạng thái mỗi khi đổi; vào (lại) phòng thì tải lại một lần cho chắc (có thể đã lỡ tin lúc mất kết nối).
  room.onMessage("auction", (m: AuctionMessage) => applyAuctionMessage(m));
  void loadAuction();
  // Ban quản lý báo cả chợ (popup + chuông).
  room.onMessage("shout", (m: ShoutMsg) => showShout(m));
  room.onMessage("emote", (m: EmoteMsg) => {
    const r = remotes.get(m.from);
    if (!r) return;
    avatars.playEmote(r.avatar, m.id);
    if (m.id === EMOTE_LAUGH) reactions.spawn(m.from, LAUGH_REACTION, performance.now());
  });
  room.onMessage("react", (m: EmoteMsg) => {
    if (remotes.has(m.from)) reactions.spawn(m.from, m.id, performance.now());
  });
  // Có người vừa đặt mua ở sạp gần mình: tiếng thanh toán, nhỏ dần theo khoảng cách, lệch trái / phải theo hướng camera.
  room.onMessage("purchase", (m: PurchaseMsg) => {
    const s = catalogStall(m.stall);
    if (!s) return;
    const at = counterFrontMid(s.slot);
    const dx = at.x - my.x, dz = at.z - my.z, d = Math.hypot(dx, dz);
    const near = Math.max(0, 1 - d / PURCHASE_SOUND_RADIUS);
    const right = _sfxRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const pan = d > 0.5 ? ((dx * right.x + dz * right.z) / d) * 0.7 : 0;
    playCashRegister(0.15 + 0.85 * near * near, pan);
  });
  // Chỉ chủ sạp nhận (server lọc theo tài khoản): popup giữ tới khi tắt / bấm; tab Đơn hàng đang mở thì tải lại ngay.
  // Admin xác nhận / từ chối lượt ủng hộ: bảng vinh danh mới (+ lời cảm ơn cho mọi người).
  room.onMessage("donations", (m: DonationMsg) => {
    const r = applyDonationMsg(m);
    if (r) { note(r.text); donationHud.flash(r.name); refreshTicker(true); } // lượt mới: chạy lại từ đầu
  });
  // Tin riêng cho tài khoản này: đơn của mình đổi trạng thái, admin đổi thanh toán / hủy / mời mua món đấu giá.
  room.onMessage("notice", (m: UserNotice) => applyUserNotice(m));
  room.onMessage("order", (m: OrderNoticeMsg) => {
    showToast(noticeToToast(m));
    dispatchEvent(new Event(ORDERS_REFRESH));
    if (m.kind === "claimed") playCashRegister(0.6, 0);
  });
  room.onMessage("chat", (m: ChatMsg) => {
    if (mutedChat.has(m.from)) return; // đã "Ẩn tin người này"
    const who = m.from === myKey ? myName : remotes.get(m.from)?.name ?? "?";
    bubbles.show(m.from, m.text, performance.now());
    const div = document.createElement("div");
    div.innerHTML = `<b></b> `;
    const b = div.querySelector("b")!;
    b.textContent = who + ":";
    b.dataset.from = m.from;
    if (m.from !== myKey) b.title = "Bấm để ẩn tin người này";
    div.append(m.text);
    pushChatLine(div);
  });
  // Server bỏ tin gửi dồn / lặp lại: báo nhẹ trong khung chat.
  room.onMessage("chatDenied", (text: string) => note(text));
  // Rớt mạng ngắn: SDK tự kết nối lại vào ĐÚNG phòng cũ (server giữ chỗ RECONNECT_SECONDS giây).
  room.onDrop(() => setConn("wait", "Mất kết nối, đang thử lại…"));
  room.onReconnect(() => setConn("ok", "Đã kết nối"));
  // Mất phòng hẳn (server khởi động lại / Render ngủ dậy): dọn cảnh rồi vào lại phòng mới.
  const thisRoom = room;
  room.onLeave((code: number) => {
    if (room !== thisRoom) return;
    resetWorld();
    // Cùng tài khoản vừa vào chợ ở tab khác: không tự vào lại (sẽ giành qua giành lại).
    if (code === JOIN_REPLACED) { setConn("bad", MSG_REPLACED); showJoin("replaced"); return; }
    // Admin vừa khóa tài khoản: server ngắt ngay, không tự vào lại.
    if (code === JOIN_AUTH_REJECTED) { setConn("bad", "Tài khoản đã bị khóa"); showJoin("blocked", "Tài khoản đã bị khóa"); return; }
    void rejoin();
  });

  room.send("ping", performance.now());
}

setInterval(() => room?.send("ping", performance.now()), 2000);

function resetWorld() {
  for (const r of remotes.values()) avatars.remove(r.avatar);
  remotes.clear();
  if (me) avatars.remove(me);
  me = null;
  sitting = false;
  myStall = NO_STALL;
  renderSeatBtn();
  room = null;
  predict = null;
}

let rejoinAttempt = 0;
async function rejoin() {
  rejoinAttempt++;
  const wait = Math.min(1000 * 2 ** (rejoinAttempt - 1), 10000);
  setConn("wait", `Server đang khởi động lại, vào lại sau ${Math.round(wait / 1000)}s…`);
  await new Promise((r) => setTimeout(r, wait));
  try {
    await join();
    rejoinAttempt = 0;
  } catch (e) {
    if (isAuthRejection(e)) { authRejected(e); return; }
    void rejoin();
  }
}

/** Bị từ chối vì đăng nhập: hiện lại thẻ đăng nhập kèm lý do, không thử lại. */
function authRejected(e: unknown) {
  rejoinAttempt = 0;
  setConn("bad", "Cần đăng nhập");
  showJoin("login", (e as Error)?.message ?? "");
}

function setConn(kind: "ok" | "bad" | "wait", text: string) {
  $("connDot").className = "dot " + (kind === "wait" ? "" : kind);
  $("connText").textContent = text;
}

async function startJoin() {
  const view = joinView;
  showJoin("joining");
  // Thử vài lần: trên Render Free server có thể đang "ngủ dậy" (~1 phút).
  for (let i = 0; i < 6; i++) {
    try {
      await join();
      $("join").classList.add("hidden");
      $("joinErr").textContent = "";
      afterFirstJoin();
      return;
    } catch (e: any) {
      if (isAuthRejection(e)) { authRejected(e); return; }
      $("joinErr").textContent = `Đang chờ server (lần ${i + 1})… ${e?.message ?? ""}`;
      setConn("wait", "Đang chờ server…");
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  // Hết lượt: cho người dùng bấm vào lại (khách: form tên; đăng nhập: thẻ xác nhận tên).
  showJoin(view === "guest" ? "guest" : view === "replaced" ? "replaced" : "confirm", "Không kết nối được server. Thử tải lại trang sau ít phút.");
  setConn("bad", "Lỗi kết nối");
}
void bootJoin();

// ---------- Điều khiển ----------
const keys = new Set<string>();
const isTyping = () => document.activeElement?.tagName === "INPUT";
addEventListener("keydown", (e) => {
  if (isTyping() || customizing || uiLocked()) return; // popup đang mở: không đi, không mở chat
  if (ringToss.keydown(e)) return;
  if (e.key === "Enter") { e.preventDefault(); $("chatInput").focus(); return; }
  if (e.key.toLowerCase() === "e") {
    if (!e.repeat) {
      if (sitting) requestSeat("stand"); else if (canSitHere()) requestSeat("sit"); else if (canIncense()) requestIncense();
      else if (ringToss.near) ringToss.start();
    }
    return;
  }
  if (e.key.toLowerCase() === "f" && shooting.near) {
    if (!e.repeat) void shooting.start();
    return;
  }
  if (e.key === "Escape" && (emoteMenuOpen() || dancePickOpen())) { toggleEmoteMenu(false); closeDancePick(); return; }
  if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.altKey && !e.metaKey) { if (!e.repeat) photo.shoot(); return; }
  // Phím 1–9, 0, -, =: động tác theo thứ tự trong bảng (không nhận Ctrl/Alt/Cmd + phím của trình duyệt).
  const n = e.key.length === 1 ? EMOTE_KEYS.indexOf(e.key) : -1;
  if (n >= 0 && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
    doEmote(EMOTES[n].id);
    return;
  }
  keys.add(e.key.toLowerCase());
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => {
  keys.clear();
  // Bấm vào trình phát YouTube làm iframe (trang khác) giữ focus → phím WASD không tới chợ nữa. Trả focus về trang
  // ngay (cú bấm trong trình phát vẫn có tác dụng; trình phát đã tắt điều khiển bằng bàn phím).
  setTimeout(() => {
    const a = document.activeElement;
    if (a instanceof HTMLIFrameElement && a.closest("#ytHost")) { a.blur(); window.focus(); }
  }, 0);
});
// Mở popup giữa lúc đang giữ phím hoặc đang đi tới điểm đã chạm → dừng lại.
onUiLockChange((locked) => { if (locked) { keys.clear(); moveTarget = null; } });

$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("chatInput") as HTMLInputElement;
  const text = input.value.trim();
  // Lệnh "/vẫy", "/nằm"…: làm động tác, không gửi thành chat.
  const cmd = emoteFromCommand(text);
  if (cmd) doEmote(cmd.id);
  else if (cmd === undefined) note("Lệnh động tác: " + EMOTES.map((x) => "/" + x.cmds[0]).join(" "));
  else if (text && !room?.connection.isOpen) { note("Chưa gửi được: đang mất kết nối, thử lại sau ít giây"); return; } // giữ chữ đã gõ
  else if (text) room.send("chat", text);
  input.value = "";
  input.blur();
});

// ---------- Động tác (giơ tay, vẫy, nhảy, ngồi bệt, nằm…) ----------
let lastEmoteT = -Infinity;
/** Lần cuối máy mình tự đổi tư thế (bấm động tác / đi để đứng dậy): chờ server xác nhận trước khi đối chiếu. */
let lastLocalPoseT = -Infinity;
/**
 * Làm động tác: diễn ngay ở máy mình rồi báo server (server chuyển động tác ngắn cho người xung quanh,
 * tư thế giữ thì lưu vào Player.pose). Bấm lại tư thế đang giữ = đứng dậy.
 */
function doEmote(id: number) {
  const e = emoteById(id);
  if (!e || !me || !room || customizing) return;
  if (sitting && !e.seated) { note("Đang ngồi ghế chỉ mời khách được. Đứng dậy (E) để làm động tác khác"); return; }
  const now = performance.now();
  if (now - lastEmoteT < EMOTE_COOLDOWN_MS) return;
  // Bắt đầu nhảy mà gần đó có người đang nhảy cùng điệu: hỏi nhảy một mình hay nhảy cùng ai.
  if (e.pose !== undefined && isDancePose(e.pose) && me.pose !== e.pose && !pickedSolo && openDancePick(e)) return;
  pickedSolo = false;
  lastEmoteT = lastLocalPoseT = now;
  if (e.pose !== undefined) {
    moveTarget = null;
    avatars.setPose(me, me.pose === e.pose ? POSE_STAND : e.pose);
    if (isDancePose(me.pose)) me.danceAt = serverNow(); // nhảy một mình: nhịp riêng từ bây giờ
  } else {
    if (!sitting && me.pose !== POSE_STAND) avatars.setPose(me, POSE_STAND);
    avatars.playEmote(me, id);
    if (id === EMOTE_LAUGH) reactions.spawn(myKey, LAUGH_REACTION, now);
  }
  room.send("emote", id);
  renderEmoteMenu();
}

// ---------- Nhảy cùng ai ----------
/** Người đang nhảy trong bán kính này mới được gợi ý "nhảy cùng". */
const DANCE_PICK_RADIUS = 12;
const dancePick = $("dancePick");
const dancePickOpen = () => !dancePick.classList.contains("hidden");
const closeDancePick = () => dancePick.classList.add("hidden");
/** Đã chọn "Nhảy một mình" trong bảng: lần doEmote kế tiếp không hỏi lại. */
let pickedSolo = false;

/**
 * Mở bảng chọn nếu gần đó có người đang nhảy cùng điệu `e`; trả về false (không mở) nếu không có ai → nhảy một mình luôn.
 * Người cùng mốc nhịp gộp thành một nhóm: "Nhảy cùng An, Bình".
 */
function openDancePick(e: Emote): boolean {
  const groups = new Map<number, { names: string[]; key: string; dist: number }>();
  for (const r of remotes.values()) {
    if (r.state.pose !== e.pose || r.avatar.dist > DANCE_PICK_RADIUS) continue;
    const g = groups.get(r.state.dance);
    if (g) { g.names.push(r.name); if (r.avatar.dist < g.dist) { g.dist = r.avatar.dist; g.key = r.key; } }
    else groups.set(r.state.dance, { names: [r.name], key: r.key, dist: r.avatar.dist });
  }
  if (!groups.size) return false;
  toggleEmoteMenu(false);
  const title = document.createElement("p");
  title.textContent = "Nhảy cùng nhịp với ai?";
  const solo = document.createElement("button");
  solo.type = "button";
  solo.textContent = `${e.icon} ${e.label} một mình`;
  solo.addEventListener("click", () => { closeDancePick(); pickedSolo = true; doEmote(e.id); });
  const items = [...groups.values()].sort((a, b) => a.dist - b.dist).slice(0, 5).map((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    const names = g.names.length > 3 ? `${g.names.slice(0, 3).join(", ")} +${g.names.length - 3}` : g.names.join(", ");
    b.textContent = `👯 Nhảy cùng ${names}`;
    b.title = g.names.join(", ");
    b.addEventListener("click", () => { closeDancePick(); danceWith(g.key); });
    return b;
  });
  dancePick.replaceChildren(title, ...items, solo);
  dancePick.classList.remove("hidden");
  items[0]?.focus();
  return true;
}

/** Nhảy cùng người `key`: lấy ngay điệu và mốc nhịp của họ (server xác nhận bằng Player.pose / Player.dance). */
function danceWith(key: string) {
  const r = remotes.get(key);
  if (!me || !room || !r || !isDancePose(r.state.pose)) return;
  const now = performance.now();
  lastEmoteT = lastLocalPoseT = now;
  moveTarget = null;
  avatars.setPose(me, r.state.pose);
  me.danceAt = r.state.dance;
  room.send("dance", { with: key } satisfies DanceMsg);
  renderEmoteMenu();
}

let lastReactT = -Infinity;
/** Thả bong bóng cảm xúc: hiện ngay trên đầu mình, server chuyển cho người xung quanh. Ngồi ghế vẫn thả được. */
function doReact(id: number) {
  if (!me || !room || customizing) return;
  const now = performance.now();
  if (now - lastReactT < REACT_COOLDOWN_MS) return;
  lastReactT = now;
  reactions.spawn(myKey, id, now);
  room.send("react", id);
}

const emoteMenu = $("emoteMenu");
const emoteBtn = $("emoteBtn");
const emoteMenuOpen = () => !emoteMenu.classList.contains("hidden");
// Hàng đầu: bong bóng cảm xúc. Bấm không đóng bảng, để thả liên tục.
const reactRow = document.createElement("div");
reactRow.className = "react-row";
for (const r of REACTIONS) {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.title = r.label;
  b.setAttribute("aria-label", r.label);
  b.textContent = r.icon;
  b.addEventListener("click", () => doReact(r.id));
  reactRow.append(b);
}
emoteMenu.append(reactRow);
for (const [i, e] of EMOTES.entries()) {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.dataset.id = String(e.id);
  const key = EMOTE_KEYS[i]; // động tác sau phím cuối: chỉ bấm trong bảng hoặc gõ lệnh
  b.title = `${e.label} — ${key ? `phím ${key} hoặc ` : ""}gõ /${e.cmds[0]}${e.seated ? " (làm được cả khi ngồi ghế)" : ""}`;
  const ico = document.createElement("span");
  ico.className = "ico";
  ico.textContent = e.icon;
  const label = document.createElement("span");
  label.textContent = e.label;
  if (key) {
    const kbd = document.createElement("kbd");
    kbd.textContent = key;
    b.append(kbd);
  }
  b.append(ico, label);
  b.addEventListener("click", () => {
    doEmote(e.id);
    toggleEmoteMenu(false);
  });
  emoteMenu.append(b);
}
/** Tư thế đang giữ được tô sáng (bấm lại để đứng dậy). */
function renderEmoteMenu() {
  for (const b of emoteMenu.querySelectorAll<HTMLButtonElement>("button[data-id]")) {
    const e = emoteById(Number(b.dataset.id));
    b.classList.toggle("on", e?.pose !== undefined && me?.pose === e.pose);
    b.classList.toggle("off", sitting && !e?.seated); // ngồi ghế: chỉ mời khách
  }
}
function toggleEmoteMenu(open = !emoteMenuOpen()) {
  emoteMenu.classList.toggle("hidden", !open);
  emoteBtn.setAttribute("aria-expanded", String(open));
  if (open) renderEmoteMenu();
}
emoteBtn.addEventListener("click", () => toggleEmoteMenu());
// Bấm ra ngoài bảng thì đóng.
addEventListener("pointerdown", (e) => {
  if (emoteMenuOpen() && !emoteMenu.contains(e.target as Node) && e.target !== emoteBtn) toggleEmoteMenu(false);
  if (dancePickOpen() && !dancePick.contains(e.target as Node)) closeDancePick();
});

// Kéo để xoay camera, cuộn chuột / chụm hai ngón để zoom, chạm/nhấp để đi tới điểm đó.
let camYaw = 0;
/** Góc nhìn lên / xuống (kéo dọc), giới hạn trong cameraZoom.ts (PITCH_MIN..PITCH_MAX). */
let camPitch = 0;
/** Góc nhìn lúc mới vào chợ (âm = ngẩng lên): thấy trọn cổng chào từ chỗ xuất hiện ngoài cổng. */
const SPAWN_CAM_PITCH = -0.3;
let moveTarget: { x: number; z: number } | null = null;
let drag: { x: number; y: number; moved: number } | null = null;

// ---------- Chụp ảnh / selfie (photo/) ----------
/** Camera selfie: đứng trước mặt nhân vật theo hướng camYaw, nhân vật quay mặt vào ống kính khi đứng yên. */
let selfie = false;
/**
 * Đèn rọi selfie (như đèn vòng của điện thoại): gắn trên máy ảnh, chiếu vào mặt, sáng dần khi vào selfie và tắt dần khi ra.
 * Luôn nằm trong cảnh (tắt = cường độ 0) vì thêm / bớt đèn làm three.js biên dịch lại shader của mọi vật liệu (giật hình).
 * Cường độ nhân bình phương khoảng cách → mặt sáng như nhau dù đứng xa hay gần; tầm chiếu giới hạn để không rọi cả hậu cảnh.
 */
const SELFIE_LIGHT = 1.3;
const selfieLight = new THREE.SpotLight(0xfff1e0, 0, 0, Math.PI / 7, 0.65, 2);
selfieLight.castShadow = false;
scene.add(selfieLight, selfieLight.target);
let selfieGlow = 0;
function updateSelfieLight(dt: number) {
  selfieGlow += ((selfie ? 1 : 0) - selfieGlow) * (1 - Math.exp(-6 * dt));
  if (selfieGlow < 0.002) { selfieLight.intensity = 0; return; }
  const d = camera.position.distanceTo(lookAt);
  selfieLight.position.copy(camera.position);
  selfieLight.position.y += 0.3;
  selfieLight.target.position.copy(lookAt);
  selfieLight.distance = d + 3;
  selfieLight.intensity = selfieGlow * SELFIE_LIGHT * d * d;
}
/** Màn hình sân khấu đang khoét cho lớp phủ (video / GIF), đặt mỗi khung hình ở updateStageOverlay. */
let screenHole = false;
/** Lời hẹn chụp: khung hình kế tiếp vẽ ở độ phân giải chụp rồi trả bản sao cho photo.ts. */
let shotWaiters: { ok: (c: HTMLCanvasElement) => void; fail: (e: unknown) => void }[] = [];
const photo = mountPhoto($("photoBtn"), {
  grab: () => new Promise((ok, fail) => shotWaiters.push({ ok, fail })),
  setSelfie: (on) => {
    selfie = on;
    // Vào selfie: camera ra trước mặt (hướng nhân vật đang nhìn). Ra: camera đi theo phía sau như thường.
    if (on && me) { camYaw = me.yaw; camPitch = 0; }
  },
  title: () => catalog.settings.gateTitle,
  who: () => myName,
});
/**
 * Vẽ một khung hình ở độ phân giải chụp (shotPixelRatio) và chép ra canvas 2D ngay trong cùng lượt vẽ
 * (canvas WebGL không giữ bộ đệm sau khi trình duyệt hiển thị), rồi trả tỉ lệ cũ và vẽ lại khung hình thường.
 */
function takeShot() {
  const waiters = shotWaiters;
  shotWaiters = [];
  const pr = renderer.getPixelRatio();
  const want = shotPixelRatio(innerWidth, innerHeight, pr);
  const resize = (r: number) => { renderer.setPixelRatio(r); ambience.setSize(innerWidth, innerHeight); };
  try {
    if (want !== pr) resize(want);
    // Ảnh không chép được video YouTube (iframe khác nguồn) → khung chụp vẽ màn hình như thường (slide / khung đầu GIF).
    if (screenHole) stage?.setScreenHole(false);
    ambience.render();
    const src = renderer.domElement;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    out.getContext("2d")!.drawImage(src, 0, 0);
    for (const w of waiters) w.ok(out);
  } catch (e) {
    for (const w of waiters) w.fail(e);
  } finally {
    if (screenHole) stage?.setScreenHole(true);
    if (want !== pr || screenHole) { if (want !== pr) resize(pr); ambience.render(); }
  }
}
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const deckPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const canvas = renderer.domElement;

// ---------- Gian ném vòng ở lối vào (ringToss.ts): chơi một mình ở máy mình ----------
const ringToss = createRingToss({
  scene, camera, canvas,
  pos: () => (me ? my : null),
  canPlay: () => !!me && !!room && !sitting && !customizing && !selfie && !uiLocked() && me.pose !== POSE_INCENSE && !incensePending,
  walkTo: (x, z) => { approach = null; arrivedAt = null; moveTarget = { x, z }; return moveTarget; },
  arrived: () => arrivedAt,
  target: () => moveTarget,
  clearArrived: () => { arrivedAt = null; },
  face: (yaw) => { if (me) me.yaw = yaw; },
  setCamYaw: (yaw) => { camYaw = yaw; },
  note: (t) => note(t),
  cheer: () => doEmote(EMOTE_CHEER),
  send: (type, data) => { if (!room?.connection.isOpen) return false; room.send(type, data); return true; },
  enabled: () => catalog.settings.games?.ringToss !== false,
});

// ---------- Gian bắn bia ở đầu chợ (shootingGallery.ts): trò 2D phủ kín màn hình, lúc chơi thì ngừng vẽ chợ 3D ----------
const shooting = createShootingGallery({
  scene, camera,
  pos: () => (me ? my : null),
  canPlay: () => !!me && !!room && !sitting && !customizing && !selfie && !uiLocked() && me.pose !== POSE_INCENSE && !incensePending && !ringToss.active,
  name: () => myName,
  note: (t) => note(t),
  face: (yaw) => { if (me) me.yaw = yaw; },
  onActive: (on) => {
    document.body.classList.toggle("sg-on", on);
    keys.clear();
    moveTarget = null;
    if (!on) last = performance.now(); // khung hình đầu sau khi chơi không tính cả quãng đã dừng
  },
  onFinish: (r) => { if (r.score >= 300) doEmote(EMOTE_CHEER); },
  enabled: () => catalog.settings.games?.shooting !== false,
});

/** Zoom đích (cuộn / chụm đặt) và zoom đang dùng (tiến dần tới đích mỗi khung hình). Nhớ qua các lần vào chợ. */
let zoomTarget = (() => { try { return parseZoom(localStorage.getItem(ZOOM_STORAGE_KEY)); } catch { return parseZoom(null); } })();
let zoom = zoomTarget;
let zoomSaveTimer = 0;
function setZoomTarget(z: number) {
  zoomTarget = z;
  clearTimeout(zoomSaveTimer);
  zoomSaveTimer = window.setTimeout(() => {
    try { localStorage.setItem(ZOOM_STORAGE_KEY, zoomTarget.toFixed(3)); } catch { /* chế độ riêng tư */ }
  }, 400);
}
// Chỉ nghe trên canvas: cuộn trong khung chat, popup, bảng chọn vẫn cuộn như thường.
canvas.addEventListener("wheel", (e) => {
  e.preventDefault(); // không cuộn/phóng to trang (ctrl + cuộn = chụm trên bàn di chuột)
  if (customizing || uiLocked()) return;
  setZoomTarget(wheelZoom(zoomTarget, e.deltaY, e.deltaMode));
}, { passive: false });

/** Các ngón/chuột đang nhấn trên canvas; hai ngón = chụm để zoom (không xoay, không tính là chạm). */
/** Joystick ảo cho máy cảm ứng (joystick.ts): đi như phím WASD, kéo xa tâm thì đi nhanh hơn. */
const joystick = createJoystick();
const touches = new Map<number, { x: number; y: number }>();
let pinch: { dist: number; zoom: number } | null = null;
const touchDist = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener("pointerdown", (e) => {
  if (ringToss.active) return; // đang ném vòng: chuột / chạm dùng để ngắm và ném (ringToss.ts)
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (touches.size === 2 && !customizing) {
    pinch = { dist: touchDist(), zoom: zoomTarget };
    if (drag) drag.moved = Infinity; // nhấc ngón ra sau khi chụm không phải là chạm
    return;
  }
  if (touches.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0 };
});
const endTouch = (e: PointerEvent) => {
  touches.delete(e.pointerId);
  if (touches.size < 2) pinch = null;
  // Nhấc một trong hai ngón: ngón còn lại kéo tiếp từ chỗ nó đang đứng (camera không giật).
  const rest = touches.size === 1 ? [...touches.values()][0] : null;
  if (rest && drag) { drag.x = rest.x; drag.y = rest.y; }
};
canvas.addEventListener("pointercancel", (e) => { endTouch(e); if (touches.size === 0) drag = null; });
canvas.addEventListener("pointermove", (e) => {
  if (ringToss.active) return;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size >= 2) {
    if (!uiLocked()) setZoomTarget(pinchZoom(pinch.zoom, pinch.dist, touchDist()));
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  // Tính cả chiều dọc: vuốt dọc không phải là chạm (không đi tới đó, người bán đang ngồi không bị đứng dậy).
  drag.moved += Math.abs(dx) + Math.abs(e.clientY - drag.y);
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (drag.moved > 6) {
    if (customizing) previewYaw += dx * 0.01; // xoay nhân vật để xem trang phục
    else {
      camYaw -= dx * 0.005;
      camPitch = clampPitch(camPitch + dy * PITCH_PER_PX); // kéo xuống: nhìn xuống; kéo lên: nhìn lên
    }
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (ringToss.active) { endTouch(e); drag = null; return; }
  endTouch(e);
  if (touches.size > 0) return; // còn ngón khác đang nhấn (vừa chụm): chưa kết thúc
  // Ngăn kéo quản trị đang mở (uiLock, không có nền che): vẫn kéo xoay camera được, nhưng chạm không đi / không mở popup.
  if (drag && drag.moved <= 6 && !customizing && !uiLocked()) {
    // Bấm/chạm (không kéo) vào bảng menu hoặc món trên quầy: mở popup, không đi tới đó.
    const pick = pickAt(e.clientX, e.clientY);
    if (pick) openOrApproach(pick);
    else if (donationAt(e.clientX, e.clientY)) openDonate();
    else if (ringToss.boardAt(e.clientX, e.clientY)) ringToss.openBoard();
    else {
      const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      let hit = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
      // Chạm lên sàn sân khấu: tính lại giao điểm ở độ cao mặt sàn.
      const h = hit ? groundAt(hit.x, hit.z) : 0;
      if (hit && h > 0) hit = raycaster.ray.intersectPlane(deckPlane.set(deckPlane.normal, -h), new THREE.Vector3()) ?? hit;
      if (hit) moveTarget = clampWalk(walk, hit.x, hit.z);
    }
  }
  drag = null;
});

// ---------- Chọn bảng menu / món trên quầy (bước 4) ----------
/** Vị trí chuột trên canvas. Chỉ chuột mới có hover; với cảm ứng thì chạm là chọn. */
const pointer = { x: 0, y: 0, hover: false };
canvas.addEventListener("pointermove", (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.hover = e.pointerType === "mouse";
});
canvas.addEventListener("pointerleave", () => { pointer.hover = false; });

const pickNdc = new THREE.Vector2();
/** Vật dưới điểm (clientX, clientY): chỉ thử hộp của các sạp có giữa quầy cách người chơi ≤ 8 m. */
function pickAt(clientX: number, clientY: number): Pickable | null {
  if (!me || customizing || uiLocked()) return null;
  pickNdc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pickNdc, camera);
  return pickNearest(raycaster.ray, market.pickables, my.x, my.z, PICK_FAR);
}

/** Tia dưới điểm (clientX, clientY) trúng hòm công đức (ở xa mấy cũng bấm được: hòm to, dễ thấy). */
function donationAt(clientX: number, clientY: number): boolean {
  if (!donation || !me || customizing || uiLocked()) return false;
  pickNdc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pickNdc, camera);
  return donation.hit(raycaster.ray) !== null;
}

let hovered: Pickable | null = null;
function setHovered(p: Pickable | null) {
  if (p === hovered) return;
  if (hovered) setHighlight(hovered, false);
  hovered = p;
  if (p) setHighlight(p, true);
  canvas.style.cursor = p ? "pointer" : "";
}
/**
 * Gọi mỗi khung hình: camera và người chơi di chuyển nên vật dưới chuột có thể đổi dù chuột đứng yên.
 * Mỗi lần chỉ vài chục phép thử tia–hộp. Đang kéo xoay camera thì không tô sáng.
 */
function updateHover() {
  const active = pointer.hover && !(drag && drag.moved > 6);
  setHovered(active ? pickAt(pointer.x, pointer.y) : null);
  if (!hovered) canvas.style.cursor = active && donationAt(pointer.x, pointer.y) ? "pointer" : "";
}
/** Chợ vừa dựng lại: vật đang sáng thuộc cảnh cũ (đã giải phóng), chỉ cần quên nó đi, không đổi màu. */
function forgetHover() {
  hovered = null;
  canvas.style.cursor = "";
}

const catalogStall = (id: number) => catalog.stalls.find((s) => s.id === id);
function openPick(p: Pickable) {
  setHovered(null);
  openStallPopup({
    stallId: p.stallId,
    productId: p.productId ?? undefined,
    title: catalogStall(p.stallId)?.name,
    load: (id) => stallCache.get(id, catalogStall(id)?.version ?? 0),
  });
}

/**
 * Xem / mua hàng (stallApproach.ts): bấm bảng menu / món của sạp → đi ra chỗ xem hàng trước sạp đó (sát vạch xanh, đối diện
 * món vừa bấm), bước cuối hướng vào sạp nên đứng quay mặt vào sạp, tới nơi mới mở popup. Chưa có va chạm giữa nhân vật nên
 * chỗ đứng tránh người khác đang đứng (đứng cạnh, rồi đứng sau); tới điểm trước bước cuối thì chọn lại một lần (người khác
 * có thể vừa tới). Đang đứng đúng chỗ thì chỉ quay mặt rồi mở; người bán đang ngồi trong sạp mình thì mở luôn.
 * Bấm phím đi, chạm chỗ khác… (đổi đích đến) thì thôi.
 */
let approach: { pick: Pickable; slot: SlotView; z: number; target: XZ; final: boolean } | null = null;
/** Đích đến vừa tới nơi (moveTarget lúc đi xong). */
let arrivedAt: XZ | null = null;
/** Vị trí những người khác đang thấy (để không đứng trùng chỗ). */
const othersXZ = (): XZ[] => [...remotes.values()].map((r) => ({ x: r.avatar.x, z: r.avatar.z }));
/** Người khác mình có thể va vào: bỏ người đang ngồi trong sạp và người khác tầng (trên sân khấu / dưới đất). */
function peopleNearMe(): XZ[] {
  const out: XZ[] = [];
  const h = groundAt(my.x, my.z);
  for (const r of remotes.values()) {
    if (r.state.pose === POSE_SIT) continue;
    const a = r.avatar;
    if (Math.abs(groundAt(a.x, a.z) - h) > 0.3) continue;
    out.push({ x: a.x, z: a.z });
  }
  return out;
}
/** Giây liên tiếp bị người khác chắn khi đang đi tới moveTarget. */
let blockedFor = 0;
function arriveAndOpen(p: Pickable, slot: SlotView) {
  approach = null;
  arrivedAt = null;
  if (me) me.yaw = faceStallYaw(slot);
  if (!uiLocked() && !customizing) openPick(p);
}
function openOrApproach(p: Pickable) {
  const slot = market.slots.find((s) => s.stall?.id === p.stallId);
  if (!slot || (sitting && atStall(slot, my.x, my.z))) { approach = null; openPick(p); return; }
  const z = p.box.getCenter(new THREE.Vector3()).z;
  const spot = clampWalk(walk, ...xz(chooseViewSpot(slot, z, othersXZ())));
  setHovered(null);
  if (Math.hypot(spot.x - my.x, spot.z - my.z) < 0.35) { arriveAndOpen(p, slot); return; }
  const pre = preSpot(slot, spot);
  moveTarget = clampWalk(walk, pre.x, pre.z);
  approach = { pick: p, slot, z, target: moveTarget, final: false };
}
const xz = (p: XZ): [number, number] => [p.x, p.z];
/** Mỗi khung hình, sau khi di chuyển: tới điểm trước → bước cuối vào chỗ đứng; tới chỗ đứng → mở popup. */
function updateApproach() {
  if (!approach) return;
  if (arrivedAt === approach.target) {
    if (approach.final) { arriveAndOpen(approach.pick, approach.slot); return; }
    // Chọn lại chỗ (có thể có người vừa tới đứng), rồi bước thẳng vào sạp.
    const spot = clampWalk(walk, ...xz(chooseViewSpot(approach.slot, approach.z, othersXZ())));
    arrivedAt = null;
    moveTarget = spot;
    approach = { ...approach, target: spot, final: true };
  } else if (moveTarget !== approach.target) approach = null;
}

/** Bảng Độ mượt mặc định thu gọn thành một dòng (tiêu đề + FPS) để cột phải còn chỗ cho bảng đấu giá; nhớ lựa chọn. */
const PERF_KEY = "cho3d-perf-collapsed";
function setPerfCollapsed(c: boolean, save = false) {
  $("perf").classList.toggle("collapsed", c);
  $("perfToggle").textContent = c ? "+" : "–";
  $("perfToggle").setAttribute("aria-label", c ? "Mở rộng" : "Thu gọn");
  $("perfToggle").setAttribute("aria-expanded", String(!c));
  if (save) try { localStorage.setItem(PERF_KEY, c ? "1" : "0"); } catch { /* chế độ riêng tư */ }
}
$("perfToggle").addEventListener("click", () => setPerfCollapsed(!$("perf").classList.contains("collapsed"), true));
setPerfCollapsed((() => { try { return localStorage.getItem(PERF_KEY) !== "0"; } catch { return true; } })());
// Chất lượng: nhớ lựa chọn (quality.ts). Không tự hạ theo FPS; máy giật kéo dài thì chỉ gợi ý (updateHud).
const setQuality = (q: Quality) => { quality = q; qualityAuto = false; saveQuality(q); applyQuality(); };
$("qBtn").addEventListener("click", () => setQuality(nextQuality(quality)));
const slowWatch = new SlowWatch();

// ---------- Hướng dẫn, danh bạ sạp, link ?sap= ----------
$("helpBtn").addEventListener("click", () => openTutorial());
/** Mở popup menu của sạp (danh bạ sạp, link ?sap=). */
function openStallMenu(stallId: number) {
  openStallPopup({ stallId, title: catalogStall(stallId)?.name, load: (id) => stallCache.get(id, catalogStall(id)?.version ?? 0) });
}
/** Tự đi tới trước sạp như khi bấm bảng MENU của sạp đó (tới nơi thì mở menu). */
function walkToStall(stallId: number) {
  const board = market.pickables.find((s) => s.stallId === stallId)?.items.find((i) => i.productId === null);
  if (board && me) openOrApproach(board); else openStallMenu(stallId);
}
/** "Đi tới" của lịch sự kiện: đi bộ tới chỗ diễn ra (sạp: như bấm bảng MENU của sạp, tới nơi thì mở menu). */
function goToEvent(ev: Pick<MarketEvent, "place" | "stall">) {
  if (!me || uiLocked() || customizing) return;
  switch (ev.place) {
    case "none": return;
    case "stall": {
      const st = catalog.stalls.find((s) => slotPosition(s.slot).code === ev.stall);
      if (st) walkToStall(st.id); else note(`Ô ${ev.stall} hiện chưa có sạp`);
      return;
    }
  }
  // Đi thẳng thì vướng góc chỗ nối các vùng đi (đầu chợ ↔ lối qua cổng ↔ chỗ trước bàn thờ, cuối chợ ↔ sân trước):
  // đi qua các điểm giữa lối trước.
  const route: XZ[] = [];
  const L = stageLayout(catalog.rows);
  // Đang ở ngoài đầu chợ (lối qua cổng, trước bàn thờ, trước hòm công đức): ra giữa lối trước.
  if (my.z < -6 && Math.abs(my.x) > 1) route.push({ x: 0, z: my.z });
  // Đang ở sân trước sân khấu, lệch sang hai bên (rộng hơn lối đi chợ): ra giữa mép sân trước.
  if (my.z > L.z0 && Math.abs(my.x) > 4) route.push({ x: 0, z: L.z0 + 1.5 });
  if (ev.place === "stage" || ev.place === "donation") {
    if (my.z < L.z0 + 1) route.push({ x: 0, z: L.z0 + 1.5 });
    const d = donationStageSpot(catalog.rows);
    route.push(ev.place === "stage" ? { x: 0, z: L.stepsZ - 2.5 } : { x: d.x - 2.5, z: d.z });
  } else {
    if (my.z > -5) route.push({ x: 0, z: -5 });
    if (ev.place === "altar") route.push({ x: ENTRANCE_PATH.minX + 0.7, z: ALTAR_Z }, { x: (ALTAR_NOOK.minX + ALTAR_NOOK.maxX) / 2, z: ALTAR_Z });
    else route.push({ x: 0, z: GATE_Z + 3 });
  }
  approach = null;
  walkRoute = route.map((p) => clampWalk(walk, p.x, p.z));
  moveTarget = walkRoute.shift()!;
  routeTarget = moveTarget;
}
/** Các điểm còn phải đi qua (goToEvent); người chơi tự đi chỗ khác thì bỏ. */
let walkRoute: XZ[] = [];
let routeTarget: XZ | null = null;
function updateRoute() {
  if (!routeTarget) return;
  if (arrivedAt === routeTarget && walkRoute.length) {
    arrivedAt = null;
    moveTarget = routeTarget = walkRoute.shift()!;
  } else if (moveTarget !== routeTarget) { walkRoute = []; routeTarget = null; }
}
$("stallDirBtn").addEventListener("click", () => openStallDirectory(catalog.stalls, { menu: openStallMenu, go: walkToStall }));
/** Sau lần vào chợ đầu tiên: mở sạp trong link (?sap=A03), rồi hướng dẫn lần đầu — chờ bảng chọn trang phục / popup đóng. */
let afterJoinDone = false;
function afterFirstJoin() {
  if (afterJoinDone) return;
  afterJoinDone = true;
  // Dòng gợi ý phím ở góc dưới: ẩn sau 30 giây (nút "?" xem lại).
  setTimeout(() => $("hint").classList.add("gone"), 30_000);
  const code = new URLSearchParams(location.search).get("sap");
  let deepLink = !!code;
  const t = setInterval(() => {
    if (!me || customizing || uiLocked()) return;
    if (deepLink) {
      deepLink = false;
      const s = stallByCode(stallEntries(catalog.stalls), code!);
      if (s) { openStallMenu(s.id); return; }
      note(`Không tìm thấy sạp ${code!.toUpperCase()}.`);
    }
    clearInterval(t);
    if (!tutorialDone()) openTutorial();
  }, 500);
}

// ---------- Đo hiệu năng ----------
const frameTimes: number[] = [];
let fpsFrames = 0, fpsT = performance.now(), fps = 0;
let netLast = 0, netKBs = 0;
const perf = { fps: 0, frameP95: 0, drawCalls: 0, triangles: 0, ping: NaN, players: 0, netKBs: 0, quality };
(window as any).__perf = perf;
// Dùng cho test tự động: trạng thái server nhìn thấy (đã đồng bộ) của mình và người khác.
(window as any).__game = {
  get customizing() { return customizing; },
  /** Mở popup hòm công đức như khi bấm vào hòm (test / chụp màn hình). */
  openDonate: () => openDonate(),
  /** Băng rôn đang dựng: số mesh, có trong cảnh không (null = không có băng rôn nào đang hiện). */
  get streetBanners() { return streetBanners ? { meshes: streetBanners.group.children.length, inScene: !!streetBanners.group.parent } : null; },
  get myServerLook() { return room ? toLook(room.state.players.get(myKey)?.look ?? {}) : null; },
  remoteLook: (name: string) => {
    for (const r of remotes.values()) if (r.name === name) return toLook(r.state.look);
    return null;
  },
  get popupOpen() { return stallPopupOpen(); },
  get myPos() { return { x: my.x, z: my.z }; },
  /** Gian ném vòng (ringToss.ts). */
  get ringToss() { return ringToss; },
  /** Gian bắn bia (shootingGallery.ts). */
  get shooting() { return shooting; },
  /** Số vật chọn được trong cảnh (bảng menu + món trên quầy). */
  get pickables() { return market.pickables.reduce((n, s) => n + s.items.length, 0); },
  stallIdAt: (code: string) => market.slots.find((s) => s.code === code)?.stall?.id ?? null,
  /** Đi tới điểm (x, z) như khi chạm mặt đất. */
  goTo: (x: number, z: number) => {
    moveTarget = clampWalk(walk, x, z);
  },
  /** Quay camera nhìn về điểm (x, z). */
  faceTo: (x: number, z: number) => { camYaw = Math.atan2(x - my.x, z - my.z); },
  /** Toạ độ màn hình (px) của bảng menu (productId = null) hoặc món trên quầy; null nếu không có hoặc ở sau camera. */
  pickPoint: (stallId: number, productId: number | null = null) => {
    const it = market.pickables.find((s) => s.stallId === stallId)?.items.find((i) => i.productId === productId);
    if (!it) return null;
    const v = it.box.getCenter(new THREE.Vector3()).project(camera);
    if (v.z > 1) return null;
    return { x: Math.round(((v.x + 1) / 2) * innerWidth), y: Math.round(((1 - v.y) / 2) * innerHeight) };
  },
  get sitting() { return sitting; },
  /** Hướng camera (rad); gán để xoay camera như khi kéo chuột. */
  get camYaw() { return camYaw; },
  get camPitch() { return camPitch; },
  set camPitch(v: number) { camPitch = clampPitch(v); },
  set camYaw(v: number) { camYaw = v; },
  /** Mức zoom camera (1 = mặc định); gán như khi cuộn chuột. */
  get zoom() { return zoomTarget; },
  set zoom(v: number) { setZoomTarget(wheelZoom(v, 0)); },
  get myStall() { return myStall; },
  /** presence đã đồng bộ: { "id sạp": 1 | 2 } */
  get presence() { return room ? Object.fromEntries(room.state.presence.entries()) : {}; },
  /** Người ngồi tĩnh / bảng đang dạo: { id sạp: "doll" | "doll-away" | "sign" } */
  get seats() { return sellerSeats.summary(); },
  /** Lều xem bói Tarot (tarotTent.ts). */
  get tarot() { return tarot; },
  get seatButton() { return seatBtnState; },
  /** Thắp hương: tư thế của mình (client / server), còn đang đi tới chỗ quỳ không. */
  get incense() { return { pose: me?.pose, server: room?.state.players?.get(myKey)?.pose, pending: !!incensePending, btn: incenseBtnShown }; },
  sit: () => requestSeat("sit"),
  stand: () => requestSeat("stand"),
  /** Sân khấu: số mesh / tam giác, màn hình (đã vẽ lại mấy lần, ảnh đang giữ), nhạc (đang phát, CORS, bị chặn). */
  get stage() {
    return stage && { ...stage.stats, layout: stage.layout, screen: { ...stageScreen.stats }, audio: { ...stageAudio.stats, playing: stageAudio.playing, level: stageAudio.level() } };
  },
  /** Chỉ để đo: ẩn hẳn sân khấu (so draw call / tam giác có và không có sân khấu). */
  set stageHidden(v: boolean) { stageHiddenForTest = v; },
  /** Cổng chào: chủ đề, số mesh / tam giác / hạt. */
  get gate() { return gate && { theme: gate.theme, title: gate.title, ...gate.stats }; },
  /** Camera tự do cho chụp màn hình: { pos: [x, y, z], look: [x, y, z] }; null = camera đi theo như thường. */
  get freeCam() { return freeCam; },
  set freeCam(v: typeof freeCam) { freeCam = v; },
};

function grade(el: HTMLElement, v: number, good: number, mid: number, higherIsBetter = true) {
  const ok = higherIsBetter ? v >= good : v <= good;
  const meh = higherIsBetter ? v >= mid : v <= mid;
  el.className = ok ? "good" : meh ? "mid" : "bad";
}

function updateHud(now: number) {
  fpsFrames++;
  if (now - fpsT < 1000) return;
  fps = (fpsFrames * 1000) / (now - fpsT);
  fpsFrames = 0; fpsT = now;
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  netKBs = (net.bytesIn - netLast) / 1024;
  netLast = net.bytesIn;

  Object.assign(perf, {
    fps, frameP95: p95, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    ping: pingMs, players: remotes.size + (me ? 1 : 0), netKBs, quality,
  });
  $("pFps").textContent = fps.toFixed(0); grade($("pFps"), fps, 55, 30);
  $("pFrame").textContent = p95.toFixed(1) + " ms"; grade($("pFrame"), p95, 20, 34, false);
  $("perfMini").textContent = `${fps.toFixed(0)} FPS`; grade($("perfMini"), fps, 55, 30); $("perfMini").classList.add("perf-mini");
  // Máy giật kéo dài (~10 giây liên tục p95 > 34 ms): gợi ý hạ một mức (Cao → Vừa, Vừa → Thấp), mỗi phiên một lần.
  const lower = lowerQuality(quality);
  if (lower && me && !document.hidden && !hintedThisSession() && slowWatch.push(p95)) {
    showLowQualityHint(lower, () => setQuality(lower));
  }
  $("pCalls").textContent = String(perf.drawCalls);
  $("pTris").textContent = (perf.triangles / 1000).toFixed(0) + "k";
  $("pPing").textContent = Number.isFinite(pingMs) ? pingMs.toFixed(0) + " ms" : "-";
  if (Number.isFinite(pingMs)) grade($("pPing"), pingMs, 60, 150, false);
  $("pPlayers").textContent = String(perf.players);
  $("pNet").textContent = netKBs.toFixed(1) + " KB/s";
}

/** Chỉ cho test/chụp màn hình tự động (__game.freeCam): đặt camera ở vị trí bất kỳ, kể cả ngoài vùng đi. */
let freeCam: { pos: [number, number, number]; look: [number, number, number] } | null = null;

// ---------- Vòng lặp ----------
const camPos = new THREE.Vector3(0, 5, -10);
const lookAt = new THREE.Vector3();
let last = performance.now();
let lastWhere = "";
/** Điện thoại: chữ "Gần sạp…" tự thu lại sau vài giây không đổi chỗ (CSS .where.idle chỉ có tác dụng ở màn hẹp),
 *  nút 🔎 Sạp / ? vẫn ở nguyên chỗ. Đổi chỗ thì hiện lại. */
const WHERE_IDLE_MS = 4000;
let whereIdleTimer = 0;
function showWhere(): void {
  const box = $("where").closest(".where");
  box?.classList.remove("idle");
  clearTimeout(whereIdleTimer);
  whereIdleTimer = window.setTimeout(() => box?.classList.add("idle"), WHERE_IDLE_MS);
}
/** Tâm nhãn của người đang ngồi trong sạp ở khung hình này (key → y), để đặt bong bóng chat ngay trên. */
const seatedY = new Map<string, number>();
/** Độ cao mặt đất dưới chân mình (đã làm mượt): camera nâng theo khi lên sân khấu. */
let camLift = 0;
/** Mức "đêm nhạc" hiện tại (0 = ban ngày) và cờ áp lại sau khi dựng lại chợ (đèn mới). */
let stageHiddenForTest = false;

/**
 * Lớp phủ màn hình sân khấu, sau khi đặt camera: video YouTube khi admin bật "video trên màn hình" (trừ lúc màn hình ở chế
 * độ đấu giá), không thì slide GIF đang hiện; màn hình khoét trong suốt khi có lớp phủ. Bảng góc ẩn khi video lên màn hình.
 */
function updateStageOverlay() {
  const f = stageScreen.frame;
  const gif = f && !f.auction && isGifUrl(f.imageUrl) ? { url: f.imageUrl!, title: f.title, caption: f.caption } : null;
  const r = stageOverlay.update(camera, {
    corners: stage && !stageHiddenForTest ? stage.screenCorners : null,
    video: catalog.settings.stageVideo && stageAudio.youtubeOn && !f?.auction,
    gif,
  }, () => { showYtPanel(ytPanelWanted && !stageOverlay.stats.video); return ytPanelShown; });
  screenHole = r.hole;
  stage?.setScreenHole(r.hole);
  showYtPanel(ytPanelWanted && !r.videoOnScreen);
}

function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  frameTimes.push(now - last);
  if (frameTimes.length > 120) frameTimes.shift();
  last = now;
  // Đang bắn bia: trò vẽ trên canvas riêng phủ kín màn hình, chợ 3D không vẽ / không cập nhật gì.
  // Vẫn gọi shooting.update(): admin tắt trò lúc đang chơi thì đưa người chơi ra.
  if (shooting.active) { shooting.update(); requestAnimationFrame(frame); return; }

  // 1) Di chuyển nhân vật của mình NGAY (client-side prediction); server chỉ sửa khi sai.
  if (me && customizing) {
    me.yaw = previewYaw;
  } else if (me && sitting) {
    // Ngồi: không tự đi, không gửi move. Bấm phím đi hoặc chạm mặt đất → xin đứng dậy;
    // server đặt nhân vật ra mép lối đi rồi nhân vật đi tiếp (phím vẫn giữ / moveTarget vẫn còn).
    if (moveTarget || joystick.active || MOVE_KEYS.some((k) => keys.has(k))) requestSeat("stand");
    avatars.moveTo(me, my.x, my.z, dt); // tư thế ngồi: đặt thẳng vào ghế
  } else if (me) {
    let ix = 0, iz = 0;
    if (keys.has("w") || keys.has("arrowup")) iz += 1;
    if (keys.has("s") || keys.has("arrowdown")) iz -= 1;
    if (keys.has("a") || keys.has("arrowleft")) ix += 1;
    if (keys.has("d") || keys.has("arrowright")) ix -= 1;
    // Joystick: kéo lên = đi tới, sang phải = sang phải (ix dương là sang trái).
    if (joystick.active) { ix -= joystick.x; iz -= joystick.y; }
    // Đang ngồi bệt / nằm mà đi → đứng dậy ngay (server cũng tự đứng dậy khi nhận move).
    if (isRestPose(me.pose) && (ix || iz || moveTarget)) { avatars.setPose(me, POSE_STAND); lastLocalPoseT = now; }
    let vx = 0, vz = 0;
    if (ix || iz) {
      moveTarget = null;
      const len = Math.hypot(ix, iz);
      // Phím: luôn đủ tốc độ; joystick: tốc độ theo độ kéo (len < 1).
      const sp = (Math.min(1, len) / len) * WALK_SPEED;
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
      // forward = (fx, fz); left = (fz, -fx)
      vx = (fx * iz + fz * ix) * sp;
      vz = (fz * iz - fx * ix) * sp;
    } else if (moveTarget) {
      // Đích trên sân khấu mà đang ở dưới (hoặc ngược lại): đi qua bậc (nextWaypoint).
      // Đường thẳng cắt sạp / bàn thờ / lều…: đi vòng qua góc (detour).
      const ww = nextWaypoint(catalog.rows, my.x, my.z, moveTarget.x, moveTarget.z);
      const w = detour(walk, my.x, my.z, ww.x, ww.z);
      const dx = w.x - my.x, dz = w.z - my.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.1 && w.x === moveTarget.x && w.z === moveTarget.z) { arrivedAt = moveTarget; moveTarget = null; }
      else if (d > 1e-4) { const sp = Math.min(WALK_SPEED, d / dt); vx = (dx / d) * sp; vz = (dz / d) * sp; }
    }
    if (vx || vz) {
      // Không đi xuyên người khác: trượt quanh họ (chỉ nhân vật của mình; server không chặn, xem crowd.ts).
      const s = avoidPeople(my.x, my.z, vx * dt, vz * dt, peopleNearMe());
      const c = clampWalk(walk, my.x + s.dx, my.z + s.dz);
      // Bấm đi tới chỗ có người đứng chắn: đi gần như không nhích → thôi đi (tới gần đủ thì coi như đã tới).
      const want = Math.hypot(vx, vz) * dt, got = Math.hypot(c.x - my.x, c.z - my.z);
      blockedFor = moveTarget && got < want * 0.25 ? blockedFor + dt : 0;
      if (moveTarget && blockedFor > 0.4) {
        if (Math.hypot(moveTarget.x - my.x, moveTarget.z - my.z) < 1.5) arrivedAt = moveTarget;
        moveTarget = null;
        blockedFor = 0;
      }
      my.x = c.x; my.z = c.z;
    }
    avatars.moveTo(me, my.x, my.z, dt);
    // Selfie: đứng yên thì quay mặt vào ống kính (đi thì vẫn quay theo hướng đi, camera chạy trước như quay vlog).
    if (selfie && !vx && !vz) me.yaw = turnToward(me.yaw, camYaw, dt * 8);

    if (room && now - lastSent.t >= 1000 / SEND_HZ && (my.x !== lastSent.x || my.z !== lastSent.z)) {
      room.send("move", { x: my.x, z: my.z });
      lastSent = { x: my.x, z: my.z, t: now };
    }
  }

  // 2) Người khác: đọc vị trí đã nội suy (trễ INTERP_DELAY_MS) → chuyển động mượt.
  if (predict) predict.tick(now);
  for (const r of remotes.values()) {
    const pose = r.state.pose ?? POSE_STAND;
    r.avatar.danceAt = r.state.dance ?? 0;
    if (pose !== r.avatar.pose) {
      avatars.setPose(r.avatar, pose, seatYawForX(r.state.x / POS_SCALE));
      r.snapUntil = now + INTERP_DELAY_MS + 150;
    }
    // Ngồi hoặc vừa đổi tư thế: dùng vị trí thô và đặt thẳng (nội suy sẽ kéo nhân vật xuyên qua quầy).
    const snap = pose === POSE_SIT || now < r.snapUntil;
    const raw = snap || !predict;
    const x = (raw ? r.state.x : predict.value(r.state, "x")) / POS_SCALE;
    const z = (raw ? r.state.z : predict.value(r.state, "z")) / POS_SCALE;
    if (snap) avatars.place(r.avatar, x, z);
    else avatars.moveTo(r.avatar, x, z, dt);
  }

  // 3) Camera đi theo phía sau (nâng theo sàn / bậc sân khấu, mượt)
  camLift += (groundAt(my.x, my.z) - camLift) * (1 - Math.exp(-10 * dt));
  if (!customizing) setViewShift(0); // chỉ bảng chọn trang phục trên màn hẹp mới dịch khung hình
  if (freeCam) {
    camera.position.set(...freeCam.pos);
    camera.lookAt(lookAt.set(...freeCam.look));
  } else if (customizing && me) {
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const free = innerWidth <= 760 ? customizerFreeBand() : null;
    if (free) {
      // Màn hẹp: bảng chọn chiếm nửa dưới. Lùi camera vừa đủ để cả nhân vật (kể cả tai, mũ) cao CZ_FIT_FRAC vùng trống
      // phía trên bảng, rồi dịch khung hình (view offset) để nhân vật nằm giữa vùng trống đó thay vì giữa màn hình.
      const frac = Math.max(0.2, free.h / innerHeight);
      const d = Math.min(9, (CZ_AVATAR_H / CZ_FIT_FRAC) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * frac));
      const midY = CZ_AVATAR_H / 2 + camLift;
      camPos.set(my.x - fx * d, midY + 0.35, my.z - fz * d);
      camera.position.lerp(camPos, 1 - Math.exp(-6 * dt));
      camera.lookAt(lookAt.set(my.x, midY, my.z));
      setViewShift(Math.round(innerHeight / 2 - (free.top + free.h / 2)));
    } else {
      // Desktop: bảng bên phải → dịch điểm nhìn sang phải để nhân vật lệch trái màn hình.
      const d = 3.6, side = 0.9;
      camPos.set(my.x - fx * d, 1.7 + camLift, my.z - fz * d);
      camera.position.lerp(camPos, 1 - Math.exp(-6 * dt));
      lookAt.set(my.x - fz * side, 1.0 + camLift, my.z + fx * side);
      camera.lookAt(lookAt);
    }
  } else if (ringToss.active && me) {
    ringToss.updateCamera(dt);
  } else if (selfie && me) {
    // Selfie: kéo ngang xoay quanh mình, kéo dọc nâng / hạ máy, cuộn / chụm để xa gần (shot.ts).
    zoom = zoomStep(zoom, zoomTarget, dt);
    const c = selfieCamera(my.x, my.z, camLift, camYaw, selfieZoomForAspect(zoom, camera.aspect), camPitch, sitting);
    const r = clipCameraToRoofs(c.look.x, c.look.y, c.look.z, c.pos.x, c.pos.y, c.pos.z);
    camera.position.lerp(camPos.set(r.x, r.y, r.z), 1 - Math.exp(-8 * dt));
    camera.lookAt(lookAt.set(c.look.x, c.look.y, c.look.z));
  } else {
    // Đứng hay ngồi trong sạp đều dùng camera đi theo này: kéo để xoay quanh nhân vật, cuộn để zoom.
    zoom = zoomStep(zoom, zoomTarget, dt);
    const base = followCamOffset(zoom, sitting);
    const cam = pitchedCam(base.back, base.height, CAM_PIVOT_Y, camPitch, sitting ? SEATED_CAM_MIN_HEIGHT : CAM_MIN_HEIGHT);
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    // Không để camera xuyên lên trên mái sạp (ngồi trong sạp xoay ngang, hoặc đứng sát mép quay chéo ra ngoài).
    const c = clipCameraToRoofs(my.x, CAM_PIVOT_Y, my.z, my.x - fx * cam.back, cam.height, my.z - fz * cam.back);
    // Đứng trên sân khấu quay ra khán giả: không để camera chui ra sau màn hình.
    const k = stage ? stageCameraClip(stage.layout, my.x, my.z, c.x, c.z) : 1;
    const target = camPos.set(my.x + (c.x - my.x) * k, CAM_PIVOT_Y + (c.y - CAM_PIVOT_Y) * k + camLift, my.z + (c.z - my.z) * k);
    camera.position.lerp(target, 1 - Math.exp(-8 * dt));
    lookAt.set(my.x + fx * 3, 1.3 + cam.lookUp + camLift, my.z + fz * 3);
    camera.lookAt(lookAt);
  }

  updateSelfieLight(dt);
  avatars.update(dt, my.x, my.z, serverNow());
  incenseFx.update(avatars, serverNow(), me);

  // 4) Nhãn tên & bong bóng chat chỉ cho người gần
  if (now - lastSeatTick > 250) { lastSeatTick = now; seatTick(now); }
  const people: LabelEntry[] = [];
  // Đang ném vòng: camera ngay sau đầu mình, bỏ nhãn tên của mình kẻo che bàn chai.
  if (me && !customizing && !ringToss.active) {
    people.push({ key: myKey, name: sellerLabel(myName, myStall >= 0, sitting), x: me.x, z: me.z, dist: 0, self: true, y: sitting ? SEATED_LABEL_Y : undefined, drop: labelDrop(me.pose), lift: groundAt(me.x, me.z) });
  }
  for (const r of remotes.values()) {
    people.push({
      key: r.key, name: sellerLabel(r.name, (r.state.stall ?? NO_STALL) >= 0, r.avatar.pose === POSE_SIT), x: r.avatar.x, z: r.avatar.z, dist: r.avatar.dist,
      y: r.avatar.pose === POSE_SIT ? SEATED_LABEL_Y : undefined, drop: labelDrop(r.avatar.pose), lift: groundAt(r.avatar.x, r.avatar.z),
    });
  }
  people.push(...sellerSeats.labelEntries(my.x, my.z));
  tarot.update(dt);
  const tarotLabel = tarot.label();
  if (tarotLabel) people.push(tarotLabel);
  // Nhãn trong sạp (người ngồi, bảng "đang dạo") vẽ đè lên mọi thứ và luôn hiện: hạ xuống dưới biển tên,
  // hoặc nâng lên trên biển, để không che tên sạp (seatedLabelY).
  seatedY.clear();
  for (const p of people) {
    if (p.y === undefined) continue;
    p.y = seatedLabelY(p.y, camera.position.x, camera.position.y, p.x);
    seatedY.set(p.key, p.y);
  }
  labels.update(customizing ? [] : people);
  // Bong bóng chat ngay trên nhãn tên (người ngồi: trên nhãn đã đặt tránh biển), vẽ đè lên sạp.
  const anchor = (key: string) => {
    const a = key === myKey ? me : remotes.get(key)?.avatar;
    return a ? { x: a.x, z: a.z, labelY: seatedY.get(key) ?? LABEL_Y - labelDrop(a.pose) + groundAt(a.x, a.z) } : null;
  };
  bubbles.update(now, anchor);
  reactions.update(now, anchor, LABEL_Y);

  const st = nearestStall(market.slots, my.x, my.z);
  const where = stage && my.z > stage.layout.z0
    ? (groundAt(my.x, my.z) > 0 ? "Trên sân khấu" : "Trước sân khấu")
    : my.z < GATE_Z ? "Ngoài cổng chợ"
    : my.z < -6 ? "Đầu chợ"
    : `Gần ${st.name} (${st.code})`; // giữ đúng tên người bán nhập (không ép viết hoa chữ đầu)
  if (where !== lastWhere) { $("where").textContent = where; lastWhere = where; showWhere(); }

  banners.update(my.x, my.z);
  cards.update(my.x, my.z);
  gate?.update(now / 1000);
  altar.update(now / 1000);
  streetBanners?.update(now / 1000); // băng rôn vải bay theo gió
  // Sân khấu: nhịp hiệu ứng theo giờ server (mọi người cùng nhịp); có WebAudio (link có CORS) thì bass thật làm kick.
  if (stage) {
    const sNow = serverNow();
    let beat = null;
    if (Number.isFinite(musicStartMs)) {
      beat = beatAt(sNow - musicStartMs, beatState);
      const lvl = stageAudio.level();
      if (lvl !== null) beat.kick = Math.max(beat.kick * 0.4, Math.min(1, lvl * 1.3));
    }
    stage.setLights(catalog.settings.stageLights);
    stage.update(now / 1000, camera.position, beat);
    if (stageHiddenForTest) stage.group.visible = false;
    const sd = Math.hypot(my.x - stage.layout.center.x, my.z - stage.layout.center.z);
    nearStage = my.z >= stage.layout.z0; // sân trước + bậc + sàn sân khấu
    quickBid.setNear(nearStage);
    stageScreen.update(sNow, sd);
    stageAudio.update(sd);
  }
  updateStageOverlay();
  updateApproach();
  updateRoute();
  ringToss.update(dt);
  shooting.update();
  updateIncense(now);
  updateHover();
  rentBtn.update(camera, vacantSlots(), my.x, my.z);
  ambience.update(dt, now / 1000, my.x, my.z);
  if (shotWaiters.length) takeShot();
  else ambience.render();
  updateHud(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
bootDone(); // khởi động xong (bootGuard.ts): lỗi về sau không còn là "không mở được chợ"
