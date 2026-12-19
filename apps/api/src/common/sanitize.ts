import type { NextFunction, Request, Response } from 'express';

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function stripUnsafeKeys(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeKeys(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k.startsWith('$') || k.includes('.') || FORBIDDEN_KEYS.has(k)) {
      continue;
    }
    clean[k] = stripUnsafeKeys(v, depth + 1);
  }
  return clean;
}

/**
 * Strips MongoDB operator keys ($ne, $gt, etc.), dotted keys, and prototype-pollution
 * keys from request bodies.
 */
export function sanitizeBody(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = stripUnsafeKeys(req.body);
  }
  next();
}
