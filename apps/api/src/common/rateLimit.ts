import type { NextFunction, Request, Response } from 'express';
import type { KeyValuePort } from '../ports/keyValue.js';
import { AppError } from '../lib/errors.js';

export interface RateLimitOptions {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
  /** Returns the bucket subject (defaults to the client IP). Return '' to skip limiting. */
  keyBy?: (req: Request) => string;
}

/**
 * Fixed-window limiter backed by an atomic counter (see KeyValuePort.incr), so
 * concurrent requests and multiple API instances share one accurate count.
 */
export function createRateLimiter(kv: KeyValuePort, opts: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subject = opts.keyBy ? opts.keyBy(req) : req.ip || 'unknown';
      if (!subject) {
        next();
        return;
      }
      const count = await kv.incr(`rl:${opts.keyPrefix}:${subject}`, opts.windowSeconds);
      res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.maxRequests - count)));

      if (count > opts.maxRequests) {
        res.setHeader('Retry-After', String(opts.windowSeconds));
        next(
          new AppError({
            status: 429,
            code: 'RATE_LIMITED',
            title: 'Too Many Requests',
            message: 'Rate limit exceeded. Please try again later.',
          }),
        );
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Normalised email taken from a JSON body, for per-account limiting. */
export function emailFromBody(req: Request): string {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
}
