import { NextFunction, Request, Response } from 'express';

/**
 * /api/v1/console/manage/* is the same as /api/v1/super-admin/*, for someone signed in to the Console Admin. One set of
 * controllers answers both, so the two can never differ. auth.guard.ts then checks the console session instead.
 */
const PREFIX = '/api/v1/console/manage/';
const marked = new WeakSet<object>();
export const viaConsole = (req: object) => marked.has(req);

export function consoleManagePath(req: Request, _res: Response, next: NextFunction) {
  if (req.url.startsWith(PREFIX)) {
    marked.add(req);
    req.url = `/api/v1/super-admin/${req.url.slice(PREFIX.length)}`;
  }
  next();
}
