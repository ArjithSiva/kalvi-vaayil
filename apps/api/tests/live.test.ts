import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AccessToken } from 'livekit-server-sdk';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { AuthService } from '../src/modules/auth/service.js';
import { AttendanceModel } from '../src/modules/attendance/schema.js';
import {
  normalizeRoomServiceUrl,
  SdkLiveKitAdapter,
  type LiveKitPort,
} from '../src/modules/live/adapter.js';
import { LiveIntervalModel, LiveWebhookEventModel } from '../src/modules/live/schema.js';
import {
  buildRoomName,
  mergeIntervalsAndSumSeconds,
  parseRoomName,
  recomputeLiveAttendance,
} from '../src/modules/live/service.js';
import { UserModel } from '../src/modules/users/schema.js';
import { SessionModel, WorkshopModel } from '../src/modules/workshops/schema.js';

const LK_KEY = 'devkey-test-livekit-key';
const LK_SECRET = 'devsecret-test-livekit-secret-minimum-32-chars!!';
const LK_URL = 'wss://test.livekit.cloud';

let mongod: MongoMemoryServer;
let kv: MemoryKeyValueAdapter;
const PASSWORD = 'Str0ngPassword!23';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function makeSignedWebhook(event: Record<string, unknown>) {
  const rawBody = JSON.stringify(event);
  const sha256 = crypto.createHash('sha256').update(rawBody).digest('base64');
  const at = new AccessToken(LK_KEY, LK_SECRET, { identity: 'livekit-webhook' });
  at.sha256 = sha256;
  return { rawBody, getAuth: () => at.toJwt() };
}

function buildApp(envOverrides: Record<string, string> = {}, liveKit?: LiveKitPort) {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    LIVEKIT_URL: LK_URL,
    LIVEKIT_API_KEY: LK_KEY,
    LIVEKIT_API_SECRET: LK_SECRET,
    ...envOverrides,
  });
  const authService = new AuthService(config, new MemoryMailerAdapter());
  const app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue: kv,
    storage: new MemoryStorageAdapter(),
    liveKit,
  });
  return { app, config };
}

async function registerUser(
  app: ReturnType<typeof createApp>,
  email: string,
  role?: 'organizer' | 'admin',
) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password: PASSWORD, name: email.split('@')[0] });
  if (role) {
    await UserModel.findByIdAndUpdate(res.body.user.id, { $set: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return { token: login.body.tokens.accessToken as string, id: res.body.user.id as string };
  }
  return { token: res.body.tokens.accessToken as string, id: res.body.user.id as string };
}

async function setupWorkshop(app: ReturnType<typeof createApp>) {
  const organizer = await registerUser(app, 'org@kv.edu', 'organizer');
  const learner = await registerUser(app, 'learner@kv.edu');
  const outsider = await registerUser(app, 'outsider@kv.edu');
  const ws = await request(app)
    .post('/api/v1/workshops')
    .set(auth(organizer.token))
    .send({
      title: 'Live Tamil Workshop',
      mode: 'online',
      capacity: 1,
      liveMode: 'livekit',
      attendanceThresholdPct: 70,
      liveScheduledMinutes: 10,
    })
    .expect(201);
  const workshopId = ws.body._id as string;
  await request(app)
    .patch(`/api/v1/workshops/${workshopId}`)
    .set(auth(organizer.token))
    .send({ status: 'published' })
    .expect(200);
  await request(app)
    .post(`/api/v1/registrations/workshops/${workshopId}`)
    .set(auth(learner.token))
    .send({ mode: 'online' })
    .expect(201);
  // Outsider is waitlisted because capacity is 1.
  await request(app)
    .post(`/api/v1/registrations/workshops/${workshopId}`)
    .set(auth(outsider.token))
    .send({ mode: 'online' });
  const now = new Date();
  const session = await SessionModel.create({
    orgId: new mongoose.Types.ObjectId(ws.body.orgId),
    workshopId,
    title: 'Session 1',
    date: now,
    startTime: now,
    endTime: new Date(now.getTime() + 10 * 60_000),
    meetingLink: 'https://meet.example.com/fallback',
    attendanceMode: 'manual',
  });
  return { organizer, learner, outsider, workshopId, sessionId: session._id.toString() };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  kv = new MemoryKeyValueAdapter();
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
});

describe('LiveKit helpers', () => {
  it('normalizes wss/ws URLs to https/http for RoomServiceClient', () => {
    expect(normalizeRoomServiceUrl('wss://abc.livekit.cloud')).toBe('https://abc.livekit.cloud');
    expect(normalizeRoomServiceUrl('ws://localhost:7880')).toBe('http://localhost:7880');
  });

  it('builds and parses deterministic session-scoped room names', () => {
    const wid = new mongoose.Types.ObjectId().toString();
    const sid = new mongoose.Types.ObjectId().toString();
    const name = buildRoomName(wid, sid);
    expect(name).toBe(`kv-w-${wid}-s-${sid}`);
    expect(parseRoomName(name)).toEqual({ workshopId: wid, sessionId: sid });
    expect(parseRoomName('unrelated-room')).toBeNull();
  });

  it('deduplicates overlapping reconnect intervals', () => {
    const t0 = 1_700_000_000_000;
    const secs = mergeIntervalsAndSumSeconds([
      { joinedAt: new Date(t0), leftAt: new Date(t0 + 300_000) },
      { joinedAt: new Date(t0 + 200_000), leftAt: new Date(t0 + 500_000) },
      { joinedAt: new Date(t0 + 600_000), leftAt: new Date(t0 + 720_000) },
    ]);
    expect(secs).toBe(620);
  });
});

describe('LiveKit API security and attendance', () => {
  it('fails closed with 503 when LiveKit env vars are unset', async () => {
    const { app } = buildApp({ LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '' });
    const { workshopId, learner } = await setupWorkshop(app);
    await request(app)
      .post(`/api/v1/workshops/${workshopId}/live/token`)
      .set(auth(learner.token))
      .expect(503);
    const status = await request(app)
      .get(`/api/v1/workshops/${workshopId}/live/status`)
      .set(auth(learner.token))
      .expect(200);
    expect(status.body.configured).toBe(false);
    expect(status.body.fallbackUrl).toBe('https://meet.example.com/fallback');
  });

  it('authorizes host vs confirmed learner vs waitlisted/unauthenticated callers', async () => {
    const { app } = buildApp();
    const { workshopId, sessionId, organizer, learner, outsider } = await setupWorkshop(app);

    await request(app).post(`/api/v1/workshops/${workshopId}/live/token`).expect(401);
    await request(app)
      .post(`/api/v1/workshops/${workshopId}/live/token`)
      .set(auth(outsider.token))
      .expect(403);

    const hostRes = await request(app)
      .post(`/api/v1/workshops/${workshopId}/live/token`)
      .set(auth(organizer.token))
      .send({ sessionId, identity: 'spoofed', role: 'admin' })
      .expect(200);
    expect(hostRes.body.role).toBe('host');
    expect(hostRes.body.participantIdentity).toBe(organizer.id);
    expect(hostRes.body.roomName).toBe(buildRoomName(workshopId, sessionId));

    const learnerRes = await request(app)
      .post(`/api/v1/workshops/${workshopId}/live/token`)
      .set(auth(learner.token))
      .send({ sessionId, role: 'host' })
      .expect(200);
    expect(learnerRes.body.role).toBe('participant');
    expect(learnerRes.body.participantIdentity).toBe(learner.id);
  });

  it('verifies webhook signature, deduplicates retries, and rolls back on handler failure', async () => {
    const { app, config } = buildApp();
    const { workshopId, sessionId, learner } = await setupWorkshop(app);
    const roomName = buildRoomName(workshopId, sessionId);

    // Invalid signature -> 401
    await request(app)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', 'Bearer bad-token')
      .send(
        JSON.stringify({ id: 'evt-bad', event: 'participant_joined', room: { name: roomName } }),
      )
      .expect(401);

    // Valid join event -> 200
    const t0 = Math.floor(Date.now() / 1000) - 600;
    const join = makeSignedWebhook({
      id: 'evt-join-1',
      event: 'participant_joined',
      createdAt: t0,
      room: { name: roomName },
      participant: { identity: learner.id },
    });
    const joinAuth = await join.getAuth();
    await request(app)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', joinAuth)
      .send(join.rawBody)
      .expect(200);

    // Duplicate delivery -> idempotent no-op
    const dup = await request(app)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', joinAuth)
      .send(join.rawBody)
      .expect(200);
    expect(dup.body.duplicate).toBe(true);
    expect(await LiveIntervalModel.countDocuments()).toBe(1);

    // Simulate handler failure -> claimed eventId must be rolled back so retries succeed
    const failingAdapter = new SdkLiveKitAdapter(config);
    vi.spyOn(WorkshopModel, 'findById').mockRejectedValueOnce(new Error('transient db blip'));
    const { app: failApp } = buildApp({}, failingAdapter);
    const retryEvt = makeSignedWebhook({
      id: 'evt-retry-1',
      event: 'participant_joined',
      createdAt: t0 + 10,
      room: { name: roomName },
      participant: { identity: learner.id },
    });
    await request(failApp)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', await retryEvt.getAuth())
      .send(retryEvt.rawBody)
      .expect(500);
    expect(await LiveWebhookEventModel.findOne({ eventId: 'evt-retry-1' })).toBeNull();
  });

  it('accumulates reconnects into livekit_auto attendance for certificate eligibility and protects manual marks', async () => {
    const { app } = buildApp();
    const { workshopId, sessionId, organizer, learner } = await setupWorkshop(app);
    const roomName = buildRoomName(workshopId, sessionId);
    const t0 = Math.floor(Date.now() / 1000) - 600;

    // Two disjoint 4-minute intervals = 8 minutes >= 70% of 10 minutes (7 min)
    for (const [idx, startOffset, endOffset] of [
      [1, 0, 240],
      [2, 260, 500],
    ] as const) {
      const j = makeSignedWebhook({
        id: `ev-j-${idx}`,
        event: 'participant_joined',
        createdAt: t0 + startOffset,
        room: { name: roomName },
        participant: { identity: learner.id },
      });
      await request(app)
        .post('/api/v1/webhooks/livekit')
        .set('Content-Type', 'application/webhook+json')
        .set('Authorization', await j.getAuth())
        .send(j.rawBody)
        .expect(200);
      const l = makeSignedWebhook({
        id: `ev-l-${idx}`,
        event: 'participant_left',
        createdAt: t0 + endOffset,
        room: { name: roomName },
        participant: { identity: learner.id },
      });
      await request(app)
        .post('/api/v1/webhooks/livekit')
        .set('Content-Type', 'application/webhook+json')
        .set('Authorization', await l.getAuth())
        .send(l.rawBody)
        .expect(200);
    }

    const att = await AttendanceModel.findOne({ sessionId, userId: learner.id });
    expect(att).toMatchObject({ status: 'present', method: 'livekit_auto', durationSeconds: 480 });

    // Certificate evaluate sees livekit_auto attendance and marks eligible
    const evalRes = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/evaluate`)
      .set(auth(learner.token))
      .expect(201);
    expect(evalRes.body.eligible).toBe(true);

    // Host must NOT get a learner attendance record
    await recomputeLiveAttendance({ workshopId, sessionId, userId: organizer.id });
    expect(await AttendanceModel.findOne({ sessionId, userId: organizer.id })).toBeNull();

    // Manual override must NOT be overwritten by auto recomputation
    await AttendanceModel.updateOne(
      { sessionId, userId: learner.id },
      { $set: { status: 'absent', method: 'manual' } },
    );
    const recompute = await recomputeLiveAttendance({ workshopId, sessionId, userId: learner.id });
    expect(recompute.skippedManual).toBe(true);
    expect((await AttendanceModel.findOne({ sessionId, userId: learner.id }))?.status).toBe(
      'absent',
    );
  });

  it('blocks spoofed production heartbeats when participant is not in the LiveKit room', async () => {
    const fakePort: LiveKitPort = {
      isConfigured: () => true,
      getServerUrl: () => LK_URL,
      mintToken: async () => 'tok',
      getRoomSummary: async () => ({ active: true, participantCount: 0 }),
      listParticipants: async () => [],
      deleteRoom: async () => undefined,
      verifyWebhook: async () => {
        throw new Error('unused');
      },
    };
    const { app } = buildApp(
      {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://cluster.example.com:27017/kalvi',
        JWT_ACCESS_SECRET: 'prod-access-secret-value-at-least-32-chars!!',
        JWT_REFRESH_SECRET: 'prod-refresh-secret-value-at-least-32-chars!!',
        WEB_ORIGINS: 'https://kalvi.example.com',
        VERIFY_BASE_URL: 'https://kalvi.example.com',
      },
      fakePort,
    );
    const { workshopId, sessionId, learner } = await setupWorkshop(app);
    await request(app)
      .post(`/api/v1/workshops/${workshopId}/live/heartbeat`)
      .set(auth(learner.token))
      .send({ action: 'join', sessionId })
      .expect(403);
  });
});
