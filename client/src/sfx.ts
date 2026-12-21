/**
 * Hiệu ứng âm thanh ngắn tổng hợp bằng WebAudio (không cần file âm thanh).
 * Trình duyệt chỉ cho phát tiếng sau khi người dùng đã chạm / bấm phím trên trang: AudioContext được tạo (hoặc
 * đánh thức) ở lần tương tác đầu tiên; trước đó mọi lệnh phát đều bị bỏ qua lặng lẽ.
 */

let ctx: AudioContext | null = null;

function unlock() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch { /* trình duyệt không có WebAudio */ }
}
for (const ev of ["pointerdown", "keydown", "touchstart"] as const) addEventListener(ev, unlock, { passive: true });

/** Một tiếng chuông: vài họa âm sin tắt dần (kiểu chuông máy tính tiền). */
function bell(c: AudioContext, out: AudioNode, t: number, freq: number, gain: number, decay: number) {
  for (const [mul, g] of [[1, 1], [2.76, 0.45], [5.4, 0.2]] as const) {
    const o = c.createOscillator(), a = c.createGain();
    o.type = "sine";
    o.frequency.value = freq * mul;
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(gain * g, t + 0.004);
    a.gain.exponentialRampToValueAtTime(0.0001, t + decay / mul ** 0.3);
    o.connect(a).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }
}

/** Tiếng "cạch" của ngăn kéo tiền: một nhát nhiễu ngắn lọc dải cao. */
function click(c: AudioContext, out: AudioNode, t: number, gain: number) {
  const len = Math.floor(c.sampleRate * 0.05);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
  src.buffer = buf;
  f.type = "bandpass"; f.frequency.value = 2600; f.Q.value = 1.2;
  a.gain.value = gain;
  src.connect(f).connect(a).connect(out);
  src.start(t);
}

/** Tiếng màn trập máy ảnh: hai nhát "tách" sát nhau. */
export function playShutter() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  click(c, c.destination, t, 0.8);
  click(c, c.destination, t + 0.07, 0.55);
}

/** Tiếng "bíp" đếm ngược hẹn giờ chụp; tiếng cuối cao hơn. */
export function playBeep(last = false) {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  const o = c.createOscillator(), a = c.createGain();
  o.type = "sine";
  o.frequency.value = last ? 1760 : 880;
  a.gain.setValueAtTime(0, t);
  a.gain.linearRampToValueAtTime(0.18, t + 0.01);
  a.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  o.connect(a).connect(c.destination);
  o.start(t);
  o.stop(t + 0.2);
}

/**
 * Tiếng thanh toán "cạch – ting ting – xủng xẻng": ngăn kéo bật ra, hai tiếng chuông, vài đồng xu leng keng.
 * @param volume 0..1 (giảm theo khoảng cách tới sạp); @param pan −1 (trái) .. 1 (phải).
 */
export function playCashRegister(volume = 1, pan = 0) {
  if (!ctx || ctx.state !== "running" || volume <= 0.01) return;
  const c = ctx, t = c.currentTime + 0.02;
  const out = c.createGain();
  out.gain.value = Math.min(1, volume) * 0.5;
  const p = c.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  out.connect(p).connect(c.destination);
  click(c, out, t, 0.9);
  bell(c, out, t + 0.07, 1568, 0.5, 0.9); // G6
  bell(c, out, t + 0.2, 2093, 0.55, 1.1); // C7
  for (let i = 0; i < 6; i++) bell(c, out, t + 0.3 + i * 0.045 + Math.random() * 0.03, 3800 + Math.random() * 2600, 0.12, 0.18);
  setTimeout(() => { out.disconnect(); p.disconnect(); }, 1800);
}

/**
 * Tiếng thắp hương xong (Thần Tài hiện, tiền bay): chuỗi chuông ngũ cung đi lên êm, rồi đồng xu leng keng rải rác.
 * @param volume 0..1 (người khác ở xa thì nhỏ hơn).
 */
export function playBlessing(volume = 1) {
  if (!ctx || ctx.state !== "running" || volume <= 0.01) return;
  const c = ctx, t = c.currentTime + 0.02;
  const out = c.createGain();
  out.gain.value = Math.min(1, volume) * 0.32;
  out.connect(c.destination);
  [1047, 1175, 1397, 1568, 1760, 2093].forEach((f, i) => bell(c, out, t + i * 0.11, f, 0.45, 1.6));
  for (let i = 0; i < 10; i++) bell(c, out, t + 0.6 + i * 0.09 + Math.random() * 0.05, 3600 + Math.random() * 2800, 0.1, 0.16);
  setTimeout(() => out.disconnect(), 3500);
}

/**
 * Bắt đầu đấu giá: hai tiếng chiêng trầm ngân dài rồi ba tiếng búa gõ "cộc cộc cộc" — đủ rõ để người đang dạo chợ biết.
 */
export function playAuctionStart() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.02;
  const out = c.createGain();
  out.gain.value = 0.4;
  out.connect(c.destination);
  bell(c, out, t, 196, 0.7, 2.6); // G3
  bell(c, out, t + 0.55, 262, 0.75, 2.8); // C4
  for (let i = 0; i < 3; i++) { click(c, out, t + 1.3 + i * 0.22, 1); bell(c, out, t + 1.3 + i * 0.22, 880, 0.12, 0.12); }
  setTimeout(() => out.disconnect(), 4500);
}

/** Thông báo của Ban quản lý: ba tiếng chuông ngắn đi lên (~1,5 s), nhẹ hơn và khác hồi chiêng đấu giá. */
export function playShout() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.02;
  const out = c.createGain();
  out.gain.value = 0.35;
  out.connect(c.destination);
  bell(c, out, t, 784, 0.5, 1.0); // G5
  bell(c, out, t + 0.22, 988, 0.5, 1.0); // B5
  bell(c, out, t + 0.44, 1319, 0.55, 1.1); // E6
  setTimeout(() => out.disconnect(), 2500);
}

/** Ném vòng: tiếng "vút" nhẹ lúc vòng rời tay (nhiễu lọc, tần số quét xuống). */
export function playWhoosh() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  const len = Math.floor(c.sampleRate * 0.3);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
  src.buffer = buf;
  f.type = "bandpass"; f.Q.value = 2;
  f.frequency.setValueAtTime(1800, t);
  f.frequency.exponentialRampToValueAtTime(500, t + 0.3);
  a.gain.value = 0.12;
  src.connect(f).connect(a).connect(c.destination);
  src.start(t);
}

/** Ném vòng trúng cổ chai: "keng" (thủy tinh) rồi chuông, hàng xa (nhiều điểm) chuông cao hơn. */
export function playRingHit(points: number) {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  bell(c, c.destination, t, 1900, 0.1, 0.35);
  const base = [660, 784, 988][Math.max(0, Math.min(2, points - 1))];
  bell(c, c.destination, t + 0.12, base, 0.12, 0.9);
  bell(c, c.destination, t + 0.26, base * 1.5, 0.1, 1.1);
}

/** Ném vòng chạm miệng chai bật ra: "cạch" thủy tinh ngắn. */
export function playRingRim() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  click(c, c.destination, t, 0.35);
  bell(c, c.destination, t, 2400, 0.05, 0.15);
}

/** Vòng rơi xuống bàn / đất: "lộc cộc" gỗ trầm. */
export function playRingDrop() {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.01;
  const o = c.createOscillator(), a = c.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(320, t);
  o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  a.gain.setValueAtTime(0.14, t);
  a.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(a).connect(c.destination);
  o.start(t);
  o.stop(t + 0.15);
}

/**
 * Bắn bia (shootingGame.ts): một tiếng dao động ngắn, tần số có thể quét từ `freq` tới `to`.
 * Tắt dần theo hàm mũ trong `dur` giây.
 */
export function playTone(freq: number, dur: number, opts: { to?: number; vol?: number; type?: OscillatorType } = {}) {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.005;
  const o = c.createOscillator(), a = c.createGain();
  o.type = opts.type ?? "square";
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  a.gain.setValueAtTime(opts.vol ?? 0.08, t);
  a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(a).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Bắn bia: một nhát nhiễu trắng tắt dần (tiếng súng, tiếng nổ). */
export function playNoise(dur: number, vol = 0.15) {
  if (!ctx || ctx.state !== "running") return;
  const c = ctx, t = c.currentTime + 0.005;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource(), a = c.createGain();
  src.buffer = buf;
  a.gain.value = vol;
  src.connect(a).connect(c.destination);
  src.start(t);
}
