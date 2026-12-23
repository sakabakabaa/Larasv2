import type { NextFunction, Request, Response } from 'express';

/** Express 4 ignores rejected handlers, and an unhandled rejection stops the process. Sends them to the error handler. */
export function asyncRoute<Req extends Request = Request>(
  handler: (req: Req, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req as Req, res, next).catch(next);
  };
}
