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

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
let mailer: MemoryMailerAdapter;
let storage: MemoryStorageAdapter;

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  VERIFY_BASE_URL: 'http://localhost:5173',
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_vaayil_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key]!.deleteMany({});
  }
  mailer = new MemoryMailerAdapter();
  storage = new MemoryStorageAdapter();
  const keyValue = new MemoryKeyValueAdapter();
  const authService = new AuthService(config, mailer, storage);
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue,
  });
});

describe('Auth & Accounts lifecycle', () => {
  it('registers participant and never self-elevates organizer requests', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'org@example.com',
      password: 'Str0ngPassword!23',
      name: 'கதிர்வேல்',
      language: 'ta',
      requestOrganizer: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('participant');
    expect(res.body.user.organizerRequestStatus).toBe('pending');
    expect(res.body.tokens.accessToken).toBeTruthy();
    expect(res.body.tokens.refreshToken).toBeTruthy();
    expect(mailer.sent.length).toBe(1);
  });

  it('rotates refresh tokens and revokes family on reuse detection', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'rotate@example.com',
      password: 'Str0ngPassword!23',
      name: 'Arjun',
    });
    const oldRefresh = reg.body.tokens.refreshToken;
    const accessToken = reg.body.tokens.accessToken;

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refreshToken).not.toBe(oldRefresh);

    // Replaying old refresh token triggers reuse detection & revokes session
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('TOKEN_REUSE_DETECTED');

    // Original session's access token is now rejected
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('SESSION_REVOKED');
  });

  it('changes password, revokes old session, and issues new tokens', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'pw@example.com',
      password: 'OldPassword!23',
      name: 'Selvi',
    });
    const oldAccess = reg.body.tokens.accessToken;

    const changed = await request(app)
      .put('/api/v1/auth/password')
      .set('Authorization', `Bearer ${oldAccess}`)
      .send({ currentPassword: 'OldPassword!23', newPassword: 'NewPassword!45' });
    expect(changed.status).toBe(200);
    expect(changed.body.accessToken).toBeTruthy();

    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`);
    expect(oldMe.status).toBe(401);

    const newMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${changed.body.accessToken}`);
    expect(newMe.status).toBe(200);
  });

  it('supports forgot/reset password without user enumeration', async () => {
    // Unknown email still returns 200
    const unknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(mailer.sent.length).toBe(0);

    await request(app).post('/api/v1/auth/register').send({
      email: 'reset@example.com',
      password: 'OldPassword!23',
      name: 'Kumar',
    });
    mailer.sent.length = 0;

    const forgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset@example.com' });
    expect(forgot.status).toBe(200);
    expect(mailer.sent.length).toBe(1);

    const match = mailer.sent[0]!.text.match(/token=([A-Za-z0-9_-]+)/);
    expect(match).not.toBeNull();
    const token = match![1]!;

    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'ResetPassword!99' });
    expect(reset.status).toBe(200);

    // Single-use token fails on replay
    const replay = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'AnotherPassword!99' });
    expect(replay.status).toBe(400);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'reset@example.com', password: 'ResetPassword!99' });
    expect(login.status).toBe(200);
  });

  it('issues signed avatar ticket, exports data, and anonymises account on delete', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'del@example.com',
      password: 'Str0ngPassword!23',
      name: 'Meena',
    });
    const token = reg.body.tokens.accessToken;

    const ticket = await request(app)
      .post('/api/v1/auth/avatar/upload-ticket')
      .set('Authorization', `Bearer ${token}`);
    expect(ticket.status).toBe(200);
    expect(ticket.body.uploadUrl).toBeTruthy();

    const exported = await request(app)
      .get('/api/v1/auth/export')
      .set('Authorization', `Bearer ${token}`);
    expect(exported.status).toBe(200);
    expect(exported.body.profile.email).toBe('del@example.com');

    const del = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Str0ngPassword!23' });
    expect(del.status).toBe(200);

    const meAfter = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfter.status).toBe(401);
  });
});
