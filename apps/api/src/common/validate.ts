import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import type { ProblemDetails } from '@kalvi/contracts';

export function validateBody<TSchema extends ZodTypeAny>(schema: TSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: 'Validation Failed',
        status: 400,
        detail: parsed.error.issues[0]
          ? `${parsed.error.issues[0].path.join('.') || 'body'}: ${parsed.error.issues[0].message}`
          : undefined,
        code: 'VALIDATION_ERROR',
        instance: req.originalUrl,
        requestId: req.id ? String(req.id) : undefined,
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      };
      res.status(400).type('application/problem+json').json(problem);
      return;
    }
    req.body = parsed.data;
    next();
  };
}
