/**
 * Bộ nhớ đệm người dùng đã đăng nhập (theo id = sub của token), để mỗi yêu cầu API không phải chạy lại
 * upsert users + nối sạp + tìm sạp + kiểm tra cộng tác viên (~6 câu SQL). Token vẫn được xác minh chữ ký mỗi lần
 * (kể cả kiểm tra tên miền email); chỉ phần đọc / ghi DB được bỏ qua khi còn trong bộ đệm.
 *
 * Đúng đắn: mọi chỗ đổi dữ liệu nằm trong AuthUser phải gọi `invalidateUser(id)` (users: vai trò, khóa, tên, trang phục)
 * hoặc `invalidateAllUsers()` (đổi người bán của sạp, gỡ / tạo sạp, danh sách cộng tác viên) SAU KHI transaction đã ghi xong.
 * Mỗi lần xóa còn tăng `generation`: lần nạp user bắt đầu trước khi xóa (có thể đã đọc dữ liệu cũ) sẽ không được lưu vào bộ đệm.
 * Bộ đệm nằm trong RAM của một tiến trình (chợ chạy một server); TTL ngắn để chỗ nào lỡ quên xóa cũng tự đúng lại.
 */

/** Giữ tối đa bao lâu (ms). */
export const USER_CACHE_TTL_MS = 30_000;
/** Số người tối đa trong bộ đệm; đầy thì bỏ người cũ nhất. */
export const USER_CACHE_MAX = 5_000;

interface Entry<T> { value: T; email: string; googleId: string | null; expires: number }

let generation = 0;
const caches = new Set<UserCache<unknown>>();

export class UserCache<T> {
  private map = new Map<string, Entry<T>>();
  /** Số lần trúng / trượt (để test và theo dõi). */
  hits = 0;
  misses = 0;

  constructor(
    private ttlMs = USER_CACHE_TTL_MS,
    private max = USER_CACHE_MAX,
    private now: () => number = Date.now,
  ) {
    caches.add(this as UserCache<unknown>);
  }

  /**
   * User đã lưu, nếu còn hạn và token vẫn khớp: cùng email, và token có ID Google thì phải trùng ID đã lưu
   * (khác → nạp lại để ghi google_id mới). Không có → null.
   */
  get(id: string, email: string, googleId: string | null): T | null {
    const e = this.map.get(id);
    if (!e || e.expires <= this.now() || e.email !== email || (googleId !== null && e.googleId !== googleId)) {
      if (e) this.map.delete(id);
      this.misses++;
      return null;
    }
    this.hits++;
    return e.value;
  }

  /** Lưu user vừa nạp. `gen` = generation() lúc bắt đầu nạp: có lần xóa xen giữa thì bỏ qua (dữ liệu có thể đã cũ). */
  set(id: string, email: string, googleId: string | null, value: T, gen: number): void {
    if (gen !== generation) return;
    this.map.delete(id); // đưa xuống cuối (Map giữ thứ tự chèn → phần tử đầu là cũ nhất)
    this.map.set(id, { value, email, googleId, expires: this.now() + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }

  delete(id: string): void { this.map.delete(id); }
  clear(): void { this.map.clear(); }
  get size(): number { return this.map.size; }
}

/** Số lần đã xóa bộ đệm (đọc trước khi nạp user, truyền lại cho `set`). */
export function userCacheGeneration(): number { return generation; }

/** Dữ liệu của một người vừa đổi (vai trò, khóa tài khoản, tên, trang phục…): gọi sau khi đã ghi DB. */
export function invalidateUser(id: string): void {
  generation++;
  for (const c of caches) c.delete(id);
}

/** Đổi nhiều người cùng lúc (người bán của sạp, danh sách cộng tác viên…): xóa cả bộ đệm. Gọi sau khi đã ghi DB. */
export function invalidateAllUsers(): void {
  generation++;
  for (const c of caches) c.clear();
}

/** Cho test: xóa sạch bộ đệm. */
export const clearUserCache = invalidateAllUsers;
