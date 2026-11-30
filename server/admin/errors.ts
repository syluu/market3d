/** → HTTP 404 */
export class NotFoundError extends Error {}
/** → HTTP 409 */
export class ConflictError extends Error {}
/** → HTTP 413 (file quá lớn) */
export class TooLargeError extends Error {}
/** → HTTP 403 (đã đăng nhập, có quyền vào trang nhưng thao tác này đang bị tắt) */
export class ForbiddenError extends Error {}
