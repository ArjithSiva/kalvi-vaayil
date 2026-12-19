import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';

const testConfig = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
const testLogger = createLogger('silent');

describe('API system endpoints', () => {
  it('GET /healthz returns ok', async () => {
    const app = createApp({
      config: testConfig,
      logger: testLogger,
      checkMongo: async () => true,
      checkKeyValue: async () => true,
    });
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('kalvi-api');
  });

  it('GET /readyz returns 200 when dependencies are up', async () => {
    const app = createApp({
      config: testConfig,
      logger: testLogger,
      checkMongo: async () => true,
      checkKeyValue: async () => true,
    });
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
    expect(res.body.checks).toEqual({ mongo: 'up', keyValue: 'up' });
  });

  it('GET /readyz returns 503 when Mongo is down', async () => {
    const app = createApp({
      config: testConfig,
      logger: testLogger,
      checkMongo: async () => false,
      checkKeyValue: async () => true,
    });
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.checks).toEqual({ mongo: 'down', keyValue: 'up' });
  });

  it('GET /docs returns OpenAPI 3.1 JSON', async () => {
    const app = createApp({
      config: testConfig,
      logger: testLogger,
      checkMongo: async () => true,
      checkKeyValue: async () => true,
    });
    const res = await request(app).get('/docs');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
  });

  it('returns RFC 9457 problem+json for unknown routes', async () => {
    const app = createApp({
      config: testConfig,
      logger: testLogger,
      checkMongo: async () => true,
      checkKeyValue: async () => true,
    });
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('rejects default secrets in production mode', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });
});
