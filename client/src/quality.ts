/**
 * Chất lượng hình ảnh (Cao / Vừa / Thấp): nhớ lựa chọn của người dùng trong localStorage. Chưa chọn lần nào thì
 * tự chọn theo card đồ hoạ (defaultQuality). Máy chậm kéo dài thì gợi ý hạ một mức (mỗi phiên một lần, người dùng
 * tự quyết — không tự hạ).
 *  - Cao: đủ hiệu ứng (bóng đổ, glow, viền tối), tỉ lệ điểm ảnh ≤ 1.5.
 *  - Vừa: như Cao (nhân vật chibi, đồ trang trí, texture nét) nhưng bỏ bóng đổ / glow / viền tối, tỉ lệ điểm ảnh ≤ 1.
 *    Mặc định cho card đồ hoạ tích hợp (Intel UHD/Iris, AMD APU, GPU điện thoại): glow + bóng đổ là phần nặng nhất.
 *  - Thấp: nhẹ nhất — nhân vật hình hộp, ẩn đồ trang trí, texture nhỏ, tỉ lệ điểm ảnh 0.85.
 */
export type Quality = "high" | "medium" | "low";
/** Độ chi tiết của mô hình / texture: Vừa giống Cao, chỉ Thấp mới giảm. */
export type Detail = "high" | "low";

export const QUALITY_KEY = "cho3d-quality";
const HINT_KEY = "cho3d-quality-hint";

export const QUALITY_LABEL: Record<Quality, string> = { high: "Cao", medium: "Vừa", low: "Thấp" };
/** Bấm nút chất lượng: Cao → Vừa → Thấp → Cao. */
export const nextQuality = (q: Quality): Quality => (q === "high" ? "medium" : q === "medium" ? "low" : "high");
/** Mức thấp hơn một bậc để gợi ý khi máy giật (Thấp thì không còn gì để hạ). */
export const lowerQuality = (q: Quality): Quality | null => (q === "high" ? "medium" : q === "medium" ? "low" : null);
export const detailOf = (q: Quality): Detail => (q === "low" ? "low" : "high");
/** Bóng đổ, glow, viền tối: chỉ ở mức Cao. */
export const effectsOn = (q: Quality) => q === "high";
/** Trần tỉ lệ điểm ảnh theo mức. */
export const pixelRatioCap = (q: Quality) => (q === "high" ? 1.5 : q === "medium" ? 1 : 0.85);

/** Giá trị đã lưu; null = chưa chọn lần nào (hoặc giá trị hỏng). */
export const parseQuality = (raw: string | null): Quality | null =>
  raw === "high" || raw === "medium" || raw === "low" ? raw : null;

/**
 * Mức mặc định theo tên card đồ hoạ (WebGL UNMASKED_RENDERER, vd. "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 …)"):
 *  - vẽ bằng CPU (SwiftShader, llvmpipe, Microsoft Basic Render…) → Thấp;
 *  - card tích hợp: Intel (trừ Arc), AMD APU ("Radeon(TM) Graphics", "Radeon Vega 8 Graphics"…), GPU điện thoại
 *    (Mali, Adreno, PowerVR) → Vừa;
 *  - còn lại (card rời NVIDIA / AMD / Intel Arc, Apple, không đọc được tên) → Cao.
 */
export function defaultQuality(gpu: string | null): Quality {
  if (!gpu) return "high";
  if (/swiftshader|llvmpipe|softpipe|lavapipe|microsoft basic render|software/i.test(gpu)) return "low";
  if (/intel/i.test(gpu) && !/\barc\b/i.test(gpu)) return "medium";
  if (/radeon(\(tm\))?( vega \d+| r\d)? graphics|radeon vega/i.test(gpu)) return "medium";
  if (/\b(mali|adreno|powervr)\b/i.test(gpu)) return "medium";
  return "high";
}

/** Tên card đồ hoạ mà trình duyệt cho đọc (null nếu bị ẩn). */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string | null {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof name === "string" && name ? name : null;
  } catch { return null; }
}

/** Mức đã chọn (localStorage) nếu có, không thì mức mặc định theo card đồ hoạ. */
export function loadQuality(gpu: string | null): { quality: Quality; auto: boolean } {
  let saved: Quality | null = null;
  try { saved = parseQuality(localStorage.getItem(QUALITY_KEY)); } catch { /* chế độ riêng tư */ }
  return saved ? { quality: saved, auto: false } : { quality: defaultQuality(gpu), auto: true };
}

export function saveQuality(q: Quality): void {
  try { localStorage.setItem(QUALITY_KEY, q); } catch { /* chế độ riêng tư */ }
}

/**
 * Đếm số lần đo liên tiếp (mỗi giây một lần) có frame p95 vượt ngưỡng. Đủ `seconds` lần liên tiếp → true (một lần).
 * Một giây mượt lại thì đếm lại từ đầu.
 */
export class SlowWatch {
  private streak = 0;
  private fired = false;
  constructor(private limitMs = 34, private seconds = 10) {}
  push(p95: number): boolean {
    if (this.fired) return false;
    this.streak = p95 > this.limitMs ? this.streak + 1 : 0;
    if (this.streak < this.seconds) return false;
    this.fired = true;
    return true;
  }
  reset(): void { this.streak = 0; }
}

/** Đã gợi ý trong phiên này chưa (sessionStorage: đóng tab là quên). */
export function hintedThisSession(): boolean {
  try { return sessionStorage.getItem(HINT_KEY) === "1"; } catch { return false; }
}

/** Thẻ nhỏ dưới thanh trên cùng: "Chuyển sang chất lượng Vừa?" [Chuyển] [Không]. */
export function showLowQualityHint(to: Quality, onYes: () => void): void {
  try { sessionStorage.setItem(HINT_KEY, "1"); } catch { /* bỏ qua */ }
  const box = document.createElement("div");
  box.className = "q-suggest";
  box.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = `Hình đang hơi giật. Chuyển sang chất lượng ${QUALITY_LABEL[to]}?`;
  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "primary";
  yes.textContent = "Chuyển";
  const no = document.createElement("button");
  no.type = "button";
  no.textContent = "Không";
  const close = () => { clearTimeout(timer); box.remove(); };
  yes.addEventListener("click", () => { close(); onYes(); });
  no.addEventListener("click", close);
  const timer = setTimeout(close, 20_000);
  box.append(text, yes, no);
  document.body.append(box);
}
