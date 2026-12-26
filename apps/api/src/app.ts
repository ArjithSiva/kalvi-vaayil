import crypto from 'node:crypto';
import compression from 'compression';
import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { type HealthResponse, type ReadyResponse } from '@kalvi/contracts';
import { buildOpenApiDocument } from '@kalvi/contracts/openapi';
import { sanitizeBody } from './common/sanitize.js';
import { parseOrigins, type AppConfig } from './config/env.js';
import { createErrorHandler, notFoundHandler } from './lib/errors.js';
import type { Logger } from './lib/logger.js';
import { createAdminRouter } from './modules/admin/routes.js';
import { createAiRouter } from './modules/ai/routes.js';
import { createSystemRouter } from './modules/system/routes.js';
import { createAttendanceRouter } from './modules/attendance/routes.js';
import { createAuthRouter } from './modules/auth/routes.js';
import type { AuthService } from './modules/auth/service.js';
import { createCertificatesRouter } from './modules/certificates/routes.js';
import { createCoursesRouter } from './modules/courses/routes.js';
import { createCommunityRouter } from './modules/community/routes.js';
import { createEngagementRouter } from './modules/engagement/routes.js';
import { DisabledBhashiniAdapter } from './adapters/bhashiniAdapter.js';
import { createGatePassRouter } from './modules/gatepass/routes.js';
import { createLanguageRouter } from './modules/language/routes.js';
import { SdkLiveKitAdapter, type LiveKitPort } from './modules/live/adapter.js';
import { createLiveKitWebhookHandler, createLiveRouter } from './modules/live/routes.js';
import { createRecommendationsRouter } from './modules/recommendations/routes.js';
import { createResourcesRouter } from './modules/resources/routes.js';
import { createRegistrationsRouter } from './modules/registrations/routes.js';
import { createUsersRouter } from './modules/users/routes.js';
import { createWorkshopsRouter } from './modules/workshops/routes.js';
import type { BhashiniPort } from './ports/bhashini.js';
import type { KeyValuePort } from './ports/keyValue.js';
import type { LlmProviderPort } from './ports/llm.js';
import type { StoragePort } from './ports/storage.js';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  checkMongo: () => Promise<boolean>;
  checkKeyValue: () => Promise<boolean>;
  authService?: AuthService;
  keyValue?: KeyValuePort;
  storage?: StoragePort;
  llmProviders?: LlmProviderPort[];
  bhashini?: BhashiniPort;
  liveKit?: LiveKitPort;
}

export function createApp(deps: AppDependencies): Express {
  const { config, logger, checkMongo, checkKeyValue } = deps;
  const app = express();

  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');

  app.use(helmet());

  const allowedOrigins = parseOrigins(config.WEB_ORIGINS);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );

  app.use(compression());

  const liveKit = deps.liveKit ?? new SdkLiveKitAdapter(config);
  // Mount LiveKit webhook BEFORE express.json(), sanitizeBody, and per-IP rate limiters
  // so raw-body SHA-256 verification succeeds and burst join events are never rate-limited.
  app.post(
    '/api/v1/webhooks/livekit',
    express.raw({ type: ['application/webhook+json', 'application/json'], limit: '256kb' }),
    createLiveKitWebhookHandler(liveKit, logger),
  );

  // Scoped 1 MB JSON parser for base64 WAV speech-to-text payloads; all other routes stay at 100 kb.
  app.use('/api/v1/language/asr', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(sanitizeBody);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => {
        const headerId = req.headers['x-request-id'];
        return typeof headerId === 'string' && headerId.length > 0 ? headerId : crypto.randomUUID();
      },
      customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
    }),
  );

  app.get('/healthz', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      service: 'kalvi-api',
      timestamp: new Date().toISOString(),
    };
    res.status(200).json(body);
  });

  app.get('/readyz', async (_req, res) => {
    const [mongoUp, kvUp] = await Promise.all([checkMongo(), checkKeyValue()]);
    const ready = mongoUp && kvUp;
    const body: ReadyResponse = {
      status: ready ? 'ready' : 'not_ready',
      checks: {
        mongo: mongoUp ? 'up' : 'down',
        keyValue: kvUp ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    };
    res.status(ready ? 200 : 503).json(body);
  });

  const openApiDoc = buildOpenApiDocument();
  app.get('/docs', (_req, res) => {
    res.status(200).json(openApiDoc);
  });

  const v1 = Router();
  // Responses can be user-specific: never let browsers/proxies reuse them unless a route opts in.
  v1.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  v1.get('/', (_req, res) => {
    res.json({ service: 'kalvi-api', version: 'v1' });
  });
  v1.use('/users', createUsersRouter(config));
  if (deps.authService && deps.keyValue) {
    v1.use('/auth', createAuthRouter(deps.authService, deps.keyValue));
    v1.use('/workshops', createWorkshopsRouter(deps.authService));
    v1.use('/', createLiveRouter(deps.authService, deps.keyValue, liveKit, config));
    v1.use('/registrations', createRegistrationsRouter(deps.authService));
    v1.use('/attendance', createAttendanceRouter(deps.authService, config));
    v1.use('/admin', createAdminRouter(deps.authService));
    v1.use('/certificates', createCertificatesRouter(deps.authService, config, deps.keyValue));
    v1.use('/community', createCommunityRouter(deps.authService));
    v1.use('/engagement', createEngagementRouter(deps.authService));
    v1.use('/courses', createCoursesRouter(deps.authService));
    v1.use('/gatepass', createGatePassRouter(deps.authService, config));
    v1.use('/recommendations', createRecommendationsRouter(deps.authService));
    v1.use('/ai', createAiRouter(deps.authService, deps.keyValue, deps.llmProviders ?? []));
    v1.use(
      '/language',
      createLanguageRouter(
        deps.authService,
        deps.keyValue,
        deps.bhashini ?? new DisabledBhashiniAdapter(),
      ),
    );
    if (deps.storage) {
      v1.use('/learning', createResourcesRouter(deps.authService, deps.storage));
      v1.use(
        '/system',
        createSystemRouter(deps.authService, {
          config,
          checkMongo,
          checkKeyValue,
          storage: deps.storage,
          llmProviders: deps.llmProviders ?? [],
        }),
      );
    }
  }
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
