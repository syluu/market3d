import { useEffect } from "preact/hooks";

/**
 * Sổ "còn thay đổi chưa lưu" của các tab quản trị (Thông báo, Sân khấu, Băng rôn…). Ngăn kéo trong chợ và trang /admin/
 * hỏi lại trước khi đóng / chuyển tab / rời trang khi còn mục chưa lưu.
 */
const dirty = new Set<string>();

export function setDirty(key: string, on: boolean): void {
  if (on) dirty.add(key); else dirty.delete(key);
}

export const anyDirty = (): boolean => dirty.size > 0;

/** Không còn gì chưa lưu, hoặc người dùng đồng ý bỏ → true (và xóa sổ). */
export function confirmDiscard(question = "Còn thay đổi chưa lưu, vẫn đóng?"): boolean {
  if (!anyDirty()) return true;
  if (!confirm(question)) return false;
  dirty.clear();
  return true;
}

/** Component báo trạng thái chưa lưu của mình; gỡ component thì tự xóa khỏi sổ. */
export function useDirty(key: string, on: boolean): void {
  useEffect(() => { setDirty(key, on); }, [key, on]);
  useEffect(() => () => setDirty(key, false), [key]);
}

/** Trang riêng /admin/: còn thay đổi chưa lưu thì trình duyệt hỏi trước khi rời / tải lại trang. */
export function guardUnload(): () => void {
  const h = (e: BeforeUnloadEvent) => {
    if (!anyDirty()) return;
    e.preventDefault();
    e.returnValue = ""; // trình duyệt cũ cần returnValue
  };
  addEventListener("beforeunload", h);
  return () => removeEventListener("beforeunload", h);
}
