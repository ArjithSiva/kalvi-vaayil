import type { NextFunction, Response } from 'express';
import { createRequireAuth, type AuthenticatedRequest } from './middleware.js';
import type { AuthService } from './service.js';

/**
 * Populates `req.actor` when a valid Bearer token is present, and silently
 * continues as a guest otherwise. Used by public endpoints whose output
 * depends on who is asking (e.g. draft workshops, meeting links).
 */
export function createOptionalAuth(authService: AuthService) {
  const requireAuth = createRequireAuth(authService);
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.headers.authorization) {
      next();
      return;
    }
    void requireAuth(req, res, () => next());
  };
}
