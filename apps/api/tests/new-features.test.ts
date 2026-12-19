import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { MongoJobQueueAdapter } from '../src/adapters/mongoJobQueue.js';
import { UpstashKeyValueAdapter } from '../src/adapters/upstashKeyValue.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import {
  checkTutorEducationGate,
  checkWorkshopRelevanceGate,
  scrubModelOutput,
} from '../src/modules/ai/guardrails.js';
import { AuthService } from '../src/modules/auth/service.js';
import { CertificateEventModel, CertificateModel } from '../src/modules/certificates/schema.js';
import { enqueueOutboxEvent } from '../src/platform/outbox.js';
import { runWorkerTick } from '../src/worker.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('AI Guardrails Eval Suite (64 bilingual prompts)', () => {
  const evalPath = join(__dirname, 'ai', 'guardrails.eval.json');
  const dataset = JSON.parse(readFileSync(evalPath, 'utf8')) as {
    tutor: Array<{ id: string; prompt: string; allowed: boolean; reason?: string }>;
    workshop: {
      title: string;
      topics: string[];
      extractedText: string;
      cases: Array<{ id: string; prompt: string; allowed: boolean; reason?: string }>;
    };
  };

  it('passes all 48 tutor gate prompts', () => {
    for (const c of dataset.tutor) {
      const res = checkTutorEducationGate(c.prompt);
      expect(res.allowed, `tutor case ${c.id}: ${c.prompt}`).toBe(c.allowed);
      if (c.reason) expect(res.reason, `tutor case ${c.id}`).toBe(c.reason);
    }
  });

  it('passes all 16 workshop relevance gate prompts', () => {
    const w = dataset.workshop;
    for (const c of w.cases) {
      const res = checkWorkshopRelevanceGate(c.prompt, w.title, w.topics, w.extractedText);
      expect(res.allowed, `workshop case ${c.id}: ${c.prompt}`).toBe(c.allowed);
      if (c.reason) expect(res.reason, `workshop case ${c.id}`).toBe(c.reason);
    }
  });

  it('strips <think> reasoning tags cleanly', () => {
    const out = scrubModelOutput(
      '<think>internal chain of thought</think>\nFinal bilingual answer.',
    );
    expect(out).toBe('Final bilingual answer.');
  });
});

describe('UpstashKeyValueAdapter', () => {
  it('executes GET, SET with EX, DEL, and PING via REST fetch', async () => {
    const calls: unknown[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as unknown[];
      calls.push(body);
      const cmd = String(body[0]);
      const result = cmd === 'PING' ? 'PONG' : cmd === 'GET' ? 'cached-val' : 'OK';
      return new Response(JSON.stringify({ result }), { status: 200 });
    });

    try {
      const kv = new UpstashKeyValueAdapter({
        restUrl: 'https://example.upstash.io/',
        restToken: 'test-token',
      });
      await kv.set('k1', 'cached-val', 60);
      expect(await kv.get('k1')).toBe('cached-val');
      await kv.del('k1');
      expect(await kv.ping()).toBe(true);
      expect(calls).toEqual([
        ['SET', 'k1', 'cached-val', 'EX', 60],
        ['GET', 'k1'],
        ['DEL', 'k1'],
        ['PING'],
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Background Worker & Public Portfolio API', () => {
  let mongod: MongoMemoryServer | undefined;
  let app: ReturnType<typeof createApp>;
  let authService: AuthService;
  let mailer: MemoryMailerAdapter;
  const logger = createLogger('silent');
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    mailer = new MemoryMailerAdapter();
    authService = new AuthService(config, mailer, new MemoryStorageAdapter());
    app = createApp({
      config,
      logger,
      checkMongo: async () => true,
      checkKeyValue: async () => true,
      authService,
      keyValue: new MemoryKeyValueAdapter(),
      storage: new MemoryStorageAdapter(),
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('drains outbox into job queue, handles email.send and certificate.render', async () => {
    const cert = await CertificateModel.create({
      orgId: new mongoose.Types.ObjectId(),
      workshopId: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(),
      certificateNumber: 'KV-2026-000999',
      verificationId: 'verify-worker-test-1',
      status: 'issued',
      attendancePercent: 100,
    });

    await enqueueOutboxEvent('email.send', {
      to: 'learner@example.com',
      subject: 'Welcome to Kalvi Vaayil',
      text: 'Hello learner',
    });
    await enqueueOutboxEvent('certificate.render', {
      certificateId: cert._id.toString(),
      certificateNumber: cert.certificateNumber,
    });

    const queue = new MongoJobQueueAdapter();
    const res = await runWorkerTick(queue, 'test-worker-1', { mailer, logger });
    expect(res.relayed).toBe(2);
    expect(res.processed).toBe(2);

    // PDFs are rendered on demand, so the worker must not invent a stored artifact reference
    const updated = await CertificateModel.findById(cert._id);
    expect(updated?.pdfPublicId ?? null).toBeNull();

    const events = await CertificateEventModel.find({ certificateId: cert._id });
    expect(events.length).toBe(0);
    expect(mailer.sent.length).toBeGreaterThanOrEqual(1);
  });

  it('returns public portfolio without sensitive fields and 404 for unknown username', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Portfolio Learner',
      email: 'portfolio@example.com',
      password: 'Password123!',
      language: 'ta',
    });
    expect(reg.status).toBe(201);
    const username = reg.body.user.username as string;

    // Portfolios are private until the learner opts in
    const hidden = await request(app).get(`/api/v1/users/p/${encodeURIComponent(username)}`);
    expect(hidden.status).toBe(404);
    const optIn = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${reg.body.tokens.accessToken}`)
      .send({ portfolioPublic: true });
    expect(optIn.status).toBe(200);

    const ok = await request(app).get(`/api/v1/users/p/${encodeURIComponent(username)}`);
    expect(ok.status).toBe(200);
    expect(ok.body.profile.name).toBe('Portfolio Learner');
    expect(ok.body.profile.email).toBeUndefined();
    expect(ok.body.profile.passwordHash).toBeUndefined();
    expect(ok.body.stats.certificatesCount).toBe(0);

    const missing = await request(app).get('/api/v1/users/p/nonexistent-user-xyz');
    expect(missing.status).toBe(404);
  });
});
