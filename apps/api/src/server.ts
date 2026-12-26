import { DisabledBhashiniAdapter, UlcaBhashiniAdapter } from './adapters/bhashiniAdapter.js';
import { CloudinaryStorageAdapter } from './adapters/cloudinaryStorage.js';
import { HttpMailerAdapter } from './adapters/httpMailer.js';
import { GeminiProvider, GroqProvider } from './adapters/llmProviders.js';
import { MemoryKeyValueAdapter } from './adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from './adapters/memoryMailer.js';
import { MemoryStorageAdapter } from './adapters/memoryStorage.js';
import { UpstashKeyValueAdapter } from './adapters/upstashKeyValue.js';
import { createApp } from './app.js';
import { loadConfig, shouldRunInlineWorker } from './config/env.js';
import { connectMongo, disconnectMongo, pingMongo } from './db/mongo.js';
import { createLogger } from './lib/logger.js';
import { recordService, tracked } from './modules/system/serviceStatus.js';
import {
  shouldStartStorageCleanup,
  startStorageCleanupSchedule,
} from './modules/system/storageCleanup.js';
import { AuthService } from './modules/auth/service.js';
import { dropLegacyQuizIndex } from './modules/certificates/schema.js';
import type { LlmProviderPort } from './ports/llm.js';
import { startInlineWorker } from './worker.js';

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const keyValue =
    config.UPSTASH_REDIS_REST_URL && config.UPSTASH_REDIS_REST_TOKEN
      ? new UpstashKeyValueAdapter({
          restUrl: config.UPSTASH_REDIS_REST_URL,
          restToken: config.UPSTASH_REDIS_REST_TOKEN,
        })
      : new MemoryKeyValueAdapter();

  const mailer =
    config.MAIL_PROVIDER && config.MAIL_API_KEY && config.MAIL_FROM
      ? new HttpMailerAdapter({
          provider: config.MAIL_PROVIDER,
          apiKey: config.MAIL_API_KEY,
          from: config.MAIL_FROM,
        })
      : new MemoryMailerAdapter();

  const storage =
    config.STORAGE_DRIVER === 'cloudinary' &&
    config.CLOUDINARY_CLOUD_NAME &&
    config.CLOUDINARY_API_KEY &&
    config.CLOUDINARY_API_SECRET
      ? new CloudinaryStorageAdapter({
          cloudName: config.CLOUDINARY_CLOUD_NAME,
          apiKey: config.CLOUDINARY_API_KEY,
          apiSecret: config.CLOUDINARY_API_SECRET,
        })
      : new MemoryStorageAdapter();

  const llmProviders: LlmProviderPort[] = [];
  if (config.GROQ_API_KEY) llmProviders.push(new GroqProvider(config.GROQ_API_KEY));
  if (config.GEMINI_API_KEY) llmProviders.push(new GeminiProvider(config.GEMINI_API_KEY));

  const bhashini =
    config.BHASHINI_USER_ID && config.BHASHINI_API_KEY
      ? new UlcaBhashiniAdapter({
          userId: config.BHASHINI_USER_ID,
          apiKey: config.BHASHINI_API_KEY,
          pipelineId: config.BHASHINI_PIPELINE_ID || undefined,
          keyValue,
        })
      : new DisabledBhashiniAdapter();

  if (config.NODE_ENV === 'production') {
    if (
      config.STORAGE_DRIVER === 'memory' ||
      !(config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY)
    ) {
      logger.warn(
        'Using in-memory file storage: uploads will be lost on restart. Configure Cloudinary.',
      );
    }
    if (!(config.MAIL_PROVIDER && config.MAIL_API_KEY && config.MAIL_FROM)) {
      logger.warn(
        'No mail provider configured: verification and password-reset emails are NOT delivered.',
      );
    }
    if (!(config.UPSTASH_REDIS_REST_URL && config.UPSTASH_REDIS_REST_TOKEN)) {
      logger.warn(
        'Using in-memory rate limits/quotas: they reset on restart and are per-instance. Configure Upstash.',
      );
    }
    if (llmProviders.length === 0) {
      logger.warn('No AI provider key configured: AI Tutor endpoints will be unavailable.');
    }
  }

  await connectMongo(config, logger);
  await dropLegacyQuizIndex();

  // Record the outcome of real mail sends for the admin health panel.
  const send = mailer.send.bind(mailer);
  mailer.send = (message) => tracked('mail', () => send(message));

  const authService = new AuthService(config, mailer, storage, logger);
  const bootstrapped = await authService.bootstrapFirstAdmin();
  if (bootstrapped) {
    logger.info('Bootstrapped initial admin account from environment');
  }

  const app = createApp({
    config,
    logger,
    checkMongo: pingMongo,
    checkKeyValue: () => keyValue.ping(),
    authService,
    keyValue,
    storage,
    llmProviders,
    bhashini,
  });

  const stopInlineWorker = shouldRunInlineWorker(config)
    ? startInlineWorker({ mailer, logger, storage })
    : undefined;

  const stopCleanup = shouldStartStorageCleanup(config, storage instanceof CloudinaryStorageAdapter)
    ? startStorageCleanupSchedule(storage, logger)
    : undefined;
  void recordService('server', null);

  const server = app.listen(config.PORT, () => {
    logger.info(
      { port: config.PORT, env: config.NODE_ENV, aiProviders: llmProviders.map((p) => p.name) },
      'Kalvi Vaayil API listening',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    stopInlineWorker?.();
    stopCleanup?.();
    server.closeIdleConnections();
    server.close(async () => {
      await disconnectMongo();
      logger.info('HTTP server and MongoDB closed');
      process.exit(0);
    });
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error(
      { err: reason instanceof Error ? reason.message : String(reason) },
      'Unhandled promise rejection',
    );
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
