/** Đếm số lớp UI đang mở (modal, popup). Còn ít nhất một lớp thì chợ không nhận phím di chuyển. */
let count = 0;
const listeners = new Set<(locked: boolean) => void>();

/** Khóa; trả về hàm mở khóa (gọi nhiều lần cũng chỉ mở một lần). */
export function lockUi(): () => void {
  if (++count === 1) for (const fn of listeners) fn(true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--count === 0) for (const fn of listeners) fn(false);
  };
}

export const uiLocked = () => count > 0;

export function onUiLockChange(fn: (locked: boolean) => void) { listeners.add(fn); }
