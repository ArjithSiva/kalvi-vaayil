import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CloudinaryStorageAdapter } from '../src/adapters/cloudinaryStorage.js';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryPubSubAdapter } from '../src/adapters/memoryPubSub.js';
import { MongoJobQueueAdapter } from '../src/adapters/mongoJobQueue.js';
import { createRateLimiter } from '../src/common/rateLimit.js';
import { can } from '../src/modules/policies/rbac.js';
import { enqueueOutboxEvent, relayOutboxBatch } from '../src/platform/outbox.js';
import { tryAcquireLease } from '../src/platform/schedulerLease.js';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_platform_test' });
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

describe('Platform ports, adapters, outbox, lease, and RBAC', () => {
  it('signs Cloudinary direct upload tickets', async () => {
    const adapter = new CloudinaryStorageAdapter({
      cloudName: 'demo-cloud',
      apiKey: '123456',
      apiSecret: 'super-secret',
    });
    const ticket = await adapter.createSignedUpload({ folder: 'resources', resourceType: 'raw' });
    expect(ticket.uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo-cloud/raw/upload');
    expect(ticket.fields.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(adapter.getPublicUrl(ticket.publicId)).toContain('res.cloudinary.com/demo-cloud');
  });

  it('publishes and unsubscribes on MemoryPubSubAdapter', async () => {
    const pubsub = new MemoryPubSubAdapter();
    const received: string[] = [];
    const unsub = pubsub.subscribe('workshop:1', (msg) => received.push(msg));
    await pubsub.publish('workshop:1', 'hello');
    unsub();
    await pubsub.publish('workshop:1', 'ignored');
    expect(received).toEqual(['hello']);
  });

  it('relays outbox events into MongoJobQueue and completes job', async () => {
    const queue = new MongoJobQueueAdapter();
    await enqueueOutboxEvent('notification.send', { userId: 'u1' });
    const count = await relayOutboxBatch(queue);
    expect(count).toBe(1);

    const job = await queue.claimNext('worker-1');
    expect(job).not.toBeNull();
    expect(job?.type).toBe('notification.send');
    await queue.complete(job!.id);

    const empty = await queue.claimNext('worker-1');
    expect(empty).toBeNull();
  });

  it('grants scheduler lease to only one instance at a time', async () => {
    const now = new Date();
    const first = await tryAcquireLease('presence.tick', 'instance-a', 30_000, now);
    const second = await tryAcquireLease('presence.tick', 'instance-b', 30_000, now);
    expect(first).toBe(true);
    expect(second).toBe(false);

    // Same owner can renew
    const renew = await tryAcquireLease('presence.tick', 'instance-a', 30_000, now);
    expect(renew).toBe(true);
  });

  it('enforces RBAC policy matrix', () => {
    expect(
      can({ userId: '1', orgId: 'o', role: 'participant', sessionId: 's' }, 'admin:access'),
    ).toBe(false);
    expect(
      can({ userId: '1', orgId: 'o', role: 'organizer', sessionId: 's' }, 'workshop:create'),
    ).toBe(true);
    expect(
      can({ userId: '1', orgId: 'o', role: 'admin', sessionId: 's' }, 'organizer:manage'),
    ).toBe(true);
  });

  it('rate limits requests via KeyValuePort', async () => {
    const kv = new MemoryKeyValueAdapter();
    const limiter = createRateLimiter(kv, { keyPrefix: 'test', maxRequests: 2, windowSeconds: 60 });

    const callOnce = () =>
      new Promise<unknown>((resolve) => {
        const req = { ip: '1.2.3.4' } as never;
        const res = { setHeader: () => undefined } as never;
        limiter(req, res, (err?: unknown) => resolve(err ?? null));
      });

    expect(await callOnce()).toBeNull();
    expect(await callOnce()).toBeNull();
    const third = (await callOnce()) as { status?: number };
    expect(third?.status).toBe(429);
  });
});
