/**
 * Chất lượng hình ảnh (Cao / Thấp): nhớ lựa chọn của người dùng trong localStorage; máy chậm kéo dài thì gợi ý chuyển
 * sang Thấp (mỗi phiên một lần, người dùng tự quyết — không tự hạ).
 */
export type Quality = "high" | "low";

export const QUALITY_KEY = "cho3d-quality";
const HINT_KEY = "cho3d-quality-hint";

export const parseQuality = (raw: string | null): Quality => (raw === "low" ? "low" : "high");

export function loadQuality(): Quality {
  try { return parseQuality(localStorage.getItem(QUALITY_KEY)); } catch { return "high"; }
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

/** Thẻ nhỏ dưới thanh trên cùng: "Chuyển sang chất lượng Thấp?" [Chuyển] [Không]. */
export function showLowQualityHint(onYes: () => void): void {
  try { sessionStorage.setItem(HINT_KEY, "1"); } catch { /* bỏ qua */ }
  const box = document.createElement("div");
  box.className = "q-suggest";
  box.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = "Hình đang hơi giật. Chuyển sang chất lượng Thấp?";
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
