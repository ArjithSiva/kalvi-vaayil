import { Router } from 'express';
import {
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  EmailChangeRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  ResetPasswordRequestSchema,
  UpdateProfileRequestSchema,
  VerifyEmailConfirmSchema,
} from '@kalvi/contracts';
import { createRateLimiter, emailFromBody } from '../../common/rateLimit.js';
import { validateBody } from '../../common/validate.js';
import type { KeyValuePort } from '../../ports/keyValue.js';
import { createRequireAuth, type AuthenticatedRequest } from './middleware.js';
import type { AuthService } from './service.js';

export function createAuthRouter(authService: AuthService, keyValue: KeyValuePort): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  // Per-IP limiter for credential-style endpoints
  const authLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'auth',
    maxRequests: 30,
    windowSeconds: 60,
  });
  // Refresh runs in the background on every page load, so it gets more headroom
  const refreshLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'auth-refresh',
    maxRequests: 120,
    windowSeconds: 60,
  });
  // Per-account limiters stop slow brute force and email flooding from many IPs
  const loginAccountLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'login-acct',
    maxRequests: 10,
    windowSeconds: 15 * 60,
    keyBy: emailFromBody,
  });
  const forgotAccountLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'forgot-acct',
    maxRequests: 5,
    windowSeconds: 60 * 60,
    keyBy: emailFromBody,
  });
  const verifySendLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'verify-send',
    maxRequests: 5,
    windowSeconds: 60 * 60,
    keyBy: (req) => (req as AuthenticatedRequest).actor?.userId ?? '',
  });

  router.post(
    '/register',
    authLimiter,
    validateBody(RegisterRequestSchema),
    async (req, res, next) => {
      try {
        const result = await authService.register(req.body, req.ip || '');
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/login',
    authLimiter,
    loginAccountLimiter,
    validateBody(LoginRequestSchema),
    async (req, res, next) => {
      try {
        const result = await authService.login(req.body, req.ip || '');
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/refresh',
    refreshLimiter,
    validateBody(RefreshRequestSchema),
    async (req, res, next) => {
      try {
        const tokens = await authService.refresh(req.body.refreshToken, req.ip || '');
        res.status(200).json(tokens);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/forgot-password',
    authLimiter,
    forgotAccountLimiter,
    validateBody(ForgotPasswordRequestSchema),
    async (req, res, next) => {
      try {
        await authService.forgotPassword(req.body.email);
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/reset-password',
    authLimiter,
    validateBody(ResetPasswordRequestSchema),
    async (req, res, next) => {
      try {
        await authService.resetPassword(req.body);
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/verify-email/confirm',
    authLimiter,
    validateBody(VerifyEmailConfirmSchema),
    async (req, res, next) => {
      try {
        await authService.confirmEmail(req.body.token);
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/verify-email/send',
    requireAuth,
    verifySendLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await authService.resendVerificationEmail(req.actor!.userId);
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      await authService.logout(req.actor!.sessionId);
      res.status(200).json({ status: 'ok' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout-all', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      await authService.logoutAll(req.actor!.userId);
      res.status(200).json({ status: 'ok' });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const sessions = await authService.listSessions(req.actor!.userId, req.actor!.sessionId);
      res.status(200).json(sessions);
    } catch (err) {
      next(err);
    }
  });

  router.delete(
    '/sessions/:sessionId',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await authService.revokeSession(req.actor!.userId, String(req.params.sessionId));
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await authService.getMe(req.actor!.userId);
      res.status(200).json(user);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/profile',
    requireAuth,
    validateBody(UpdateProfileRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = await authService.updateProfile(req.actor!.userId, req.body);
        res.status(200).json(user);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/password',
    requireAuth,
    validateBody(ChangePasswordRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const tokens = await authService.changePassword(req.actor!.userId, req.body, req.ip || '');
        res.status(200).json(tokens);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/email/change',
    requireAuth,
    validateBody(EmailChangeRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await authService.requestEmailChange(req.actor!.userId, req.body);
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/avatar/upload-ticket',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const ticket = await authService.createAvatarUploadTicket(req.actor!.userId);
        res.status(200).json(ticket);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put('/avatar', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const publicId = String(req.body?.publicId ?? '');
      res.status(200).json(await authService.setAvatar(req.actor!.userId, publicId));
    } catch (err) {
      next(err);
    }
  });

  router.get('/export', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const data = await authService.exportMyData(req.actor!.userId);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.delete(
    '/me',
    requireAuth,
    validateBody(DeleteAccountRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await authService.deleteAccount(req.actor!.userId, req.body, req.ip || '');
        res.status(200).json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
