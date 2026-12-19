import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import {
  PresenceChallengeModel,
  PresenceCheckModel,
  computeMissedChallenges,
  signRotatingQrToken,
  verifyRotatingQrToken,
} from '../src/modules/attendance/schema.js';
import { AuthService } from '../src/modules/auth/service.js';
import { UserModel } from '../src/modules/users/schema.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_domain_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
  const authService = new AuthService(
    config,
    new MemoryMailerAdapter(),
    new MemoryStorageAdapter(),
  );
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue: new MemoryKeyValueAdapter(),
  });
});

describe('Attendance, Presence, and Admin governance', () => {
  it('signs and verifies 30-second rotating QR tokens and rejects expired ones', () => {
    const now = 1_700_000_000_000;
    const { token } = signRotatingQrToken('sess-1', config.JWT_ACCESS_SECRET, now);
    expect(verifyRotatingQrToken(token, config.JWT_ACCESS_SECRET, now)).toEqual({
      sessionId: 'sess-1',
    });
    expect(verifyRotatingQrToken(token, config.JWT_ACCESS_SECRET, now + 90_000)).toBeNull();
    expect(verifyRotatingQrToken(`${token}x`, config.JWT_ACCESS_SECRET, now)).toBeNull();
  });

  it('computes missed challenges using PresenceChallenge count (fixes v1 bug)', async () => {
    const sessionId = new mongoose.Types.ObjectId();
    const workshopId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const now = new Date();

    const c1 = await PresenceChallengeModel.create({
      sessionId,
      workshopId,
      windowStart: now,
      windowEnd: new Date(now.getTime() + 120_000),
      trigger: 'manual',
    });
    await PresenceChallengeModel.create({
      sessionId,
      workshopId,
      windowStart: now,
      windowEnd: new Date(now.getTime() + 120_000),
      trigger: 'manual',
    });
    await PresenceCheckModel.create({
      sessionId,
      userId,
      challengeId: c1._id,
      confirmedAt: now,
    });

    const missed = await computeMissedChallenges(sessionId.toString(), userId.toString());
    expect(missed).toBe(1);
  });

  it('allows admin to approve organizer request and update AI settings with audit log', async () => {
    const adminReg = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@kv.edu',
      password: 'Str0ngPassword!23',
      name: 'Admin',
    });
    await UserModel.findByIdAndUpdate(adminReg.body.user.id, { $set: { role: 'admin' } });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@kv.edu',
      password: 'Str0ngPassword!23',
    });
    const adminToken = adminLogin.body.tokens.accessToken as string;

    const orgReg = await request(app).post('/api/v1/auth/register').send({
      email: 'applicant@kv.edu',
      password: 'Str0ngPassword!23',
      name: 'Applicant',
      requestOrganizer: true,
    });

    const approve = await request(app)
      .post(`/api/v1/admin/organizer-requests/${orgReg.body.user.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved', canHostPhysicalEvents: true });
    expect(approve.status).toBe(200);
    expect(approve.body.role).toBe('organizer');

    const settings = await request(app)
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ aiPrimaryProvider: 'gemini', aiDailyPerUserLimit: 60 });
    expect(settings.status).toBe(200);
    expect(settings.body.aiPrimaryProvider).toBe('gemini');
    expect(settings.body.aiDailyPerUserLimit).toBe(60);

    const audit = await request(app)
      .get('/api/v1/admin/audit')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    expect(audit.body.items.length).toBeGreaterThanOrEqual(2);
  });
});
