import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisabledBhashiniAdapter, UlcaBhashiniAdapter } from '../src/adapters/bhashiniAdapter.js';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { AuthService } from '../src/modules/auth/service.js';
import type { BhashiniPort } from '../src/ports/bhashini.js';

let mongod: MongoMemoryServer;
const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

function makeApp(kv: MemoryKeyValueAdapter, bhashini: BhashiniPort) {
  const storage = new MemoryStorageAdapter();
  const authService = new AuthService(config, new MemoryMailerAdapter(), storage);
  return createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue: kv,
    storage,
    bhashini,
  });
}

async function registerUser(app: ReturnType<typeof createApp>, email: string) {
  const res = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Str0ngPassword!23',
    name: 'Learner',
  });
  return res.body.tokens.accessToken as string;
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_language_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
});

describe('Bhashini live discovery & /api/v1/language routes', () => {
  it('reports disabled status and returns 503 when unconfigured', async () => {
    const app = makeApp(new MemoryKeyValueAdapter(), new DisabledBhashiniAdapter());
    const token = await registerUser(app, 'disabled@kv.edu');

    const status = await request(app)
      .get('/api/v1/language/status')
      .set('Authorization', `Bearer ${token}`);
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ enabled: false, translation: false, tts: false, asr: false });

    const tr = await request(app)
      .post('/api/v1/language/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Hello', sourceLang: 'en', targetLang: 'ta' });
    expect(tr.status).toBe(503);
    expect(tr.body.code).toBe('LANGUAGE_SERVICE_DISABLED');
  });

  it('runs 3-step live discovery, sends raw auth header (no Bearer), caches config, and fails over', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
    const fakeFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url: urlStr, headers, body });

      // Step 1: Pipeline Search (no pipelineRequestConfig.pipelineId)
      if (urlStr.includes('getModelsPipeline') && !body.pipelineRequestConfig) {
        return new Response(
          JSON.stringify({ pipelineSearchResponse: [{ pipelineId: 'live-pipe-1' }] }),
          { status: 200 },
        );
      }

      // Step 2: Pipeline Config for discovered pipelineId
      if (
        urlStr.includes('getModelsPipeline') &&
        body.pipelineRequestConfig?.pipelineId === 'live-pipe-1'
      ) {
        return new Response(
          JSON.stringify({
            pipelineInferenceAPIEndPoint: {
              callbackUrl: 'https://dhruva.example.test/services/inference/pipeline',
              inferenceApiKey: { name: 'Authorization', value: 'raw-dhruva-key-123' },
            },
            pipelineResponseConfig: [
              {
                taskType: 'translation',
                config: [{ serviceId: 'svc-failing' }, { serviceId: 'svc-healthy' }],
              },
            ],
          }),
          { status: 200 },
        );
      }

      // Step 3: Dhruva compute — fail first service, succeed on second
      const serviceId = body.pipelineTasks?.[0]?.config?.serviceId;
      if (serviceId === 'svc-failing') {
        return new Response('model unavailable', { status: 503 });
      }
      if (serviceId === 'svc-healthy') {
        return new Response(
          JSON.stringify({
            pipelineResponse: [{ taskType: 'translation', output: [{ target: 'வணக்கம்' }] }],
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    });

    const kv = new MemoryKeyValueAdapter();
    const adapter = new UlcaBhashiniAdapter({
      userId: 'u-test',
      apiKey: 'k-test',
      keyValue: kv,
      fetchImpl: fakeFetch as typeof fetch,
    });
    const app = makeApp(kv, adapter);
    const token = await registerUser(app, 'live@kv.edu');

    // First call: search + config + svc-failing (503) + svc-healthy (200)
    const res1 = await request(app)
      .post('/api/v1/language/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Hello', sourceLang: 'en', targetLang: 'ta' });
    expect(res1.status).toBe(200);
    expect(res1.body.translatedText).toBe('வணக்கம்');
    expect(res1.body.serviceId).toBe('svc-healthy');
    expect(res1.body.failedOver).toBe(true);
    expect(res1.headers['x-ratelimit-limit']).toBe('30');

    // Verify raw Authorization header on Dhruva compute (NO "Bearer " prefix)
    const computeCalls = calls.filter((c) => c.url.includes('dhruva.example.test'));
    expect(computeCalls.length).toBeGreaterThanOrEqual(2);
    expect(computeCalls[0]!.headers.Authorization).toBe('raw-dhruva-key-123');
    expect(computeCalls[0]!.headers.Authorization).not.toMatch(/^Bearer /i);

    // Status exposes active services but never keys/userID
    const status = await request(app)
      .get('/api/v1/language/status')
      .set('Authorization', `Bearer ${token}`);
    expect(status.status).toBe(200);
    expect(status.body.enabled).toBe(true);
    expect(status.body.activeServices?.translation).toEqual(['svc-failing', 'svc-healthy']);
    expect(JSON.stringify(status.body)).not.toContain('u-test');
    expect(JSON.stringify(status.body)).not.toContain('k-test');
    expect(JSON.stringify(status.body)).not.toContain('raw-dhruva-key-123');

    // Second call uses cached ULCA discovery (no extra getModelsPipeline calls)
    const ulcaCountBefore = calls.filter((c) => c.url.includes('getModelsPipeline')).length;
    const res2 = await request(app)
      .post('/api/v1/language/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Welcome', sourceLang: 'en', targetLang: 'ta' });
    expect(res2.status).toBe(200);
    const ulcaCountAfter = calls.filter((c) => c.url.includes('getModelsPipeline')).length;
    expect(ulcaCountAfter).toBe(ulcaCountBefore);
  });

  it('enforces validation caps and accepts >100kb ASR payloads via scoped 1mb parser', async () => {
    const fakeBhashini: BhashiniPort = {
      isEnabled: () => true,
      getStatus: async () => ({ enabled: true, translation: true, tts: true, asr: true }),
      translate: async (r) => ({
        translatedText: r.text,
        sourceLang: r.sourceLang,
        targetLang: r.targetLang,
        serviceId: 'fake',
        failedOver: false,
      }),
      tts: async (r) => ({
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        lang: r.lang,
        serviceId: 'fake',
        failedOver: false,
      }),
      asr: async (r) => ({
        transcript: 'வணக்கம் உலகம்',
        lang: r.lang,
        serviceId: 'fake',
        failedOver: false,
      }),
    };
    const app = makeApp(new MemoryKeyValueAdapter(), fakeBhashini);
    const token = await registerUser(app, 'caps@kv.edu');

    const tooLongTr = await request(app)
      .post('/api/v1/language/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'a'.repeat(2001), sourceLang: 'en', targetLang: 'ta' });
    expect(tooLongTr.status).toBe(400);

    const tooLongTts = await request(app)
      .post('/api/v1/language/tts')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'a'.repeat(1001), lang: 'en' });
    expect(tooLongTts.status).toBe(400);

    // 200 KB base64 payload passes scoped 1 MB JSON parser on /asr
    const bigAudio = 'A'.repeat(200_000);
    const asrRes = await request(app)
      .post('/api/v1/language/asr')
      .set('Authorization', `Bearer ${token}`)
      .send({ audioBase64: bigAudio, lang: 'ta', audioFormat: 'wav', samplingRate: 16000 });
    expect(asrRes.status).toBe(200);
    expect(asrRes.body.transcript).toBe('வணக்கம் உலகம்');
    expect(asrRes.headers['x-ratelimit-limit']).toBe('15');
  });
});
