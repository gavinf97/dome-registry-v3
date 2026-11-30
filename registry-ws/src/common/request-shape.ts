import type { NextFunction, Request, Response } from 'express';

/** The deepest body the API takes is five levels. Anything far past that is not a real request. */
const MAX_DEPTH = 20;

/** Walks level by level, so a very deep body cannot use up the stack. */
export function tooDeep(body: unknown, max = MAX_DEPTH): boolean {
  let level: unknown[] = [body];
  for (let depth = 0; level.length; depth++) {
    const objects = level.filter((v): v is object => typeof v === 'object' && v !== null);
    if (objects.length && depth >= max) return true;
    level = objects.flatMap((v) => Object.values(v) as unknown[]);
  }
  return false;
}

/** Refuses a null character in the address and a body nested too deeply. Runs after the parser. */
export function refuseOddShapes(req: Request, res: Response, next: NextFunction): void {
  if (/%00|\0/.test(req.originalUrl) || tooDeep(req.body))
    res.status(400).json({
      statusCode: 400,
      message: 'The request could not be read.',
      error: 'Bad Request',
    });
  else next();
}
