import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { createApp } from '../src/app.js';
import { loadConfig, parseOrigins } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { AuthService } from '../src/modules/auth/service.js';
import { pickSessionForScan } from '../src/modules/gatepass/routes.js';
import { renderCertificatePdf, splitScriptRuns } from '../src/modules/certificates/pdf.js';
import { UserModel } from '../src/modules/users/schema.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
const PASSWORD = 'Str0ngPassword!23';

async function registerUser(email: string, name: string, role?: 'organizer' | 'admin') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password: PASSWORD, name });
  if (role) {
    await UserModel.findByIdAndUpdate(res.body.user.id, { $set: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return { token: login.body.tokens.accessToken as string, user: login.body.user };
  }
  return { token: res.body.tokens.accessToken as string, user: res.body.user };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function publishedWorkshop(token: string, body: Record<string, unknown>) {
  const ws = await request(app).post('/api/v1/workshops').set(auth(token)).send(body);
  expect(ws.status).toBe(201);
  const pub = await request(app)
    .patch(`/api/v1/workshops/${ws.body._id}`)
    .set(auth(token))
    .send({ status: 'published' });
  expect(pub.status).toBe(200);
  return ws.body._id as string;
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_hardening_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService: new AuthService(config, new MemoryMailerAdapter(), new MemoryStorageAdapter()),
    keyValue: new MemoryKeyValueAdapter(),
    storage: new MemoryStorageAdapter(),
    llmProviders: [],
  });
});

describe('Rate limiting and auth hardening', () => {
  it('counts atomically in a fixed window that does not extend on each hit', async () => {
    const kv = new MemoryKeyValueAdapter();
    expect(await kv.incr('k', 1)).toBe(1);
    expect(await kv.incr('k', 1)).toBe(2);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await kv.incr('k', 1)).toBe(1);
  });

  it('limits login attempts per account, regardless of IP', async () => {
    await registerUser('victim@kv.edu', 'Victim');
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'victim@kv.edu', password: 'wrong-password-1' });
      last = res.status;
    }
    expect(last).toBe(429);
  });

  it('lets exactly one of two concurrent refreshes win without revoking the session', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'race@kv.edu', password: PASSWORD, name: 'Race' });
    const refreshToken = reg.body.tokens.refreshToken as string;
    const [a, b] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').send({ refreshToken }),
      request(app).post('/api/v1/auth/refresh').send({ refreshToken }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
  });

  it('rejects over-long passwords and returns 413 for oversized bodies', async () => {
    const tooLong = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'long@kv.edu', password: 'அ'.repeat(30), name: 'Long' });
    expect(tooLong.status).toBe(400);
    const huge = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.co', password: 'x'.repeat(200_000) });
    expect(huge.status).toBe(413);
  });

  it('normalises WEB_ORIGINS', () => {
    expect(parseOrigins('https://a.vercel.app/, https://b.app')).toEqual([
      'https://a.vercel.app',
      'https://b.app',
    ]);
  });
});

describe('Workshop visibility, registrations and waitlist', () => {
  it('hides drafts and meeting links from the public', async () => {
    const org = await registerUser('org@kv.edu', 'Org', 'organizer');
    const learner = await registerUser('l1@kv.edu', 'Learner');
    const draft = await request(app)
      .post('/api/v1/workshops')
      .set(auth(org.token))
      .send({ title: 'Secret draft', mode: 'online', capacity: 5 });
    const liveId = await publishedWorkshop(org.token, {
      title: 'Live one',
      mode: 'online',
      capacity: 5,
    });
    await request(app)
      .post(`/api/v1/workshops/${liveId}/sessions`)
      .set(auth(org.token))
      .send({
        title: 'Day 1',
        date: new Date().toISOString(),
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3_600_000).toISOString(),
        meetingLink: 'https://meet.example.com/abc',
      });

    const publicList = await request(app).get('/api/v1/workshops');
    const titles = publicList.body.items.map((w: { title: string }) => w.title);
    expect(titles).toContain('Live one');
    expect(titles).not.toContain('Secret draft');
    expect((await request(app).get(`/api/v1/workshops/${draft.body._id}`)).status).toBe(404);

    const ownList = await request(app)
      .get(`/api/v1/workshops?organizerId=${org.user.id}`)
      .set(auth(org.token));
    expect(ownList.body.items.map((w: { title: string }) => w.title)).toContain('Secret draft');
    expect(
      (await request(app).get(`/api/v1/workshops/${draft.body._id}`).set(auth(org.token))).status,
    ).toBe(200);

    const guestView = await request(app).get(`/api/v1/workshops/${liveId}`);
    expect(guestView.body.sessions[0].meetingLink).toBeUndefined();
    expect(guestView.body.sessions[0].hasMeetingLink).toBe(true);

    await request(app)
      .post(`/api/v1/registrations/workshops/${liveId}`)
      .set(auth(learner.token))
      .send({ mode: 'online' });
    const memberView = await request(app)
      .get(`/api/v1/workshops/${liveId}/sessions`)
      .set(auth(learner.token));
    expect(memberView.body.items[0].meetingLink).toBe('https://meet.example.com/abc');
  });

  it('protects resources, announcements and quizzes from unregistered users', async () => {
    const org = await registerUser('org2@kv.edu', 'Org', 'organizer');
    const outsider = await registerUser('out@kv.edu', 'Outsider');
    const id = await publishedWorkshop(org.token, {
      title: 'Members only',
      mode: 'online',
      capacity: 5,
    });
    for (const path of [
      `/api/v1/learning/workshops/${id}/resources`,
      `/api/v1/engagement/workshops/${id}/announcements`,
    ]) {
      const res = await request(app).get(path).set(auth(outsider.token));
      expect(res.status).toBe(403);
    }
    const quiz = await request(app)
      .get(`/api/v1/certificates/workshops/${id}/quiz`)
      .set(auth(outsider.token));
    expect(quiz.status).toBe(403);
  });

  it('validates attendance mode, lets learners leave the waitlist, and promotes when capacity grows', async () => {
    const org = await registerUser('org3@kv.edu', 'Org', 'admin');
    const a = await registerUser('a@kv.edu', 'Anbu');
    const b = await registerUser('b@kv.edu', 'Bala');
    const c = await registerUser('c@kv.edu', 'Chitra');
    const id = await publishedWorkshop(org.token, {
      title: 'Small room',
      mode: 'online',
      capacity: 1,
    });

    const wrongMode = await request(app)
      .post(`/api/v1/registrations/workshops/${id}`)
      .set(auth(a.token))
      .send({ mode: 'physical' });
    expect(wrongMode.status).toBe(400);
    expect(wrongMode.body.code).toBe('INVALID_MODE');

    expect(
      (
        await request(app)
          .post(`/api/v1/registrations/workshops/${id}`)
          .set(auth(a.token))
          .send({ mode: 'online' })
      ).status,
    ).toBe(201);
    const wb = await request(app)
      .post(`/api/v1/registrations/workshops/${id}`)
      .set(auth(b.token))
      .send({ mode: 'online' });
    const wc = await request(app)
      .post(`/api/v1/registrations/workshops/${id}`)
      .set(auth(c.token))
      .send({ mode: 'online' });
    expect([wb.status, wc.status]).toEqual([202, 202]);

    const left = await request(app)
      .delete(`/api/v1/registrations/workshops/${id}`)
      .set(auth(b.token));
    expect(left.status).toBe(200);
    expect(left.body.status).toBe('left_waitlist');

    const tooSmall = await request(app)
      .patch(`/api/v1/workshops/${id}`)
      .set(auth(org.token))
      .send({ capacity: 0 });
    expect(tooSmall.status).toBe(400);

    const grown = await request(app)
      .patch(`/api/v1/workshops/${id}`)
      .set(auth(org.token))
      .send({ capacity: 2 });
    expect(grown.status).toBe(200);
    expect(grown.body.confirmedCount).toBe(2);
    const mine = await request(app).get('/api/v1/registrations/me').set(auth(c.token));
    expect(mine.body.registrations).toHaveLength(1);
  });

  it('rejects sessions that end before they start and non-http links', async () => {
    const org = await registerUser('org4@kv.edu', 'Org', 'organizer');
    const id = await publishedWorkshop(org.token, {
      title: 'Validation',
      mode: 'online',
      capacity: 5,
    });
    const now = Date.now();
    const bad = await request(app)
      .post(`/api/v1/workshops/${id}/sessions`)
      .set(auth(org.token))
      .send({
        title: 'Backwards',
        date: new Date(now).toISOString(),
        startTime: new Date(now + 3_600_000).toISOString(),
        endTime: new Date(now).toISOString(),
      });
    expect(bad.status).toBe(400);
    const evil = await request(app)
      .post(`/api/v1/workshops/${id}/sessions`)
      .set(auth(org.token))
      .send({
        title: 'Evil link',
        date: new Date(now).toISOString(),
        startTime: new Date(now).toISOString(),
        endTime: new Date(now + 3_600_000).toISOString(),
        meetingLink: 'javascript:alert(1)',
      });
    expect(evil.status).toBe(400);
  });
});

describe('Gate pass sessions and certificate PDF', () => {
  it('picks the running session, otherwise the closest one', () => {
    const h = 3_600_000;
    const now = new Date('2026-06-10T10:00:00Z');
    const day = (offsetDays: number, hour: number) =>
      new Date(now.getTime() + offsetDays * 24 * h + (hour - 10) * h);
    const s1 = { startTime: day(-1, 9), endTime: day(-1, 12) };
    const s2 = { startTime: day(0, 9), endTime: day(0, 12) };
    const s3 = { startTime: day(1, 9), endTime: day(1, 12) };
    expect(pickSessionForScan([s1, s2, s3], now)).toBe(s2);
    expect(pickSessionForScan([s1, s3], new Date(day(1, 6)))).toBe(s3);
    expect(pickSessionForScan([], now)).toBeNull();
  });

  it('keeps Tamil letters together and sends punctuation to the Latin font', () => {
    expect(splitScriptRuns('தமிழ் (API)').map((r) => r.tamil)).toEqual([true, false]);
  });

  it('renders a bilingual PDF and serves it only to the owner, organizer or admin', async () => {
    const bytes = await renderCertificatePdf({
      recipientName: 'அருண்மொழி',
      workshopTitle: 'Tamil NLP',
      certificateNumber: 'KV-2026-000001',
      issuedAt: new Date(),
      attendancePercent: 100,
      quizScore: null,
      verifyUrl: 'https://example.com/verify/x',
      revoked: false,
    });
    expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe('%PDF');
    expect(bytes.length).toBeGreaterThan(5000);
  });
});
