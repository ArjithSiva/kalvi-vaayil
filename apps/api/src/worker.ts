import crypto from 'node:crypto';
import { CloudinaryStorageAdapter } from './adapters/cloudinaryStorage.js';
import { HttpMailerAdapter } from './adapters/httpMailer.js';
import { MemoryMailerAdapter } from './adapters/memoryMailer.js';
import { MongoJobQueueAdapter } from './adapters/mongoJobQueue.js';
import { loadConfig } from './config/env.js';
import { connectMongo, disconnectMongo } from './db/mongo.js';
import { createLogger, type Logger } from './lib/logger.js';
import { relayOutboxBatch } from './platform/outbox.js';
import { extractResourceText } from './modules/resources/extractText.js';
import type { JobRecord } from './ports/jobQueue.js';
import type { StoragePort } from './ports/storage.js';
import type { MailerPort } from './ports/mailer.js';

export interface WorkerDeps {
  mailer: MailerPort;
  logger: Logger;
  /** Needed to read uploaded documents for the workshop AI chat. */
  storage?: StoragePort;
}

export async function processJob(job: JobRecord, deps: WorkerDeps): Promise<void> {
  const { mailer, logger } = deps;

  switch (job.type) {
    case 'certificate.render': {
      // Certificate PDFs are rendered on demand by GET /certificates/:id/pdf, so there is nothing
      // to pre-generate. The event is acknowledged so it can be used for future notifications.
      logger.info({ jobId: job.id, type: job.type }, 'Acknowledged certificate.render');
      return;
    }

    case 'email.send': {
      const to = typeof job.payload.to === 'string' ? job.payload.to : '';
      const subject = typeof job.payload.subject === 'string' ? job.payload.subject : '';
      const text = typeof job.payload.text === 'string' ? job.payload.text : '';
      if (!to || !subject) return;
      await mailer.send({
        to,
        subject,
        text,
        html: typeof job.payload.html === 'string' ? job.payload.html : undefined,
      });
      logger.info({ jobId: job.id, to }, 'Processed email.send');
      return;
    }

    case 'resource.extract_text': {
      const resourceId = String(job.payload.resourceId ?? '');
      if (deps.storage && resourceId) {
        const chars = await extractResourceText(resourceId, deps.storage);
        logger.info({ jobId: job.id, resourceId, chars }, 'Extracted document text');
      }
      return;
    }

    case 'registration.confirmed':
    case 'waitlist.promoted':
    case 'announcement.posted': {
      logger.info({ jobId: job.id, type: job.type }, 'Processed background domain event');
      return;
    }

    default: {
      logger.warn({ jobId: job.id, type: job.type }, 'Unknown job type — acknowledging');
    }
  }
}

export async function runWorkerTick(
  queue: MongoJobQueueAdapter,
  workerId: string,
  deps: WorkerDeps,
  maxJobs = 20,
): Promise<{ relayed: number; processed: number }> {
  const relayed = await relayOutboxBatch(queue, 50);
  let processed = 0;

  while (processed < maxJobs) {
    const job = await queue.claimNext(workerId);
    if (!job) break;
    try {
      await processJob(job, deps);
      await queue.complete(job.id);
      processed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      deps.logger.error({ jobId: job.id, type: job.type, err: msg }, 'Job failed');
      await queue.fail(job.id, msg);
    }
  }

  return { relayed, processed };
}

/**
 * Runs the outbox relay + job processor inside another process (the API) on a self-scheduling loop.
 * Safe with several instances because jobs are leased via the Mongo job queue.
 */
export function startInlineWorker(deps: WorkerDeps, intervalMs = 5000): () => void {
  const queue = new MongoJobQueueAdapter();
  const workerId = `inline-${crypto.randomUUID().slice(0, 8)}`;
  let running = true;
  let timer: NodeJS.Timeout | undefined;

  const loop = async () => {
    try {
      await runWorkerTick(queue, workerId, deps);
    } catch (err) {
      deps.logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Inline worker tick error',
      );
    }
    if (running) {
      timer = setTimeout(() => void loop(), intervalMs);
      timer.unref();
    }
  };
  timer = setTimeout(() => void loop(), 1000);
  timer.unref();
  deps.logger.info({ workerId }, 'Inline background worker started');

  return () => {
    running = false;
    if (timer) clearTimeout(timer);
  };
}

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;

  const mailer =
    config.MAIL_PROVIDER && config.MAIL_API_KEY && config.MAIL_FROM
      ? new HttpMailerAdapter({
          provider: config.MAIL_PROVIDER,
          apiKey: config.MAIL_API_KEY,
          from: config.MAIL_FROM,
        })
      : new MemoryMailerAdapter();

  const storage =
    config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY && config.CLOUDINARY_API_SECRET
      ? new CloudinaryStorageAdapter({
          cloudName: config.CLOUDINARY_CLOUD_NAME,
          apiKey: config.CLOUDINARY_API_KEY,
          apiSecret: config.CLOUDINARY_API_SECRET,
        })
      : undefined;

  await connectMongo(config, logger);
  const queue = new MongoJobQueueAdapter();

  let running = true;
  const stop = () => {
    logger.info({ workerId }, 'Worker shutdown requested');
    running = false;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  logger.info({ workerId }, 'Kalvi Vaayil background worker started');

  while (running) {
    try {
      await runWorkerTick(queue, workerId, { mailer, logger, storage });
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Worker tick error');
    }
    if (running) {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  await disconnectMongo();
  logger.info({ workerId }, 'Worker stopped cleanly');
}

const isMain = process.argv[1]?.endsWith('worker.js') || process.argv[1]?.endsWith('worker.ts');
if (isMain) {
  main().catch((err) => {
    console.error('Fatal worker error:', err);
    process.exit(1);
  });
}
