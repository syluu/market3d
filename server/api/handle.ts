import type { NextFunction, Request, Response } from "express";
import { ConflictError, ForbiddenError, NotFoundError, TooLargeError } from "../admin/errors.ts";
import { ValidationError } from "../validate.ts";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Bọc handler async: lỗi nghiệp vụ → 400/403/404/409/413, lỗi khác → apiFallbacks (500). */
export const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof ValidationError) res.status(400).json({ error: e.message });
    else if (e instanceof ForbiddenError) res.status(403).json({ error: e.message });
    else if (e instanceof NotFoundError) res.status(404).json({ error: e.message });
    else if (e instanceof ConflictError) res.status(409).json({ error: e.message });
    else if (e instanceof TooLargeError) res.status(413).json({ error: e.message });
    else next(e);
  }
};
