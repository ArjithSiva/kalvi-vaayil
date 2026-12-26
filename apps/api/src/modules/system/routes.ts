import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { isLiveKitConfigured, type AppConfig } from '../../config/env.js';
import type { LlmProviderPort } from '../../ports/llm.js';
import type { StoragePort } from '../../ports/storage.js';
import { recordAudit } from '../audit/schema.js';
import { AiModelModel } from '../ai/catalog.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { AssignmentSubmissionModel } from '../resources/schema.js';
import { RegistrationModel } from '../registrations/schema.js';
import { UserModel } from '../users/schema.js';
import { ServiceStatusModel } from './serviceStatus.js';
import { cleanupStorage } from './storageCleanup.js';

export interface SystemDeps {
  config: AppConfig;
  checkMongo: () => Promise<boolean>;
  checkKeyValue: () => Promise<boolean>;
  storage: StoragePort;
  llmProviders: LlmProviderPort[];
}

/** Midnight today in India, as a UTC instant. */
function startOfIstDay(now = Date.now()): Date {
  const offset = 330 * 60_000;
  return new Date(Math.floor((now + offset) / 86_400_000) * 86_400_000 - offset);
}

export function createSystemRouter(authService: AuthService, deps: SystemDeps): Router {
  const router = Router();
  router.use(createRequireAuth(authService), requirePolicy('admin:access'));

  router.get('/health', async (_req, res, next) => {
    try {
      const { config } = deps;
      const [mongoUp, kvUp, records, models] = await Promise.all([
        deps.checkMongo(),
        deps.checkKeyValue(),
        ServiceStatusModel.find().lean(),
        AiModelModel.find({ available: true }).select('provider status').lean(),
      ]);
      const record = new Map(records.map((r) => [r._id, r]));
      const has = (name: string) => deps.llmProviders.some((p) => p.name === name);
      const entry = (id: string, configured: boolean, up?: boolean, detail = '') => {
        const r = record.get(id);
        const failedLast =
          r?.lastErrorAt && (!r.lastOkAt || r.lastErrorAt.getTime() > r.lastOkAt.getTime());
        const status = !configured
          ? 'not_configured'
          : up === false || failedLast
            ? 'down'
            : up === true || r?.lastOkAt
              ? 'up'
              : 'unknown';
        return {
          id,
          status,
          detail,
          lastOkAt: r?.lastOkAt ?? null,
          lastError: r?.lastError ?? '',
          lastErrorAt: r?.lastErrorAt ?? null,
        };
      };
      const modelCount = (p: string) => {
        const list = models.filter((m) => m.provider === p);
        return `${list.length} models, ${list.filter((m) => m.status === 'working').length} verified`;
      };
      res.json({
        uptimeSeconds: Math.round(process.uptime()),
        services: [
          entry('database', true, mongoUp),
          entry(
            'cache',
            true,
            kvUp,
            config.UPSTASH_REDIS_REST_URL ? 'Upstash' : 'In memory (resets on restart)',
          ),
          entry('groq', has('groq'), undefined, has('groq') ? modelCount('groq') : ''),
          entry('gemini', has('gemini'), undefined, has('gemini') ? modelCount('gemini') : ''),
          entry('storage', Boolean(config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY)),
          entry('mail', Boolean(config.MAIL_PROVIDER && config.MAIL_API_KEY && config.MAIL_FROM)),
          entry('bhashini', Boolean(config.BHASHINI_USER_ID && config.BHASHINI_API_KEY)),
          entry('livekit', isLiveKitConfigured(config)),
        ],
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/summary', async (_req, res, next) => {
    try {
      const since = { $gte: startOfIstDay() };
      const count = (collection: string, filter: Record<string, unknown>) =>
        mongoose.connection.collection(collection).countDocuments(filter);
      const [newUsers, registrations, submissions, attendance, certificates, posts] =
        await Promise.all([
          UserModel.countDocuments({ createdAt: since }),
          RegistrationModel.countDocuments({ createdAt: since }),
          AssignmentSubmissionModel.countDocuments({ submittedAt: since }),
          count('attendances', { createdAt: since }),
          count('certificates', { createdAt: since }),
          count('communityposts', { createdAt: since }),
        ]);
      res.json({ newUsers, registrations, submissions, attendance, certificates, posts });
    } catch (err) {
      next(err);
    }
  });

  router.post('/storage/cleanup', async (req: AuthenticatedRequest, res, next) => {
    try {
      const { dryRun, mode } = z
        .object({
          dryRun: z.boolean().default(true),
          mode: z.enum(['orphans', 'expired']).default('orphans'),
        })
        .parse(req.body ?? {});
      const report = await cleanupStorage(deps.storage, { dryRun, mode });
      if (!dryRun) {
        await recordAudit({
          orgId: new mongoose.Types.ObjectId(req.actor!.orgId),
          actorId: new mongoose.Types.ObjectId(req.actor!.userId),
          action: 'admin.storage_cleanup',
          targetType: 'storage',
          targetId: 'global',
          ip: req.ip || '',
          metadata: { ...report },
        });
      }
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
