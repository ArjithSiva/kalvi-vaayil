import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../../common/rateLimit.js';
import { validateBody } from '../../common/validate.js';
import type { BhashiniPort } from '../../ports/bhashini.js';
import type { KeyValuePort } from '../../ports/keyValue.js';
import { createRequireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';

const TranslateBodySchema = z.object({
  text: z.string().trim().min(1).max(2000),
  sourceLang: z.enum(['en', 'ta']),
  targetLang: z.enum(['en', 'ta']),
});

const TtsBodySchema = z.object({
  text: z.string().trim().min(1).max(1000),
  lang: z.enum(['en', 'ta']),
  gender: z.enum(['male', 'female']).optional(),
});

const AsrBodySchema = z.object({
  audioBase64: z.string().min(16).max(750_000),
  lang: z.enum(['en', 'ta']),
  audioFormat: z.enum(['wav', 'flac', 'ogg']).optional(),
  samplingRate: z.number().int().min(8000).max(48000).optional(),
});

export function createLanguageRouter(
  authService: AuthService,
  keyValue: KeyValuePort,
  bhashini: BhashiniPort,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  const userKey = (req: AuthenticatedRequest) => req.actor?.userId ?? req.ip ?? 'unknown';

  const translateLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'lang-translate',
    maxRequests: 30,
    windowSeconds: 60,
    keyBy: (req) => userKey(req as AuthenticatedRequest),
  });

  const speechLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'lang-speech',
    maxRequests: 15,
    windowSeconds: 60,
    keyBy: (req) => userKey(req as AuthenticatedRequest),
  });

  router.get('/status', requireAuth, async (_req, res, next) => {
    try {
      const status = await bhashini.getStatus();
      res.json(status);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/translate',
    requireAuth,
    translateLimiter,
    validateBody(TranslateBodySchema),
    async (req, res, next) => {
      try {
        const result = await bhashini.translate(req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/tts',
    requireAuth,
    speechLimiter,
    validateBody(TtsBodySchema),
    async (req, res, next) => {
      try {
        const result = await bhashini.tts(req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/asr',
    requireAuth,
    speechLimiter,
    validateBody(AsrBodySchema),
    async (req, res, next) => {
      try {
        const result = await bhashini.asr(req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
