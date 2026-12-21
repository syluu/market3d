import { playNoise, playTone } from "./sfx.ts";

/**
 * Bắn bia hội chợ (chuyển từ trò "Bắn bia" của mobile-control, bản một người chơi trên chính máy mình).
 * Chạy trên một canvas 2D phủ kín màn hình. Trong lúc chơi, main.ts ngừng vẽ chợ 3D, nên trò không tranh GPU với chợ.
 * Code này chỉ được tải khi bấm "Bắn bia" (import động trong shootingGallery.ts).
 *
 * Ngắm và bắn:
 *  - Cảm ứng: chạm vào đâu thì bắn vào đó.
 *  - Chuột: rê để ngắm, bấm để bắn (chuột phải: nạp đạn).
 *  - Bàn phím: mũi tên / WASD để ngắm, Space để bắn, R để nạp đạn.
 * Mỗi băng 6 viên, hết đạn thì tự nạp trong 1 giây. Hồng tâm 25, vòng ngoài 10, ngôi sao 50, bom −30.
 * Trúng liền 5 / 10 phát thì nhân ×2 / ×3.
 *
 * Màn hình dọc (điện thoại): thế giới hẹp và cao hơn (W × H đổi theo tỉ lệ màn hình) để bia không quá nhỏ.
 * Chi phí: nền tĩnh (mái, vách, quầy) vẽ một lần vào canvas phụ. Mỗi khung hình chỉ vẽ bia, hạt, chữ.
 * Không dùng shadowBlur (rất chậm trên điện thoại); quầng sáng là các hình tròn mờ.
 */

const DURATION = 60;
const COUNTDOWN = 3;
const END_HOLD = 1.6;
const MAG = 6;
const RELOAD = 1.0;
const POINTS = { ring: 10, bull: 25, star: 50, bomb: -30 };

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Lane { rail: number; s: number; dir: number; speed: number }
interface Target {
  type: "disc" | "bomb" | "star";
  lane: Lane | null;
  r: number; x: number; y: number; baseY: number; vx: number; phase: number;
  alive: boolean; hitT: number; spin: number;
}
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }
interface Popup { x: number; y: number; text: string; color: string; size: number; t: number }

export interface ShootResult { score: number; hits: number; shots: number; bestStreak: number }

export interface ShootingGameHost {
  /** Tên người chơi (hiện trên thẻ điểm trong trò). */
  name: string;
  /** Điểm cao nhất của mình (máy này). */
  best: number;
  /** Chơi xong một lượt. */
  onFinish(r: ShootResult): void;
  /** Bấm "Thôi" / Esc: main bật lại chợ. */
  onExit(): void;
}

export interface ShootingGame {
  destroy(): void;
  /** Trạng thái cho test tự động. */
  readonly debug: { phase: string; score: number; shots: number; hits: number; targets: number; W: number; H: number };
  /** Bắn vào toạ độ màn hình (test tự động). */
  shootAt(clientX: number, clientY: number): void;
  /** Toạ độ màn hình của các bia còn sống (test tự động). */
  targetsOnScreen(): { type: string; x: number; y: number }[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function createShootingGame(host: ShootingGameHost): ShootingGame {
  const root = el("div", "sg-overlay");
  const canvas = el("canvas", "sg-canvas");
  const exit = el("button", "sg-exit", "✕ Thôi");
  exit.type = "button";
  const result = el("div", "sg-result hidden");
  root.append(canvas, exit, result);
  document.body.append(root);
  const g = canvas.getContext("2d")!;
  const coarse = matchMedia("(pointer: coarse)").matches;

  // ---------------------------------------------------------------- thế giới (đổi theo tỉ lệ màn hình)
  let W = 1600, H = 900;
  let LANES: Lane[] = [];
  let WALL_TOP = 150, WALL_BOTTOM = 790, AWNING = 96, BULB_Y = 136, SPEED_K = 1;
  /** Cỡ bia: màn dọc (thế giới hẹp) phóng to bia cho dễ chạm. */
  let SIZE_K = 1;

  function layout() {
    const aspect = innerWidth / Math.max(1, innerHeight);
    if (aspect >= 1.2) { H = 900; W = clamp(Math.round(900 * aspect), 1200, 1600); }
    else { W = 760; H = clamp(Math.round(760 / Math.max(aspect, 0.4)), 900, 1500); }
    AWNING = Math.min(96, H * 0.107);
    WALL_TOP = Math.min(H * 0.167, AWNING + 60);
    WALL_BOTTOM = H * 0.878;
    SIZE_K = W < 1000 ? 1.3 : 1;
    BULB_Y = WALL_TOP - 14;
    const span = WALL_BOTTOM - WALL_TOP;
    // Màn hẹp: bia đi chậm lại một chút (đường đi ngắn hơn), nhưng không chậm theo đúng tỉ lệ.
    SPEED_K = (W / 1600) ** 0.7;
    LANES = [
      { rail: WALL_TOP + span * 0.3, s: 0.74, dir: 1, speed: 150 },
      { rail: WALL_TOP + span * 0.615, s: 0.87, dir: -1, speed: 190 },
      { rail: WALL_BOTTOM - 42, s: 1.0, dir: 1, speed: 230 },
    ];
  }

  // ---------------------------------------------------------------- trạng thái
  const pl = { cx: 0, cy: 0, score: 0, streak: 0, bestStreak: 0, shots: 0, hits: 0, ammo: MAG, reload: 0, recoil: 0, aimSeen: false };
  let best = host.best;
  let time = 0;
  let phase: "countdown" | "play" | "done" | "result" = "countdown";
  let doneAt = 0;
  let lastTick = -1;
  const targets: Target[] = [];
  const holes: { x: number; y: number; t: number }[] = [];
  const particles: Particle[] = [];
  const popups: Popup[] = [];
  let laneTimers: number[] = [];
  let starTimer = 0;

  function reset() {
    Object.assign(pl, { cx: W / 2, cy: H / 2, score: 0, streak: 0, bestStreak: 0, shots: 0, hits: 0, ammo: MAG, reload: 0, recoil: 0 });
    time = 0; phase = "countdown"; doneAt = 0; lastTick = -1;
    targets.length = holes.length = particles.length = popups.length = 0;
    laneTimers = LANES.map(() => rnd(0, 0.8));
    starTimer = rnd(4, 6);
    result.classList.add("hidden");
  }

  const playTime = () => clamp(time - COUNTDOWN, 0, DURATION);
  const progress = () => playTime() / DURATION;

  // ---------------------------------------------------------------- bia
  function spawnLane(lane: Lane): number {
    const r = 44 * lane.s * SIZE_K;
    const x = lane.dir > 0 ? -r - 10 : W + r + 10;
    if (targets.some((t) => t.lane === lane && t.alive && Math.abs(t.x - x) < r * 2.6)) return 0.25;
    const bomb = playTime() > 6 && Math.random() < 0.16;
    const y = lane.rail - 34 * lane.s * SIZE_K - r;
    targets.push({
      type: bomb ? "bomb" : "disc", lane, r, x, y, baseY: y, phase: 0,
      vx: lane.dir * lane.speed * SPEED_K * (1 + 0.6 * progress()) * rnd(0.85, 1.15),
      alive: true, hitT: 0, spin: 0,
    });
    return rnd(1.1, 2.0) * (1 - 0.35 * progress());
  }

  function spawnStar() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const baseY = WALL_TOP + rnd(35, 75);
    targets.push({
      type: "star", lane: null, r: 26 * SIZE_K, x: dir > 0 ? -40 : W + 40, baseY, y: baseY, phase: rnd(0, 6.28),
      vx: dir * rnd(380, 460) * SPEED_K, alive: true, hitT: 0, spin: 0,
    });
  }

  /** Bia ở trước (gần người bắn) được tính trước: bắn trúng cái mình nhìn thấy nằm trên. */
  function hitOrder(): Target[] {
    const stars = targets.filter((t) => t.type === "star");
    const onLanes = targets.filter((t) => t.lane).sort((a, b) => b.lane!.rail - a.lane!.rail);
    return [...stars, ...onLanes];
  }

  // ---------------------------------------------------------------- bắn
  function shoot() {
    if (phase !== "play") return;
    if (pl.reload > 0) { playTone(160, 0.04, { vol: 0.05 }); return; } // bóp cò khi đang nạp: "tạch"
    pl.ammo--;
    pl.shots++;
    pl.recoil = 1;
    playNoise(0.07, 0.16);
    playTone(240, 0.07, { to: 80, vol: 0.07 });

    const x = pl.cx, y = pl.cy;
    // Chạm bằng ngón tay kém chính xác hơn chuột: nới vùng trúng một chút.
    const slack = coarse ? 1.15 : 1;
    let hit: Target | null = null, dist = 0;
    for (const t of hitOrder()) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < t.r * (t.type === "star" ? 1.3 : 1) * slack) { hit = t; dist = d; break; }
    }

    if (!hit) {
      pl.streak = 0;
      if (y > WALL_TOP && y < WALL_BOTTOM) holes.push({ x, y, t: 0 });
      burst(x, y, "230,220,200", 5, 120);
    } else if (hit.type === "bomb") {
      kill(hit);
      pl.score = Math.max(0, pl.score + POINTS.bomb);
      pl.streak = 0;
      popup(hit.x, hit.y, `${POINTS.bomb}`, "#ff5252", 1.2);
      playNoise(0.35, 0.3);
      playTone(90, 0.4, { type: "sawtooth", to: 40, vol: 0.12 });
      burst(hit.x, hit.y, "255,140,40", 22, 420);
      burst(hit.x, hit.y, "60,60,60", 10, 220);
      navigator.vibrate?.(200);
    } else {
      kill(hit);
      pl.hits++;
      pl.streak++;
      pl.bestStreak = Math.max(pl.bestStreak, pl.streak);
      const mult = pl.streak >= 10 ? 3 : pl.streak >= 5 ? 2 : 1;
      const bull = hit.type === "disc" && dist < hit.r * 0.34;
      const base = hit.type === "star" ? POINTS.star : bull ? POINTS.bull : POINTS.ring;
      pl.score += base * mult;
      popup(hit.x, hit.y - hit.r, `+${base * mult}${mult > 1 ? ` ×${mult}` : ""}`, "#ffd43b", base >= 25 ? 1.25 : 1);
      if (bull) popup(hit.x, hit.y - hit.r - 34, "HỒNG TÂM!", "#ff922b", 0.8);
      playTone(hit.type === "star" ? 1320 : bull ? 1046 : 784, 0.12, { type: "triangle", vol: 0.12 });
      burst(hit.x, hit.y, hit.type === "star" ? "255,215,64" : "255,255,255", 12, 260);
      navigator.vibrate?.(base >= 25 ? 35 : 15);
    }
    if (pl.ammo <= 0) pl.reload = RELOAD;
  }

  function reload() {
    if (phase !== "play" || pl.reload > 0 || pl.ammo === MAG) return;
    pl.reload = RELOAD;
  }

  function kill(t: Target) {
    t.alive = false;
    t.hitT = 0;
    t.spin = (Math.random() < 0.5 ? -1 : 1) * rnd(4, 8);
  }

  function burst(x: number, y: number, color: string, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = rnd(0.3, 1) * speed;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: rnd(0.3, 0.6), max: 0.6, size: rnd(2, 5), color });
    }
  }

  function popup(x: number, y: number, text: string, color: string, size = 1) {
    popups.push({ x, y, text, color, size, t: 0 });
  }

  // ---------------------------------------------------------------- cập nhật
  function step(dt: number) {
    time += dt;
    if (phase === "countdown") {
      const n = Math.ceil(COUNTDOWN - time);
      if (n !== lastTick && n > 0) { lastTick = n; playTone(440, 0.15); }
      if (time >= COUNTDOWN) { phase = "play"; playTone(880, 0.4); }
    } else if (phase === "play") {
      const left = DURATION - playTime();
      const sec = Math.ceil(left);
      if (left <= 10 && sec !== lastTick) { lastTick = sec; playTone(sec <= 3 ? 990 : 660, 0.06, { vol: 0.08 }); }
      LANES.forEach((lane, i) => {
        laneTimers[i] -= dt;
        if (laneTimers[i] <= 0) laneTimers[i] = spawnLane(lane);
      });
      starTimer -= dt;
      if (starTimer <= 0) { spawnStar(); starTimer = rnd(5, 8); }
      if (playTime() >= DURATION) { phase = "done"; doneAt = time; playTone(330, 0.5, { type: "triangle" }); }
    } else if (phase === "done" && time - doneAt > END_HOLD) {
      showResult();
      return;
    }

    // Bàn phím: mũi tên / WASD dời tâm ngắm.
    const kx = (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
    const ky = (keys.has("arrowdown") || keys.has("s") ? 1 : 0) - (keys.has("arrowup") || keys.has("w") ? 1 : 0);
    if (kx || ky) { pl.aimSeen = true; pl.cx = clamp(pl.cx + kx * 900 * dt, 0, W); pl.cy = clamp(pl.cy + ky * 900 * dt, 0, H); }

    pl.recoil = Math.max(0, pl.recoil - dt * 6);
    if (pl.reload > 0) {
      pl.reload -= dt;
      if (pl.reload <= 0) { pl.reload = 0; pl.ammo = MAG; playTone(520, 0.05, { vol: 0.05 }); }
    }

    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      t.x += t.vx * dt * (t.alive ? 1 : 0.3);
      if (t.type === "star" && t.alive) t.y = t.baseY + Math.sin(time * 5 + t.phase) * 30;
      if (!t.alive) { t.hitT += dt; t.y += 520 * t.hitT * dt; }
      if ((!t.alive && t.hitT > 0.7) || t.x < -160 || t.x > W + 160) targets.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.life -= dt;
      if (q.life <= 0) { particles.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 600 * dt;
    }
    for (let i = popups.length - 1; i >= 0; i--) if ((popups[i].t += dt) > 1) popups.splice(i, 1);
    for (let i = holes.length - 1; i >= 0; i--) if ((holes[i].t += dt) > 4) holes.splice(i, 1);
  }

  function showResult() {
    phase = "result";
    const r: ShootResult = { score: pl.score, hits: pl.hits, shots: pl.shots, bestStreak: pl.bestStreak };
    const record = r.score > best;
    if (record) best = r.score;
    host.onFinish(r);
    const acc = r.shots ? Math.round((r.hits / r.shots) * 100) : 0;
    result.innerHTML = `
      <div class="sg-res-title">${record && r.score > 0 ? "🏆 Kỷ lục mới!" : "Hết giờ!"}</div>
      <div class="sg-res-score">${r.score} <small>điểm</small></div>
      <div class="sg-res-stats">Trúng ${r.hits}/${r.shots} phát (${acc}%) · chuỗi dài nhất ${r.bestStreak}</div>
      <div class="sg-res-best">Kỷ lục của bạn: ${best} điểm</div>
      <div class="sg-res-act"><button type="button" class="sg-again">Chơi lại</button><button type="button" class="sg-quit">Thôi</button></div>`;
    result.querySelector<HTMLButtonElement>(".sg-again")!.onclick = () => reset();
    result.querySelector<HTMLButtonElement>(".sg-quit")!.onclick = () => host.onExit();
    result.classList.remove("hidden");
  }

  // ---------------------------------------------------------------- vẽ
  let dpr = 1, scale = 1, ox = 0, oy = 0;
  const bg = document.createElement("canvas");
  const worldTransform = (c: CanvasRenderingContext2D) => c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);

  function resize() {
    const oldW = W, oldH = H;
    layout();
    // Điện thoại: tỉ lệ điểm ảnh tối đa 1.5 (màn 3× vẽ tốn gấp 4 mà nhìn không khác mấy).
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    const cw = innerWidth, ch = innerHeight;
    canvas.width = bg.width = Math.round(cw * dpr);
    canvas.height = bg.height = Math.round(ch * dpr);
    scale = Math.min(cw / W, ch / H);
    ox = (cw - W * scale) / 2;
    oy = (ch - H * scale) / 2;
    // Xoay máy giữa chừng: bia đang chạy giữ vị trí tương đối.
    if (oldW !== W || oldH !== H) {
      for (const t of targets) { t.x *= W / oldW; t.y *= H / oldH; t.baseY *= H / oldH; }
      pl.cx *= W / oldW; pl.cy *= H / oldH;
      holes.length = 0;
    }
    drawBackground();
  }

  function drawBackground() {
    const c = bg.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#120e2b";
    c.fillRect(0, 0, bg.width, bg.height);
    worldTransform(c);
    // Mái, quầy… vẽ theo bước cố định nên có thể tràn qua mép phải khi W lẻ: cắt theo khung thế giới.
    c.save();
    c.beginPath();
    c.rect(0, 0, W, H);
    c.clip();
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#1b1446");
    sky.addColorStop(1, "#3a1d5c");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    // Vách gỗ.
    const wood = c.createLinearGradient(0, WALL_TOP, 0, WALL_BOTTOM);
    wood.addColorStop(0, "#5b3a24");
    wood.addColorStop(1, "#3f2716");
    c.fillStyle = wood;
    c.fillRect(0, WALL_TOP, W, WALL_BOTTOM - WALL_TOP);
    c.strokeStyle = "rgba(0,0,0,0.25)";
    c.lineWidth = 2;
    for (let y = WALL_TOP + 46; y < WALL_BOTTOM; y += 46) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.strokeStyle = "rgba(255,255,255,0.04)";
    for (let i = 0, y = WALL_TOP; y < WALL_BOTTOM; y += 46, i++) {
      for (let x = (i % 2) * 130; x < W; x += 260) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 46); c.stroke(); }
    }
    // Cột hai bên.
    for (const x of [0, W - 40]) {
      c.fillStyle = "#7a4a2a"; c.fillRect(x, AWNING - 16, 40, H);
      c.fillStyle = "rgba(0,0,0,0.25)"; c.fillRect(x + 30, AWNING - 16, 10, H);
    }
    // Mái sọc đỏ trắng, mép lượn.
    const stripe = 80;
    for (let x = 0, i = 0; x < W; x += stripe, i++) {
      c.fillStyle = i % 2 ? "#f4f1ea" : "#d7263d";
      c.fillRect(x, 0, stripe, AWNING);
      c.beginPath(); c.arc(x + stripe / 2, AWNING, stripe / 2, 0, Math.PI); c.fill();
    }
    c.fillStyle = "rgba(0,0,0,0.18)";
    c.fillRect(0, AWNING - 10, W, 10);
    // Quầy phía trước.
    c.fillStyle = "#8a5530"; c.fillRect(0, WALL_BOTTOM, W, 22);
    c.fillStyle = "#b8743f"; c.fillRect(0, WALL_BOTTOM, W, 8);
    c.fillStyle = "#5a3219"; c.fillRect(0, WALL_BOTTOM + 22, W, H - WALL_BOTTOM - 22);
    for (let x = 0, i = 0; x < W; x += 50, i++) {
      c.fillStyle = i % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
      c.fillRect(x, WALL_BOTTOM + 22, 50, H - WALL_BOTTOM - 22);
    }
    c.restore();
  }

  const BULB_COLORS = ["#ffd43b", "#ff6b6b", "#4dabf7", "#69db7c", "#f783ac"];
  function drawLights() {
    const n = Math.round(26 * (W / 1600)) + 4;
    const yAt = (i: number) => BULB_Y + Math.sin((i / n) * Math.PI * 4) * 10;
    g.strokeStyle = "#222";
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= n; i++) i ? g.lineTo((i / n) * W, yAt(i)) : g.moveTo(0, yAt(0));
    g.stroke();
    for (let i = 0; i <= n; i++) {
      const on = (Math.floor(time * 2) + i) % 3 !== 0;
      const x = (i / n) * W, y = yAt(i) + 8;
      g.fillStyle = BULB_COLORS[i % BULB_COLORS.length];
      if (on) { g.globalAlpha = 0.25; circle(x, y, 13); } // quầng sáng
      g.globalAlpha = on ? 1 : 0.35;
      circle(x, y, 6);
    }
    g.globalAlpha = 1;
  }

  // Ray vẽ mỗi khung (không nằm trong nền tĩnh) để ray làn trước che chân bia làn sau.
  function drawRail(lane: Lane) {
    g.fillStyle = "#2b1a10"; g.fillRect(0, lane.rail - 6, W, 18);
    g.fillStyle = "#6d4426"; g.fillRect(0, lane.rail - 6, W, 5);
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(0, lane.rail + 12, W, 6);
  }

  function drawStick(r: number) {
    const k = r / 44;
    g.fillStyle = "#5a3a1e";
    g.fillRect(-4 * k, r - 2, 8 * k, 34 * k + 4);
  }

  function circle(x: number, y: number, r: number) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

  function drawDisc(t: Target) {
    const r = t.r;
    drawStick(r);
    g.fillStyle = "rgba(0,0,0,0.3)"; circle(4, 6, r);
    for (const [f, col] of [[1, "#d7263d"], [0.78, "#f4f1ea"], [0.56, "#d7263d"], [0.34, "#ffd43b"]] as const) { g.fillStyle = col; circle(0, 0, r * f); }
    g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  }

  function drawBomb(t: Target) {
    const r = t.r;
    drawStick(r);
    g.fillStyle = "rgba(0,0,0,0.3)"; circle(4, 6, r * 0.85);
    g.fillStyle = "#1e1e24"; circle(0, 0, r * 0.85);
    g.fillStyle = "#3a3a44"; g.fillRect(-r * 0.22, -r * 1.02, r * 0.44, r * 0.25);
    g.fillStyle = "rgba(255,255,255,0.25)"; circle(-r * 0.3, -r * 0.3, r * 0.22);
    g.strokeStyle = "#c9a26b"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(r * 0.3, -r * 1.35, r * 0.45, -r * 1.25); g.stroke();
    const sp = 5 * (0.6 + Math.random() * 0.6);
    g.fillStyle = "rgba(255,146,43,0.35)"; circle(r * 0.45, -r * 1.25, sp * 2.4);
    g.fillStyle = "#ffd43b"; circle(r * 0.45, -r * 1.25, sp);
    g.strokeStyle = "#ff5252"; g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-r * 0.3, -r * 0.05); g.lineTo(r * 0.3, r * 0.45);
    g.moveTo(r * 0.3, -r * 0.05); g.lineTo(-r * 0.3, r * 0.45);
    g.stroke();
  }

  function drawStar(t: Target) {
    const r = t.r;
    g.fillStyle = "rgba(255,212,59,0.22)"; circle(0, 0, r * 1.5);
    g.fillStyle = "#ffd43b";
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath(); g.fill();
    g.strokeStyle = "#b8860b"; g.lineWidth = 2; g.stroke();
  }

  function drawTarget(t: Target) {
    g.save();
    g.translate(t.x, t.y);
    if (!t.alive) {
      g.globalAlpha = clamp(1 - t.hitT / 0.7, 0, 1);
      g.rotate(t.spin * t.hitT * 0.4);
      g.scale(Math.max(0.05, Math.abs(Math.cos(t.hitT * 9))), 1);
    } else if (t.type === "star") g.rotate(time * 3);
    if (t.type === "disc") drawDisc(t); else if (t.type === "bomb") drawBomb(t); else drawStar(t);
    g.restore();
  }

  function drawCrosshair() {
    const r = 26 * (1 + pl.recoil * 0.35), x = pl.cx, y = pl.cy;
    for (const [w, col] of [[7, "rgba(0,0,0,0.55)"], [3.5, "#3ddc84"]] as const) {
      g.strokeStyle = col; g.lineWidth = w;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(x + dx * (r - 10), y + dy * (r - 10));
        g.lineTo(x + dx * (r + 12), y + dy * (r + 12));
      }
      g.stroke();
    }
    g.fillStyle = "#3ddc84"; circle(x, y, 3.5);
    if (pl.recoil > 0.6) {
      g.strokeStyle = `rgba(255,255,255,${pl.recoil - 0.6})`; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, r + 14 * (1 - pl.recoil), 0, Math.PI * 2); g.stroke();
    }
    if (pl.reload > 0) {
      g.strokeStyle = "#fff"; g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, r + 8, -Math.PI / 2, -Math.PI / 2 + (1 - pl.reload / RELOAD) * Math.PI * 2); g.stroke();
    }
  }

  function rr(x: number, y: number, w: number, h: number, r: number | number[]) { g.beginPath(); g.roundRect(x, y, w, h, r); }

  function bigText(text: string, y: number, size: number, color: string) {
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `900 ${size}px system-ui, sans-serif`;
    g.lineWidth = 10; g.strokeStyle = "rgba(0,0,0,0.6)"; g.strokeText(text, W / 2, y, W - 40);
    g.fillStyle = color; g.fillText(text, W / 2, y, W - 40);
  }

  function drawHud() {
    // Đồng hồ.
    const left = phase === "countdown" ? DURATION : Math.max(0, DURATION - playTime());
    const urgent = phase === "play" && left <= 10;
    g.fillStyle = "rgba(10,10,30,0.8)"; rr(W / 2 - 90, 14, 180, 64, 16); g.fill();
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "900 42px ui-monospace, Menlo, monospace";
    g.fillStyle = urgent && Math.floor(time * 4) % 2 ? "#ff5252" : "#fff";
    const s = Math.ceil(left);
    g.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, W / 2, 47);

    // Thẻ điểm trên quầy.
    const ch = Math.min(76, H - WALL_BOTTOM - 36), cw = Math.min(520, W - 80);
    const x = (W - cw) / 2, y0 = WALL_BOTTOM + 28;
    g.fillStyle = "rgba(10,10,30,0.82)"; rr(x, y0, cw, ch, 14); g.fill();
    g.fillStyle = "#3ddc84"; rr(x, y0, 10, ch, [14, 0, 0, 14]); g.fill();
    g.textAlign = "left";
    g.font = "bold 18px system-ui, sans-serif";
    g.fillStyle = "#eef0ff";
    const name = host.name.length > 14 ? host.name.slice(0, 13) + "…" : host.name;
    g.fillText(`${name} · kỷ lục ${best}`, x + 24, y0 + ch * 0.32);
    for (let k = 0; k < MAG; k++) {
      g.fillStyle = pl.reload === 0 && k < pl.ammo ? "#ffd43b" : "rgba(255,255,255,0.15)";
      rr(x + 24 + k * 14, y0 + ch * 0.6, 8, 18, 3); g.fill();
    }
    if (pl.reload > 0) { g.font = "bold 15px system-ui, sans-serif"; g.fillStyle = "#fff"; g.fillText("⟳ nạp đạn", x + 24 + MAG * 14 + 8, y0 + ch * 0.6 + 10); }
    else if (pl.streak >= 5) { g.font = "900 16px system-ui, sans-serif"; g.fillStyle = "#ff922b"; g.fillText(`🔥×${pl.streak >= 10 ? 3 : 2}`, x + 24 + MAG * 14 + 8, y0 + ch * 0.6 + 10); }
    g.textAlign = "right";
    g.font = "900 38px system-ui, sans-serif";
    g.fillStyle = "#3ddc84";
    g.fillText(String(pl.score), x + cw - 16, y0 + ch / 2 + 2);

    if (phase === "countdown") {
      g.fillStyle = "rgba(5,5,20,0.55)"; g.fillRect(0, 0, W, H);
      bigText(coarse ? "Chạm vào bia để bắn" : "Rê chuột ngắm · bấm để bắn", H / 2 - 120, W < 1000 ? 40 : 46, "#fff");
      bigText("Hồng tâm 25 · ⭐ 50 · 💣 −30 · hết đạn tự nạp", H / 2 - 60, W < 1000 ? 26 : 30, "#ffd8a8");
      bigText(String(Math.max(1, Math.ceil(COUNTDOWN - time))), H / 2 + 80, 140, "#ffd43b");
    } else if (phase === "play" && playTime() < 0.8) {
      g.globalAlpha = 1 - playTime() / 0.8;
      bigText("BẮN!", H / 2, 130, "#3ddc84");
      g.globalAlpha = 1;
    } else if (phase === "done") {
      g.fillStyle = "rgba(5,5,20,0.45)"; g.fillRect(0, 0, W, H);
      bigText("HẾT GIỜ!", H / 2, 96, "#fff");
    }
  }

  function render() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bg, 0, 0);
    worldTransform(g);
    for (const h of holes) {
      g.globalAlpha = clamp(4 - h.t, 0, 1);
      g.fillStyle = "rgba(255,230,200,0.25)"; circle(h.x, h.y, 7);
      g.fillStyle = "#140a04"; circle(h.x, h.y, 4.5);
    }
    g.globalAlpha = 1;
    drawLights();
    for (const lane of LANES) {
      for (const t of targets) if (t.lane === lane) drawTarget(t);
      drawRail(lane);
    }
    for (const t of targets) if (t.type === "star") drawTarget(t);
    for (const q of particles) { g.fillStyle = `rgba(${q.color},${clamp(q.life / q.max, 0, 1)})`; circle(q.x, q.y, q.size); }
    g.textAlign = "center"; g.textBaseline = "middle";
    for (const p of popups) {
      g.globalAlpha = clamp(1.6 - p.t * 1.6, 0, 1);
      g.font = `900 ${Math.round(30 * p.size * (1 + Math.max(0, 0.15 - p.t)))}px system-ui, sans-serif`;
      g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,0.7)"; g.strokeText(p.text, p.x, p.y - p.t * 60);
      g.fillStyle = p.color; g.fillText(p.text, p.x, p.y - p.t * 60);
    }
    g.globalAlpha = 1;
    drawHud();
    // Cảm ứng: chỉ loé tâm ngắm ngay sau khi chạm (ngón tay che chỗ chạm); chuột / phím: luôn hiện.
    if (phase === "play" && (pl.aimSeen || pl.recoil > 0)) drawCrosshair();
  }

  // ---------------------------------------------------------------- nhập liệu
  const keys = new Set<string>();
  const toWorld = (clientX: number, clientY: number) => ({ x: (clientX - ox) / scale, y: (clientY - oy) / scale });
  function aimAt(clientX: number, clientY: number) {
    const p = toWorld(clientX, clientY);
    pl.cx = clamp(p.x, 0, W);
    pl.cy = clamp(p.y, 0, H);
  }
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    pl.aimSeen = true;
    aimAt(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (e.pointerType === "mouse" && e.button === 2) { reload(); return; }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.pointerType !== "mouse") pl.aimSeen = false;
    aimAt(e.clientX, e.clientY);
    shoot();
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    e.stopImmediatePropagation(); // chợ không nhận phím trong lúc chơi (không đi, không mở chat)
    if (k === "escape") { host.onExit(); return; }
    if (e.code === "Space") { e.preventDefault(); if (!e.repeat) shoot(); return; }
    if (k === "r") { reload(); return; }
    if (k === "enter" && phase === "result") { reset(); return; }
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d"].includes(k)) { e.preventDefault(); keys.add(k); }
  };
  const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); e.stopImmediatePropagation(); };
  const onBlur = () => keys.clear();
  // capture: chạy trước bộ nghe phím của main.ts.
  addEventListener("keydown", onKeyDown, true);
  addEventListener("keyup", onKeyUp, true);
  addEventListener("blur", onBlur);
  addEventListener("resize", resize);
  exit.addEventListener("click", () => host.onExit());

  // ---------------------------------------------------------------- vòng lặp
  const STEP = 1 / 120;
  let raf = 0, last = performance.now(), acc = 0, destroyed = false;
  function frame(now: number) {
    if (destroyed) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (phase !== "result") {
      acc += dt;
      // step() có thể chuyển sang "result" giữa chừng.
      while (acc >= STEP && (phase as string) !== "result") { step(STEP); acc -= STEP; }
    } else acc = 0;
    render();
    raf = requestAnimationFrame(frame);
  }

  resize();
  reset();
  raf = requestAnimationFrame(frame);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      removeEventListener("keydown", onKeyDown, true);
      removeEventListener("keyup", onKeyUp, true);
      removeEventListener("blur", onBlur);
      removeEventListener("resize", resize);
      root.remove();
      canvas.width = canvas.height = bg.width = bg.height = 0; // trả bộ nhớ canvas ngay
    },
    get debug() {
      return { phase, score: pl.score, shots: pl.shots, hits: pl.hits, targets: targets.length, W, H };
    },
    shootAt(clientX: number, clientY: number) { aimAt(clientX, clientY); shoot(); },
    targetsOnScreen() {
      return targets.filter((t) => t.alive).map((t) => ({ type: t.type, x: ox + t.x * scale, y: oy + t.y * scale }));
    },
  };
}
