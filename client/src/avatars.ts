import type * as THREE from "three";
import { MAX_CLIENTS, POSE_INCENSE, POSE_SIT, POSE_STAND, WALK_SPEED, type Look } from "../../shared/config.ts";
import { DANCE_BPM, emoteById } from "../../shared/emotes.ts";
import type { AvatarStyle } from "../../shared/settings.ts";
import { incenseStep, type IncenseStep } from "../../shared/incense.ts";
import { bodyPose, incensePose, newBodyPose } from "./emotePose.ts";
import type { AvatarRenderer } from "./avatarRenderer.ts";
import { BoxRenderer } from "./avatarBox.ts";
import { ChibiRenderer } from "./avatarChibi.ts";

/**
 * Nhân vật trong chợ: vị trí, hướng, tốc độ, tư thế, động tác (phần LOGIC).
 * Phần VẼ giao cho một AvatarRenderer — hình hộp (avatarBox.ts) hoặc chibi (avatarChibi.ts), admin chọn kiểu
 * trong Cài đặt; máy chất lượng "Thấp" luôn dùng hình hộp. Đổi kiểu lúc đang chạy: setStyle() gỡ bộ vẽ cũ,
 * tạo bộ mới và vẽ lại mọi người (giữ nguyên vị trí, tư thế, trang phục). Mỗi lúc chỉ một bộ vẽ tồn tại.
 *
 * Người ở xa (> FAR_DIST) chỉ cập nhật ma trận mỗi STAGGER khung hình và không vung tay chân;
 * quá HIDE_DIST thì ẩn (đã chìm trong sương mù).
 * Tư thế (ngồi ghế, ngồi bệt, nằm) và động tác (vẫy, nhảy…) chỉ đổi ma trận các phần, không thêm mesh:
 * góc khớp tính trong emotePose.ts, dùng chung cho cả hai kiểu.
 */

/** MAX_CLIENTS (khi tắt AOI thì thấy hết) + người ngồi tĩnh ở các sạp vắng. */
const CAPACITY = MAX_CLIENTS + 150;
/** Đi nhanh hơn chừng này (m/s) thì động tác ngắn dừng lại. */
const EMOTE_CANCEL_SPEED = 0.5;
const FAR_DIST = 32;
const HIDE_DIST = 105;
const STAGGER = 3;

export interface Avatar {
  slot: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  phase: number;
  look: Look;
  /** 0→1: hiệu ứng "mọc lên" khi người này vừa vào tầm nhìn (AOI), đỡ cảm giác hiện đột ngột */
  grow: number;
  /** khoảng cách tới camera target, cập nhật mỗi khung hình */
  dist: number;
  initialized: boolean;
  /** POSE_STAND / POSE_SIT (ghế, hướng cố định) / POSE_GROUND / POSE_LIE / POSE_DANCE / POSE_KNEEL. */
  pose: number;
  /** Động tác ngắn đang diễn (0 = không) và số giây đã diễn. */
  emote: number;
  emoteT: number;
  /** Mốc nhịp nhảy (giờ server, ms) = Player.dance; cùng mốc thì nhảy cùng phách. Thắp hương: mốc bắt đầu kịch bản. */
  danceAt: number;
  /**
   * Thắp hương (POSE_INCENSE): chỗ quỳ (vị trí theo server); x/z/yaw khi đó do kịch bản (shared/incense.ts) quyết định
   * và `rite` là bước hiện tại (cầm hương, quỳ, vái… — incenseFx.ts đọc để vẽ nén hương trên tay).
   */
  ax: number;
  az: number;
  rite: IncenseStep;
}

const _pose = newBodyPose();

export class AvatarSystem {
  private free: number[] = [];
  private used = 0;
  private frame = 0;
  private renderer: AvatarRenderer;
  private styleNow: AvatarStyle;
  readonly all: Avatar[] = [];
  /** Độ cao mặt đất ở (x, z) — sàn / bậc sân khấu (shared/stage.ts groundHeight); null = mặt đất phẳng. */
  groundAt: ((x: number, z: number) => number) | null = null;
  /** Giờ server ước lượng (ms), main.ts đặt mỗi khung hình qua update(); nhịp nhảy tính từ đây. */
  private serverNow = 0;

  constructor(private scene: THREE.Scene, style: AvatarStyle = "box") {
    this.styleNow = style;
    this.renderer = this.makeRenderer(style);
  }

  get style(): AvatarStyle { return this.styleNow; }

  /** Đổi kiểu nhân vật lúc đang chạy: gỡ bộ vẽ cũ, vẽ lại mọi người bằng bộ mới. */
  setStyle(style: AvatarStyle) {
    if (style === this.styleNow) return;
    this.renderer.dispose();
    this.styleNow = style;
    this.renderer = this.makeRenderer(style);
    this.renderer.setUsed(this.used);
    for (const a of this.all) {
      this.renderer.applyLook(a);
      if (a.dist <= HIDE_DIST) this.writeAvatar(a, a.dist > FAR_DIST);
    }
    this.renderer.markDirty();
  }

  private makeRenderer(style: AvatarStyle): AvatarRenderer {
    return style === "chibi" ? new ChibiRenderer(this.scene, CAPACITY) : new BoxRenderer(this.scene, CAPACITY);
  }

  get drawCalls() { return this.renderer.drawCalls; }

  hasRoom(): boolean { return this.free.length > 0 || this.used < CAPACITY; }

  /** Đổi tư thế; khi ngồi thì đứng yên và quay theo `yaw` (hướng ra lối đi). */
  setPose(a: Avatar, pose: number, yaw?: number) {
    if (pose === POSE_INCENSE && a.pose !== POSE_INCENSE) { a.ax = a.x; a.az = a.z; }
    a.pose = pose;
    if (pose !== POSE_STAND) a.emote = 0; // ngồi ghế / ngồi bệt / nằm: dừng động tác đang diễn
    if (pose === POSE_SIT) { a.speed = 0; if (yaw !== undefined) a.yaw = yaw; }
    this.writeAvatar(a, a.dist > FAR_DIST);
    this.renderer.markDirty();
  }

  /** Diễn động tác ngắn (vẫy, nhảy…); đang ngồi/nằm thì bỏ qua (người gọi tự đứng dậy trước), trừ động tác `seated` khi ngồi ghế. */
  playEmote(a: Avatar, id: number) {
    const e = emoteById(id);
    if (!e || !(a.pose === POSE_STAND || (a.pose === POSE_SIT && e.seated))) return;
    a.emote = id;
    a.emoteT = 0;
  }

  /** Đặt thẳng vị trí (ngồi xuống, đứng dậy, người ngồi tĩnh): không nội suy, không tính tốc độ. */
  place(a: Avatar, x: number, z: number) {
    if (a.pose === POSE_INCENSE) { a.ax = x; a.az = z; a.initialized = true; return; }
    a.x = x; a.z = z; a.speed = 0; a.initialized = true;
  }

  add(x: number, z: number, look: Look): Avatar {
    const slot = this.free.length ? this.free.pop()! : this.used++;
    if (slot >= CAPACITY) throw new Error("Vượt quá số nhân vật tối đa");
    const a: Avatar = { slot, x, z, yaw: 0, speed: 0, phase: Math.random() * 6, look: { ...look }, grow: 0, dist: 0, initialized: false, pose: POSE_STAND, emote: 0, emoteT: 0, danceAt: 0,
      ax: x, az: z, rite: incenseStep(0, x, z) };
    this.renderer.setUsed(this.used);
    this.renderer.applyLook(a);
    this.all.push(a);
    return a;
  }

  setLook(a: Avatar, look: Look) {
    a.look = { ...look };
    this.renderer.applyLook(a);
    this.writeAvatar(a, a.dist > FAR_DIST);
    this.renderer.markDirty();
  }

  remove(a: Avatar) {
    this.renderer.release(a);
    this.renderer.markDirty();
    this.free.push(a.slot);
    const i = this.all.indexOf(a);
    if (i >= 0) this.all.splice(i, 1);
  }

  /**
   * Cập nhật vị trí đích (đã nội suy) cho avatar; hàm tự suy ra hướng mặt và tốc độ.
   */
  moveTo(a: Avatar, x: number, z: number, dt: number) {
    if (a.pose === POSE_SIT || a.pose === POSE_INCENSE) { this.place(a, x, z); return; }
    if (!a.initialized) { a.x = x; a.z = z; a.initialized = true; return; }
    const dx = x - a.x, dz = z - a.z;
    const d = Math.hypot(dx, dz);
    const inst = dt > 0 ? d / dt : 0;
    // Làm mượt tốc độ để animation không giật khi gói tin đến không đều.
    a.speed += (Math.min(inst, WALK_SPEED * 1.5) - a.speed) * Math.min(1, dt * 10);
    if (d > 0.002) {
      const target = Math.atan2(dx, dz);
      let diff = target - a.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      a.yaw += diff * Math.min(1, dt * 12);
    }
    a.x = x; a.z = z;
  }

  update(dt: number, cx: number, cz: number, serverNow = 0) {
    this.serverNow = serverNow;
    this.frame++;
    for (const a of this.all) {
      if (a.pose === POSE_INCENSE) {
        // Thắp hương: vị trí, hướng, tốc độ bước theo kịch bản tính từ mốc (giờ server) → mọi máy diễn giống nhau.
        const r = incenseStep((serverNow - a.danceAt) / 1000, a.ax, a.az, a.rite);
        a.x = r.x; a.z = r.z; a.yaw = r.yaw; a.speed = r.speed;
      }
      a.dist = Math.hypot(a.x - cx, a.z - cz);
      a.phase += a.speed * dt * 3.4;
      if (a.emote) {
        a.emoteT += dt;
        if (a.emoteT >= (emoteById(a.emote)?.dur ?? 0) || a.speed > EMOTE_CANCEL_SPEED) a.emote = 0;
      }
      if (a.dist > HIDE_DIST) { this.renderer.hide(a); continue; }
      const growing = a.grow < 1;
      if (growing) a.grow = Math.min(1, a.grow + dt * 4); // ~0.25 s
      const far = a.dist > FAR_DIST;
      if (far && !growing && (this.frame + a.slot) % STAGGER !== 0) continue;
      this.writeAvatar(a, far);
    }
    this.renderer.markDirty();
  }

  /** Giữa hai bàn tay và hướng lên của thân trên lúc vẽ gần nhất (cầm nén hương). */
  handAt(a: Avatar, pos: THREE.Vector3, up: THREE.Vector3): THREE.Vector3 {
    return this.renderer.handAt(a.slot, pos, up);
  }

  // ---------- nội bộ ----------

  private writeAvatar(a: Avatar, far: boolean) {
    const walk = far ? 0 : Math.min(a.speed / WALK_SPEED, 1);
    const beat = (Math.max(0, this.serverNow - a.danceAt) / 60000) * DANCE_BPM;
    const o = a.pose === POSE_INCENSE ? incensePose(_pose, a.rite, walk, a.phase)
      : bodyPose(_pose, a.pose, a.emote, a.emoteT, walk, a.phase, beat, this.serverNow / 1000);
    this.renderer.write(a, o, this.groundAt ? this.groundAt(a.x, a.z) : 0);
  }
}
