import { describe, expect, it } from 'vitest';
import { HealthResponseSchema, ProblemDetailsSchema, ReadyResponseSchema } from '../src/index.js';
import { buildOpenApiDocument } from '../src/openapi.js';

describe('contracts', () => {
  it('validates HealthResponseSchema', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      service: 'kalvi-api',
      timestamp: new Date().toISOString(),
    });
    expect(parsed.status).toBe('ok');
  });

  it('validates ReadyResponseSchema', () => {
    const parsed = ReadyResponseSchema.parse({
      status: 'ready',
      checks: { mongo: 'up', keyValue: 'up' },
      timestamp: new Date().toISOString(),
    });
    expect(parsed.checks.mongo).toBe('up');
  });

  it('validates ProblemDetailsSchema', () => {
    const parsed = ProblemDetailsSchema.parse({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(parsed.status).toBe(404);
  });

  it('generates OpenAPI 3.1 document', () => {
    const doc = buildOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths?.['/healthz']).toBeDefined();
    expect(doc.paths?.['/readyz']).toBeDefined();
  });
});
