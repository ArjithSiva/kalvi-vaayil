import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import type { ProblemDetails } from '@kalvi/contracts';
import type { Logger } from './logger.js';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly expose: boolean;

  constructor(options: {
    status: number;
    code: string;
    title: string;
    message?: string;
    expose?: boolean;
  }) {
    super(options.message ?? options.title);
    this.status = options.status;
    this.code = options.code;
    this.title = options.title;
    this.expose = options.expose ?? options.status < 500;
  }
}

export function assertValidObjectId(value: string, label = 'id'): string {
  if (!mongoose.isValidObjectId(value)) {
    throw new AppError({
      status: 400,
      code: 'INVALID_ID',
      title: 'Invalid identifier',
      message: `Invalid ${label} format.`,
    });
  }
  return value;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(
    new AppError({
      status: 404,
      code: 'NOT_FOUND',
      title: 'Resource not found',
      message: `Route ${req.method} ${req.originalUrl} not found`,
    }),
  );
}

export function createErrorHandler(logger: Logger) {
  return function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
    const requestId = req.id ? String(req.id) : undefined;

    if (err instanceof AppError) {
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: err.title,
        status: err.status,
        detail: err.expose ? err.message : undefined,
        instance: req.originalUrl,
        code: err.code,
        requestId,
      };
      res.status(err.status).type('application/problem+json').json(problem);
      return;
    }

    // Map Mongoose CastError (invalid ObjectId) to 400 instead of leaking 500
    if (err instanceof mongoose.Error.CastError) {
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: 'Invalid identifier',
        status: 400,
        detail: `Invalid ${err.path} value.`,
        instance: req.originalUrl,
        code: 'INVALID_ID',
        requestId,
      };
      res.status(400).type('application/problem+json').json(problem);
      return;
    }

    // Map MongoDB duplicate key (11000) to 409 Conflict
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: unknown }).code === 11000
    ) {
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: 'Resource already exists',
        status: 409,
        detail: 'A record with the same unique value already exists.',
        instance: req.originalUrl,
        code: 'CONFLICT',
        requestId,
      };
      res.status(409).type('application/problem+json').json(problem);
      return;
    }

    // Map invalid JSON syntax errors from express.json() to 400
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: unknown }).status === 400
    ) {
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: 'Malformed JSON',
        status: 400,
        detail: 'Request body must be valid JSON.',
        instance: req.originalUrl,
        code: 'INVALID_JSON',
        requestId,
      };
      res.status(400).type('application/problem+json').json(problem);
      return;
    }

    // Client errors raised by Express/body-parser (e.g. 413 payload too large, 415 bad charset)
    if (err && typeof err === 'object') {
      const e = err as { status?: unknown; statusCode?: unknown; expose?: unknown; type?: unknown };
      const status = typeof e.status === 'number' ? e.status : e.statusCode;
      if (typeof status === 'number' && status >= 400 && status < 500 && e.expose === true) {
        const problem: ProblemDetails = {
          type: 'about:blank',
          title: status === 413 ? 'Payload too large' : 'Bad request',
          status,
          detail:
            status === 413 ? 'Request body is too large.' : 'The request could not be processed.',
          instance: req.originalUrl,
          code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
          requestId,
        };
        res.status(status).type('application/problem+json').json(problem);
        return;
      }
    }

    logger.error({ err, requestId, path: req.originalUrl }, 'Unhandled API error');

    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'INTERNAL_ERROR',
      instance: req.originalUrl,
      requestId,
    };
    res.status(500).type('application/problem+json').json(problem);
  };
}
