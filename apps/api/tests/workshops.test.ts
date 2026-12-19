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
import { AuthService } from '../src/modules/auth/service.js';
import { UserModel } from '../src/modules/users/schema.js';
import { OrganizerSettingsModel } from '../src/modules/workshops/schema.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

async function registerUser(email: string, name: string, role?: 'organizer' | 'admin') {
  const res = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Str0ngPassword!23',
    name,
  });
  if (role) {
    await UserModel.findByIdAndUpdate(res.body.user.id, { $set: { role } });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Str0ngPassword!23' });
    return { token: login.body.tokens.accessToken as string, user: login.body.user };
  }
  return { token: res.body.tokens.accessToken as string, user: res.body.user };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_workshops_test' });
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

describe('Workshops, Sessions, Registrations & Waitlist', () => {
  it('enforces organizer physical permission and monthly online quota', async () => {
    const org = await registerUser('org@kv.edu', 'Kathir', 'organizer');
    await OrganizerSettingsModel.create({
      orgId: org.user.orgId,
      userId: org.user.id,
      canHostPhysicalEvents: false,
      maxOnlineEventsPerMonth: 1,
    });

    const phys = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Campus Lab', mode: 'physical', capacity: 20 });
    expect(phys.status).toBe(403);
    expect(phys.body.code).toBe('PHYSICAL_NOT_ALLOWED');

    const first = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'API Basics', mode: 'online', capacity: 1 });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Second Online', mode: 'online', capacity: 10 });
    expect(second.status).toBe(429);
    expect(second.body.code).toBe('MONTHLY_ONLINE_LIMIT');
  });

  it('registers atomically up to capacity, waitlists overflow, and promotes preserving mode', async () => {
    const org = await registerUser('host@kv.edu', 'Host', 'organizer');
    const p1 = await registerUser('p1@kv.edu', 'Arun');
    const p2 = await registerUser('p2@kv.edu', 'Bala');

    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Tamil NLP', mode: 'hybrid', capacity: 1 });
    expect(ws.status).toBe(201);
    const workshopId = ws.body._id;

    await request(app)
      .patch(`/api/v1/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ status: 'published' });

    const r1 = await request(app)
      .post(`/api/v1/registrations/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${p1.token}`)
      .send({ mode: 'both' });
    expect(r1.status).toBe(201);
    expect(r1.body.registration.mode).toBe('both');

    const r2 = await request(app)
      .post(`/api/v1/registrations/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${p2.token}`)
      .send({ mode: 'physical' });
    expect(r2.status).toBe(202);
    expect(r2.body.status).toBe('waitlisted');
    expect(r2.body.position).toBe(1);

    const cancel = await request(app)
      .delete(`/api/v1/registrations/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${p1.token}`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.promotedUserId).toBe(p2.user.id);

    const p2Regs = await request(app)
      .get('/api/v1/registrations/me')
      .set('Authorization', `Bearer ${p2.token}`);
    expect(p2Regs.status).toBe(200);
    expect(p2Regs.body.registrations).toHaveLength(1);
    expect(p2Regs.body.registrations[0].mode).toBe('physical');
  });
});
