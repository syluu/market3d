/** → HTTP 404 */
export class NotFoundError extends Error {}
/** → HTTP 409 */
export class ConflictError extends Error {}
/** → HTTP 413 (file quá lớn) */
export class TooLargeError extends Error {}
