/**
 * Bắt lỗi lúc khởi động chợ (main.ts import file này ĐẦU TIÊN để lắng nghe trước khi các module khác chạy).
 * Không có WebGL, lỗi dựng cảnh, lỗi tải module… trước đây để thẻ "Vào chợ" đứng mãi ở "Đang tải…"; giờ hiện thẻ báo lỗi
 * tiếng Việt kèm cách khắc phục. main.ts gọi bootDone() khi khởi động xong: từ đó lỗi lẻ không còn coi là hỏng khởi động
 * (và nếu thẻ lỗi lỡ hiện vì một lỗi không chặn khởi động thì gỡ đi).
 * Mất ngữ cảnh WebGL giữa chừng (GPU reset, máy ngủ dậy…) → lớp phủ "Bấm để tải lại".
 */

/** Lỗi khởi động có câu báo sẵn cho người dùng. */
export class BootError extends Error {
  constructor(public userMessage: string, cause?: unknown) {
    super(userMessage, { cause });
  }
}

export const WEBGL_MSG = "Trình duyệt hoặc máy này không mở được đồ hoạ 3D (WebGL).";
const HINT = "Hãy bật “Tăng tốc phần cứng” (Hardware acceleration) trong cài đặt trình duyệt, cập nhật trình duyệt, "
  + "hoặc thử mở bằng Chrome / Edge bản mới.";

let booted = false;
let card: HTMLElement | null = null;

/** Câu báo cho một lỗi bất kỳ lúc khởi động. */
function reasonOf(err: unknown): string {
  if (err instanceof BootError) return err.userMessage;
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/webgl|context/i.test(msg)) return WEBGL_MSG;
  return msg ? `Có lỗi khi khởi động: ${msg}` : "Có lỗi khi khởi động.";
}

/** Hiện thẻ báo khởi động hỏng (ghi cả vào dòng trạng thái của thẻ "Vào chợ"). */
export function bootFailed(err: unknown): void {
  const reason = reasonOf(err);
  console.error("[boot]", err);
  const status = document.getElementById("joinStatus");
  if (status) { status.textContent = reason; status.classList.remove("hidden"); }
  card?.remove();
  card = document.createElement("div");
  card.className = "boot-fail";
  card.setAttribute("role", "alert");
  const box = document.createElement("div");
  box.className = "boot-card";
  const h = document.createElement("h1");
  h.textContent = "Không mở được chợ 3D";
  const p = document.createElement("p");
  p.textContent = reason;
  const hint = document.createElement("p");
  hint.className = "boot-hint";
  hint.textContent = HINT;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Tải lại trang";
  btn.addEventListener("click", () => location.reload());
  box.append(h, p, hint, btn);
  card.append(box);
  document.body.append(card);
}

/** Khởi động xong: thôi coi lỗi là hỏng khởi động. */
export function bootDone(): void {
  booted = true;
  card?.remove();
  card = null;
}

addEventListener("error", (e) => {
  if (booted) return;
  if (!e.error && /^Script error\.?$/.test(e.message)) return; // script trang khác (YouTube…): không đọc được, bỏ qua
  bootFailed(e.error ?? e.message);
});
addEventListener("unhandledrejection", (e) => {
  // Chỉ lỗi có câu báo sẵn hoặc lỗi WebGL mới chắc là hỏng khởi động; lời hứa lẻ bị từ chối (tải phụ…) thì bỏ qua.
  if (booted) return;
  const r = e.reason;
  if (r instanceof BootError || (r instanceof Error && /webgl/i.test(r.message))) bootFailed(r);
});

/** Có tạo được ngữ cảnh WebGL không (thử trước để báo lỗi rõ ràng thay vì lỗi của three.js). */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Mất ngữ cảnh WebGL: phủ lớp "Bấm để tải lại" (ngữ cảnh tự về thì gỡ lớp phủ). */
export function watchContextLoss(canvas: HTMLCanvasElement): void {
  let overlay: HTMLElement | null = null;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault(); // cho phép trình duyệt khôi phục ngữ cảnh
    if (overlay) return;
    const b = document.createElement("button");
    b.type = "button";
    overlay = b;
    overlay.className = "gl-lost";
    const t = document.createElement("b");
    t.textContent = "Mất kết nối đồ hoạ";
    const s = document.createElement("span");
    s.textContent = "Bấm để tải lại";
    overlay.append(t, s);
    overlay.addEventListener("click", () => location.reload());
    document.body.append(overlay);
  });
  canvas.addEventListener("webglcontextrestored", () => { overlay?.remove(); overlay = null; });
}
