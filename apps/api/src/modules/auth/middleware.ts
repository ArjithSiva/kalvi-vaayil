import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../lib/errors.js';
import { can, type Action, type AuthActor } from '../policies/rbac.js';
import { UserModel } from '../users/schema.js';
import { SessionModel } from './sessions.js';
import type { AuthService } from './service.js';

export interface AuthenticatedRequest extends Request {
  actor?: AuthActor;
}

const PASSWORD_CHANGE_ALLOWLIST = new Set([
  'GET /api/v1/auth/me',
  'PUT /api/v1/auth/password',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/logout',
]);

export function createRequireAuth(authService: AuthService) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        throw new AppError({
          status: 401,
          code: 'MISSING_TOKEN',
          title: 'Unauthorized',
          message: 'Bearer access token required.',
        });
      }

      const token = header.slice('Bearer '.length).trim();
      const payload = authService.verifyAccessToken(token);

      const [activeSession, user] = await Promise.all([
        SessionModel.exists({
          _id: payload.sid,
          userId: payload.sub,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }),
        UserModel.findById(payload.sub).select('mustChangePassword deletedAt').lean(),
      ]);
      if (!activeSession || !user || user.deletedAt != null) {
        throw new AppError({
          status: 401,
          code: 'SESSION_REVOKED',
          title: 'Unauthorized',
          message: 'Session is no longer active.',
        });
      }

      if (user.mustChangePassword) {
        const cleanPath = req.originalUrl.split('?')[0] ?? '';
        const routeKey = `${req.method.toUpperCase()} ${cleanPath}`;
        if (!PASSWORD_CHANGE_ALLOWLIST.has(routeKey)) {
          throw new AppError({
            status: 403,
            code: 'PASSWORD_CHANGE_REQUIRED',
            title: 'Password change required',
            message: 'You must change your password before accessing other resources.',
          });
        }
      }

      req.actor = {
        userId: payload.sub,
        orgId: payload.orgId,
        role: payload.role,
        sessionId: payload.sid,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePolicy(action: Action) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.actor || !can(req.actor, action)) {
      next(
        new AppError({
          status: 403,
          code: 'FORBIDDEN',
          title: 'Forbidden',
          message: 'You do not have permission to perform this action.',
        }),
      );
      return;
    }
    next();
  };
}

/** Signs the request in when a token is sent, and lets anonymous requests through. */
export function createOptionalAuth(authService: AuthService) {
  const required = createRequireAuth(authService);
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
    req.headers.authorization ? required(req, res, next) : next();
}
