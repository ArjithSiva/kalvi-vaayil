import { z } from 'zod';

export * from './auth.js';
export * from './workshops.js';
export * from './domain.js';
export * from './live.js';

export const ObjectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId');

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string().datetime(),
});

export const DependencyStatusSchema = z.enum(['up', 'down']);

export const ReadyResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    mongo: DependencyStatusSchema,
    keyValue: DependencyStatusSchema,
  }),
  timestamp: z.string().datetime(),
});

/** RFC 9457 Problem Details */
export const ProblemDetailsSchema = z.object({
  type: z.string().url().or(z.literal('about:blank')),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  code: z.string().optional(),
  requestId: z.string().optional(),
  errors: z
    .array(
      z.object({
        path: z.string(),
        message: z.string(),
      }),
    )
    .optional(),
});

export const CursorPaginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type ReadyResponse = z.infer<typeof ReadyResponseSchema>;
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;
export type CursorPaginationQuery = z.infer<typeof CursorPaginationQuerySchema>;
